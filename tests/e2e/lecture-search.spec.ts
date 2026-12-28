import { expect, test, type Page } from '@playwright/test'
import { publicLectureQuery } from '../../app/_helpers/lectureSearch'

const backend = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`
const body = (title: string, page = 1) => ({
  lectures: [{ id: 4001, title, lecturer: 'テスト教員', faculty: 'T:工学部', avg_rating: 4.5, review_count: 1 }],
  pagination: { current_page: page, total_pages: 2, total_count: 21, per_page: 20 },
})
async function list(page: Page, query: string, title: string, number = 1, status = 200, delayMs = 0) {
  await page.request.post(`${backend}/_test/response`, { data: {
    path: `/api/v1/lectures?${query}`, status, body: body(title, number), delayMs,
  } })
}
test.beforeEach(async ({ page }) => {
  await page.request.post(`${backend}/_test/reset`)
  await list(page, 'page=1', '通常の授業')
})

test('初回HTMLに結果を含め、ブラウザから重ねて一覧を取得しない', async ({ page }) => {
  const html = await (await page.request.get('/lectures')).text()
  expect(html).toContain('通常の授業')
  let browserReads = 0
  await page.route('**/api/public/lectures?**', route => { browserReads++; return route.abort() })
  await page.goto('/lectures')
  await expect(page.getByRole('heading', { name: '通常の授業', exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('授業・教授')).toBeEditable()
  expect(browserReads).toBe(0)
})

test('ホームの検索条件をURLで渡し、結果をブラウザから重ねて取得しない', async ({ page }) => {
  const params = new URLSearchParams({ page: '1', search: 'ホーム検索' })
  await list(page, params.toString(), 'ホーム検索の授業')
  let browserReads = 0
  await page.route('**/api/public/lectures?**', route => { browserReads++; return route.abort() })
  await page.goto('/')
  await page.getByPlaceholder('授業名、教授名で検索...').fill('ホーム検索')
  await page.getByPlaceholder('授業名、教授名で検索...').press('Enter')
  await expect(page.getByRole('heading', { name: 'ホーム検索の授業', exact: true })).toBeVisible()
  expect(new URL(page.url()).searchParams.get('search')).toBe('ホーム検索')
  expect(browserReads).toBe(0)
})

test('検索・学部・ページ移動と戻る進む操作でURLと結果が一致する', async ({ page }) => {
  const query = new URLSearchParams({ page: '1', search: '検索A', faculty: 'T:工学部' })
  await list(page, query.toString(), '検索Aの1ページ目')
  query.set('page', '2'); await list(page, query.toString(), '検索Aの2ページ目', 2)
  await page.goto('/lectures')
  await page.getByPlaceholder('授業・教授').fill('検索A')
  await page.locator('select').first().selectOption('T:工学部')
  await page.getByPlaceholder('授業・教授').press('Enter')
  await expect(page.getByRole('heading', { name: '検索Aの1ページ目', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '2', exact: true }).click()
  await expect(page.getByRole('heading', { name: '検索Aの2ページ目', exact: true })).toBeVisible()
  await expect(page).toHaveURL(/page=2/)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '検索Aの1ページ目', exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('授業・教授')).toHaveValue('検索A')
  await page.goForward()
  await expect(page.getByRole('heading', { name: '検索Aの2ページ目', exact: true })).toBeVisible()
})

test('保存済みの検索条件を復元し、再読込時はそのURLの結果を先に表示する', async ({ page }) => {
  const query = new URLSearchParams({ page: '1', search: '保存検索' })
  await list(page, query.toString(), '保存検索の授業')
  await page.addInitScript(() => { if (!location.search) sessionStorage.setItem('searchWord', '保存検索') })
  await page.goto('/lectures')
  await expect(page.getByRole('heading', { name: '保存検索の授業', exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('授業・教授')).toHaveValue('保存検索')
  await expect(page).toHaveURL(/search=/)
  await page.reload()
  await expect(page.getByRole('heading', { name: '保存検索の授業', exact: true })).toBeVisible()
})

test('URLの並び順と全詳細条件を初期表示と次の検索へ引き継ぐ', async ({ page }) => {
  const params = new URLSearchParams({ sort: 'highestRating', faculty: 'T:工学部', period_year: String(new Date().getFullYear()),
    period_term: '1ターム', textbook: '必要', attendance: '毎回確認', grading_type: 'テストのみ',
    content_difficulty: '楽', content_quality: '良い', detailed: 'true' })
  await list(page, publicLectureQuery(params), '詳細条件の授業')
  await page.goto('/lectures?' + params.toString())
  await expect(page.getByRole('heading', { name: '詳細条件の授業', exact: true })).toBeVisible()
  await expect(page.locator('#sort-select')).toHaveValue('highestRating')
  await expect(page.locator('#period-term')).toHaveValue('1ターム')
  await expect(page.locator('#textbook')).toHaveValue('必要')
  await expect(page.locator('#attendance')).toHaveValue('毎回確認')
  await expect(page.locator('#grading-type')).toHaveValue('テストのみ')
  await expect(page.locator('#content-difficulty')).toHaveValue('楽')
  await expect(page.locator('#content-quality')).toHaveValue('良い')
  params.set('search', '条件を維持'); await list(page, publicLectureQuery(params), '条件を維持した授業')
  await page.getByPlaceholder('授業・教授').fill('条件を維持')
  await page.getByPlaceholder('授業・教授').press('Enter')
  await expect(page.getByRole('heading', { name: '条件を維持した授業', exact: true })).toBeVisible()
  const actual = new URL(page.url()).searchParams
  for (const [key, value] of Array.from(params.entries())) if (key !== 'detailed') expect(actual.get(key)).toBe(value)
})

test('失敗した検索を同じ条件で再試行できる', async ({ page }) => {
  const query = new URLSearchParams({ page: '1', search: '再試行' })
  await list(page, query.toString(), '未使用', 1, 503)
  await page.goto('/lectures')
  await page.getByPlaceholder('授業・教授').fill('再試行')
  await page.getByPlaceholder('授業・教授').press('Enter')
  await expect(page.getByPlaceholder('授業・教授')).toBeVisible()
  await list(page, query.toString(), '復旧した授業')
  await page.getByPlaceholder('授業・教授').press('Enter')
  await expect(page.getByRole('heading', { name: '復旧した授業', exact: true })).toBeVisible()
})

test('最初の取得に失敗しても、ヘッダーから同じ一覧を開き直すと結果を表示する', async ({ page }) => {
  await list(page, 'page=1', '未使用', 1, 503)
  await page.goto('/lectures')
  await expect(page.getByRole('heading', { name: '授業を取得できませんでした' })).toBeVisible()
  await list(page, 'page=1', '復旧した授業')
  await page.getByRole('banner').getByRole('link', { name: 'レビューする' }).click()
  await expect(page.getByRole('heading', { name: '復旧した授業', exact: true })).toBeVisible()
})

test('遅い検索の途中で戻っても、後から届いた結果で上書きしない', async ({ page }) => {
  const query = new URLSearchParams({ page: '1', search: '遅い検索' })
  await list(page, query.toString(), '遅れて届く授業', 1, 200, 1200)
  await page.goto('/lectures')
  await page.getByPlaceholder('授業・教授').fill('遅い検索')
  const pending = page.waitForRequest(r => r.url().includes('/api/public/lectures?'))
  await page.getByPlaceholder('授業・教授').press('Enter'); await pending
  await page.goBack()
  await expect(page.getByRole('heading', { name: '通常の授業', exact: true })).toBeVisible()
  await page.waitForTimeout(1400)
  await expect(page.getByRole('heading', { name: '遅れて届く授業', exact: true })).toHaveCount(0)
})

async function visitDetailAndReturn(page: Page, expectedTitle: string, params: URLSearchParams) {
  const expectedURL = page.url()
  await page.locator('main a[href="/lectures/4001"]').first().click()
  await expect(page).toHaveURL(/\/lectures\/4001$/)
  await expect(page.locator('main h1')).toContainText('レビュー0件の授業')
  await page.goBack()
  await expect(page).toHaveURL(expectedURL)
  await expect(page.getByRole('heading', { name: expectedTitle, exact: true })).toBeVisible()
  for (const [key, value] of Array.from(params.entries())) {
    expect(new URL(page.url()).searchParams.get(key)).toBe(value)
  }
}

test('一覧2ページ目から詳細へ移動して戻っても2ページ目の内容を復元する', async ({ page }) => {
  await list(page, 'page=2', '2ページ目の授業', 2)
  await page.goto('/lectures')
  await page.getByRole('button', { name: '2', exact: true }).click()
  await expect(page.getByRole('heading', { name: '2ページ目の授業', exact: true })).toBeVisible()
  await visitDetailAndReturn(page, '2ページ目の授業', new URLSearchParams({ page: '2' }))
  await expect(page.getByRole('status').filter({ hasText: '件の授業' })).toContainText('2 / 2')
  await page.goForward()
  await expect(page).toHaveURL(/\/lectures\/4001$/)
  await page.goBack()
  await expect(page.getByRole('heading', { name: '2ページ目の授業', exact: true })).toBeVisible()
})

test('並び順を変えて詳細から戻っても表示内容と並び順を復元する', async ({ page }) => {
  const params = new URLSearchParams({ sort: 'highestRating' })
  await list(page, publicLectureQuery(params), '評価順の授業')
  await page.goto('/lectures')
  await page.locator('#sort-select').selectOption('highestRating')
  await page.getByRole('button', { name: '現在の検索条件で授業を検索' }).click()
  await expect(page.getByRole('heading', { name: '評価順の授業', exact: true })).toBeVisible()
  await visitDetailAndReturn(page, '評価順の授業', params)
  await expect(page.locator('#sort-select')).toHaveValue('highestRating')
})

test('全詳細条件を変えて詳細から戻っても条件と表示内容を復元する', async ({ page }) => {
  const fields = {
    'period-year': String(new Date().getFullYear()), 'period-term': '1ターム', textbook: '必要',
    attendance: '毎回確認', 'grading-type': 'テストのみ', 'content-difficulty': '楽', 'content-quality': '良い',
  }
  const params = new URLSearchParams()
  for (const [id, value] of Object.entries(fields)) params.set(id.replaceAll('-', '_'), value)
  await list(page, publicLectureQuery(params), '詳細条件で絞った授業')
  await page.goto('/lectures')
  await page.getByRole('button', { name: '詳細検索', exact: true }).click()
  for (const [id, value] of Object.entries(fields)) await page.locator('#' + id).selectOption(value)
  await page.getByRole('button', { name: '現在の検索条件で授業を検索' }).click()
  await expect(page.getByRole('heading', { name: '詳細条件で絞った授業', exact: true })).toBeVisible()
  await visitDetailAndReturn(page, '詳細条件で絞った授業', params)
  await page.getByRole('button', { name: '詳細検索', exact: true }).click()
  for (const [id, value] of Object.entries(fields)) await expect(page.locator('#' + id)).toHaveValue(value)
})

test('適用中の詳細条件を結果の上に表示し、1つずつ外せる', async ({ page }) => {
  const params = new URLSearchParams({ textbook: '必要', attendance: 'なし' })
  await list(page, publicLectureQuery(params), '詳細条件の授業')
  await page.goto(`/lectures?${params}`)
  const applied = page.getByRole('list', { name: '適用中の詳細条件' })
  await expect(applied.getByRole('button')).toHaveText([/教科書: 必要/, /出席確認: なし/])
  // まだ検索していない入力
  await page.getByPlaceholder('授業・教授').fill('入力の途中')
  await page.getByRole('button', { name: '詳細検索', exact: true }).click()
  await page.locator('#grading-type').selectOption('テストのみ')

  params.delete('attendance')
  await list(page, publicLectureQuery(params), '教科書だけの授業')
  await applied.getByRole('button', { name: /出席確認: なし/ }).click()
  await expect(page.getByRole('heading', { name: '教科書だけの授業', exact: true })).toBeVisible()
  await expect(applied.getByRole('button')).toHaveText([/教科書: 必要/])
  await expect(page).toHaveURL(url => url.searchParams.get('textbook') === '必要' && !url.searchParams.has('attendance'))
  await expect(page.getByPlaceholder('授業・教授')).toHaveValue('入力の途中')
  await expect(page.locator('#grading-type')).toHaveValue('テストのみ')
})

test('取得に失敗すると、動きを減らす設定でも読める通知を出し、再試行の後は結果の先頭にフォーカスが移る', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/lectures')
  const query = new URLSearchParams({ page: '1', search: '通知' })
  await list(page, query.toString(), '未使用', 1, 503)
  await page.getByPlaceholder('授業・教授').fill('通知')
  await page.getByPlaceholder('授業・教授').press('Enter')
  const notice = page.getByRole('alert').filter({ hasText: '授業の取得に失敗しました' })
  await expect(notice).toBeVisible()
  await expect(notice).toHaveCSS('color', 'rgb(117, 117, 117)')
  await expect(page.locator('.Toastify__toast')).toHaveCSS('background-color', 'rgb(255, 255, 255)')
  await page.waitForTimeout(1500) // すぐに消えないこと
  await expect(notice).toBeVisible()

  await list(page, query.toString(), '復旧した授業')
  await page.getByRole('button', { name: '再試行' }).click()
  await expect(page.getByRole('heading', { name: '復旧した授業', exact: true })).toBeVisible()
  await expect(page.locator(':focus')).toContainText('件の授業が見つかりました')
})

test('ページ数が3桁でも、スマホの幅でページ送りが1行に収まる', async ({ page }) => {
  await page.request.post(`${backend}/_test/response`, { data: {
    path: '/api/v1/lectures?page=111',
    body: { ...body('途中のページの授業'), pagination: { current_page: 111, total_pages: 250, total_count: 5000, per_page: 20 } },
  } })
  await page.setViewportSize({ width: 360, height: 740 })
  await page.goto('/lectures?page=111')
  const bar = page.getByRole('navigation', { name: 'ページ送り' })
  await expect(bar.getByRole('button', { name: '111', exact: true })).toHaveAttribute('aria-current', 'page')
  const boxes = await Promise.all((await bar.getByRole('button').all()).map(button => button.boundingBox()))
  expect(boxes).toHaveLength(7)
  expect(new Set(boxes.map(box => box!.y)).size).toBe(1)
  expect(boxes.at(-1)!.x + boxes.at(-1)!.width).toBeLessThanOrEqual(360)
})

test('検索とページ移動の後は、結果の先頭にフォーカスが移る', async ({ page }) => {
  const query = new URLSearchParams({ page: '1', search: '移動' })
  await list(page, query.toString(), '1ページ目の授業')
  await page.goto('/lectures')
  await page.getByPlaceholder('授業・教授').fill('移動')
  await page.getByPlaceholder('授業・教授').press('Enter')
  await expect(page.getByRole('heading', { name: '1ページ目の授業', exact: true })).toBeVisible()
  const focused = page.locator(':focus')
  await expect(focused).toContainText('件の授業が見つかりました')

  query.set('page', '2')
  await list(page, query.toString(), '2ページ目の授業', 2)
  await page.getByRole('navigation', { name: 'ページ送り' }).getByRole('button', { name: '次へ' }).click()
  await expect(page.getByRole('heading', { name: '2ページ目の授業', exact: true })).toBeVisible()
  await expect(focused).toContainText('2 / 2 ページ')
  await expect(focused).toBeInViewport()
})
