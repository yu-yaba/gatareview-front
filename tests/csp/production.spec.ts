import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (window as any).cspViolations = []
    document.addEventListener('securitypolicyviolation', event => {
      (window as any).cspViolations.push({ directive: event.effectiveDirective, target: event.blockedURI })
    })
  })
  // Exercise the real policy without contacting Google or creating assessments.
  await page.route('https://www.google.com/recaptcha/**', route => route.fulfill({
    contentType: 'application/javascript', body: 'window.recaptchaScriptLoaded = true;',
  }))
})

test('本番ページを操作でき、CSP適用中も検索・詳細・認証画面が動作する', async ({ page }) => {
  const id = 970000000 + Math.floor(Math.random() * 10000000)
  const api = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`
  await page.request.post(`${api}/_test/response`, { data: {
    path: `/api/v1/lectures/${id}`,
    body: { id, title: 'CSP確認授業', lecturer: 'テスト教員', faculty: '工学部', avg_rating: 4.5, review_count: 1 },
  } })
  await page.request.post(`${api}/_test/response`, { data: {
    path: `/api/v1/lectures/${id}/reviews`,
    body: { reviews: [{ id: 1, lecture_id: id, rating: 4.5, content: 'CSPの検証用レビュー本文です。通常の表示と操作を確認します。', thanks_count: 0 }],
      access: { restriction_enabled: false, access_granted: true } },
  } })
  const response = await page.goto('/')
  const policy = response?.headers()['content-security-policy'] || ''
  expect(policy).toContain("script-src-attr 'none'")
  expect(policy).not.toContain("'unsafe-eval'")
  expect(response?.headers()['x-powered-by']).toBeUndefined()
  await page.getByPlaceholder('授業名、教授名で検索...').fill('CSP検索確認')
  await page.getByPlaceholder('授業名、教授名で検索...').press('Enter')
  await expect(page).toHaveURL(/\/lectures\?.*CSP/)
  expect(await page.evaluate(() => (window as any).cspViolations)).toEqual([])
  await page.goto(`/lectures/${id}`)
  await expect(page.locator('main h1')).toContainText('CSP確認授業')
  await expect(page.locator('#app-root').getByText('CSPの検証用レビュー本文です。通常の表示と操作を確認します。', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => (window as any).cspViolations)).toEqual([])
  await page.goto('/auth/signin')
  await expect(page.getByRole('button', { name: /Google/ })).toBeVisible()
  await expect.poll(() => page.evaluate(() => (window as any).recaptchaScriptLoaded === true)).toBe(true)
  expect(await page.evaluate(() => (window as any).cspViolations)).toEqual([])
})

test('本番のNext.js初期化とSWを維持し、許可していないスクリプトを読み込まない', async ({ page }) => {
  // The worker is registered after the page load event and then precaches the app shell.
  test.slow()
  await page.goto('/')
  await expect(page.getByPlaceholder('授業名、教授名で検索...')).toBeEditable()
  // The application registers the worker itself; the test only observes it.
  await expect.poll(() => page.evaluate(async () =>
    (await navigator.serviceWorker.getRegistration())?.active?.state
  ), { timeout: 30_000 }).toBe('activated')
  const scope = await page.evaluate(async () => (await navigator.serviceWorker.ready).scope)
  expect(scope).toBe(new URL('/', page.url()).href)
  const result = await page.evaluate(async () => {
    const script = document.createElement('script')
    script.src = 'https://untrusted.example/csp-test.js'
    const completed = new Promise(resolve => { script.onload = () => resolve('loaded'); script.onerror = () => resolve('blocked') })
    document.body.appendChild(script)
    return completed
  })
  expect(result).toBe('blocked')
})

test('事前保存を絞っても、有効化後に表示したホームをオフラインで再表示できる', async ({ page, context }) => {
  // The worker is registered after the page load event and then precaches the app shell.
  test.slow()
  const failedScripts: string[] = []
  let requiredScripts = new Set<string>()
  page.on('requestfailed', request => {
    const url = new URL(request.url())
    if (url.origin === new URL(page.url()).origin && requiredScripts.has(url.pathname)) failedScripts.push(url.pathname)
  })
  await page.goto('/')
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state), { timeout: 30_000 }).toBe('activated')
  // The start-url policy caches public HTML on a controlled online visit.
  // Keep its NetworkFirst freshness policy instead of precaching stale HTML.
  await page.reload()
  await expect.poll(() => page.evaluate(async () =>
    Boolean(await (await caches.open('start-url-v2')).match('/'))
  )).toBe(true)
  // Link prefetch can also append scripts for unvisited routes. Only the scripts
  // in the actual home HTML are required for this offline page.
  const html = await (await page.request.get('/')).text()
  requiredScripts = new Set(Array.from(html.matchAll(/<script[^>]+src="([^"]+)"/g), match =>
    new URL(match[1], page.url())).filter(url => url.origin === new URL(page.url()).origin).map(url => url.pathname))
  const session = await context.newCDPSession(page)
  await session.send('Network.enable')
  await session.send('Network.setCacheDisabled', { cacheDisabled: true })
  await context.setOffline(true)
  try {
    await page.reload()
    await expect(page.getByPlaceholder('授業名、教授名で検索...')).toBeEditable()
    await expect(page.locator('main h1')).toBeVisible()
    expect(failedScripts).toEqual([])
    await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })))
    await expect(page.getByRole('button', { name: '後で', exact: true })).toBeVisible()
    await page.getByRole('button', { name: '後で', exact: true }).click()
    await expect(page.getByRole('button', { name: '後で', exact: true })).toHaveCount(0)
  } finally { await context.setOffline(false); await session.detach() }
})

test.describe('公開中と同じビルドでしか分からない動き', () => {
  // SW が通信を受け持つと、画面からの通信を数えられない
  test.use({ serviceWorkers: 'block' })
  const api = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`
  const lecture = (id: number, title: string) => ({
    id, title, lecturer: 'テスト教員', faculty: '工学部', avg_rating: 4, review_count: 1,
  })

  test('ブラウザの保存領域を使えなくても、アプリの追加の案内を閉じられる', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    await page.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError') },
    }))
    await page.goto('/')
    const later = page.getByRole('button', { name: '後で', exact: true })
    await expect.poll(async () => {
      await page.evaluate(() => window.dispatchEvent(new Event('beforeinstallprompt', { cancelable: true })))
      return later.isVisible()
    }).toBe(true)
    await later.click()
    await expect(later).toHaveCount(0)
    expect(errors).toEqual([])
  })

  test('授業一覧を最後まで見ても、並んだ授業の数だけAPIを呼ばない', async ({ page }) => {
    const firstId = 960000000 + Math.floor(Math.random() * 1000000)
    const search = `先読み確認${firstId}`
    await page.request.post(`${api}/_test/response`, { data: {
      path: `/api/v1/lectures?${new URLSearchParams({ page: '1', search })}`,
      body: {
        lectures: Array.from({ length: 20 }, (_, index) => lecture(firstId + index, `一覧の授業${index + 1}`)),
        pagination: { current_page: 1, total_pages: 1, total_count: 20, per_page: 20 },
      },
    } })
    await page.goto(`/lectures?${new URLSearchParams({ search })}`)
    for (const title of ['一覧の授業1', '一覧の授業10', '一覧の授業20']) {
      await page.getByRole('heading', { name: title, exact: true }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(300)
    }
    await page.waitForLoadState('networkidle')
    const requests: { path: string }[] = await (await page.request.get(`${api}/_test/requests`)).json()
    expect(requests.filter(({ path }) => path.startsWith(`/api/v1/lectures/${String(firstId).slice(0, 5)}`))).toEqual([])
  })

  test('あるタブでログインすると、開いたままのほかのタブにも反映される', async ({ page, context }) => {
    const user = { id: '1', name: 'テスト利用者', email: 'test@example.com' }
    let signedIn = false
    await context.route('**/api/auth/session**', route => route.fulfill({
      json: signedIn ? { user, backendToken: 'test-only-backend-token', expires: '2099-01-01T00:00:00.000Z' } : {},
    }))
    const other = await context.newPage()
    await other.goto('/faq')
    await expect(other.getByRole('banner').getByRole('link', { name: 'ログイン' })).toBeVisible()
    signedIn = true
    await page.goto('/faq')
    await expect(page.getByRole('banner').getByText(user.name)).toBeVisible()
    await expect(other.getByRole('banner').getByText(user.name)).toBeVisible()
  })

  test('授業を取得できなかったとき、「再試行」を押すと取得し直して表示する', async ({ page }) => {
    const id = 950000000 + Math.floor(Math.random() * 1000000)
    const reply = (path: string, status: number, body: unknown) =>
      page.request.post(`${api}/_test/response`, { data: { path, status, body } })
    await reply(`/api/v1/lectures/${id}`, 503, { error: 'unavailable' })
    await reply(`/api/v1/lectures/${id}/reviews`, 200, { reviews: [], access: { restriction_enabled: false, access_granted: true } })
    await page.goto(`/lectures/${id}`)
    await expect(page.getByRole('heading', { name: 'エラーが発生しました' })).toBeVisible()
    await reply(`/api/v1/lectures/${id}`, 200, lecture(id, '復旧した授業'))
    await page.getByRole('button', { name: '再試行' }).click()
    await expect(page.getByRole('heading', { name: '復旧した授業' })).toBeVisible()
  })
})
