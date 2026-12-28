import { expect, test, type Page } from '@playwright/test'
import {
  buildLectureReviewsResponse, fixtures, mockAuthMe, mockLectureDetail, mockLectureReviews, mockSession,
} from './review-access.helpers'

// 本番を手で操作して見つけた不具合の再発防止。

const backend = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`
const loggedIn = {
  authenticated: true as const,
  user: { id: '1', name: 'テスト利用者', email: 'test@example.com' },
  backendToken: 'test-only-backend-token',
}

async function mockList(page: Page, query: Record<string, string>, title: string, status = 200) {
  await page.request.post(`${backend}/_test/response`, { data: {
    path: `/api/v1/lectures?${new URLSearchParams(query)}`, status, body: {
      lectures: [{ id: 4001, title, lecturer: 'テスト教員', faculty: 'T:工学部', avg_rating: 4.5, review_count: 1 }],
      pagination: { current_page: Number(query.page), total_pages: 2, total_count: 21, per_page: 20 },
    },
  } })
}

test.describe('レビュー投稿フォーム', () => {
  test.beforeEach(async ({ page }) => {
    await mockSession(page, { authenticated: false })
    await mockLectureDetail(page, fixtures.lectureResponse)
    // 本物の reCAPTCHA が後から読み込まれると、テスト用の grecaptcha を上書きする
    await page.route('https://www.google.com/recaptcha/**', route => route.abort())
    await page.goto(`/lectures/${fixtures.lectureId}/review`)
  })

  test('星の横の余白や見出しを押しても、選んだ評価が変わらない', async ({ page }) => {
    const rating = page.getByRole('group', { name: /総合評価/ })
    const fifth = page.getByRole('button', { name: '5つ星を選択' })
    await fifth.click()
    await expect(rating).toContainText('5/ 5')
    const box = (await fifth.boundingBox())!
    await page.mouse.click(box.x + box.width + 30, box.y + box.height / 2)
    await page.getByText('総合評価').click()
    await page.getByText('/ 5', { exact: true }).click()
    await expect(rating).toContainText('5/ 5')
  })

  test('アクセス制限（429）では、待てば再試行できることを伝える', async ({ page }) => {
    await page.evaluate(() => {
      Object.defineProperty(window, 'grecaptcha', { configurable: true, value: { execute: async () => 'test-token' } })
    })
    await page.route('**/api/v1/lectures/*/reviews', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 429, json: { error: 'リクエストが多すぎます。しばらく待ってから再試行してください' } })
      : route.fallback())
    await page.locator('#content').fill('あ'.repeat(40))
    await page.getByRole('button', { name: 'レビューを投稿' }).click()
    await expect(page.getByText('リクエストが多すぎます。しばらく待ってから再試行してください')).toBeVisible()
    await expect(page.locator('#content')).toHaveValue('あ'.repeat(40))
  })
})

test.describe('iPhone のインストール案内', () => {
  test.use({
    viewport: { width: 390, height: 664 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  })

  test('ログイン案内のボタンを隠さない', async ({ page }) => {
    await mockSession(page, { authenticated: false })
    await mockLectureDetail(page, fixtures.lectureResponse)
    await mockLectureReviews(page, buildLectureReviewsResponse({
      restrictionEnabled: false, accessGranted: true, reviews: [fixtures.firstReview],
    }))
    await page.goto(`/lectures/${fixtures.lectureId}`)
    await expect(page.getByRole('heading', { name: 'ホーム画面に追加' })).toBeVisible()
    await page.getByRole('button', { name: 'ブックマーク' }).click()
    const dialog = page.getByRole('dialog', { name: 'ブックマーク機能' })
    await expect(dialog.getByRole('link', { name: 'ログインする' })).toBeVisible()
    await dialog.getByRole('link', { name: 'ログインする' }).click({ trial: true, timeout: 5_000 })
    await dialog.getByRole('button', { name: '後で' }).click({ timeout: 5_000 })
    await expect(dialog).toHaveCount(0)
  })
})

test.describe('LINE のアプリ内ブラウザ', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0',
  })

  test('Safari の手順で書いたインストール案内を出さない', async ({ page }) => {
    await mockSession(page, { authenticated: false })
    await page.goto('/faq')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'ホーム画面に追加' })).toHaveCount(0)
  })
})

test.describe('授業一覧', () => {
  const searchBox = (page: Page) => page.getByRole('textbox', { name: 'キーワード' })
  const lecture = (page: Page, name: string) => page.getByRole('heading', { name, exact: true })

  test.beforeEach(async ({ page }) => {
    await mockSession(page, { authenticated: false })
    await mockList(page, { page: '1' }, '通常の授業')
    await mockList(page, { page: '1', search: '英語' }, '英語の授業')
  })

  test('検索後にヘッダーの「レビューする」を押すと、条件なしの一覧に戻る', async ({ page }) => {
    await page.goto('/lectures')
    await searchBox(page).fill('英語')
    await searchBox(page).press('Enter')
    await expect(lecture(page, '英語の授業')).toBeVisible()

    await page.getByRole('banner').getByRole('link', { name: 'レビューする' }).click()
    await expect(page).toHaveURL(/\/lectures$/)
    await expect(lecture(page, '通常の授業')).toBeVisible()
    await expect(lecture(page, '英語の授業')).toHaveCount(0)
    await expect(searchBox(page)).toHaveValue('')

    await page.goBack()
    await expect(page).toHaveURL(/search=/)
    await expect(lecture(page, '英語の授業')).toBeVisible()
    await expect(searchBox(page)).toHaveValue('英語')

    await page.goForward()
    await expect(lecture(page, '通常の授業')).toBeVisible()
    await expect(searchBox(page)).toHaveValue('')
  })

  test('検索に失敗したら前の結果を残さず、同じ条件で再試行できる', async ({ page }) => {
    await mockList(page, { page: '1', search: '失敗' }, '未使用', 503)
    await page.goto('/lectures')
    await searchBox(page).fill('失敗')
    await searchBox(page).press('Enter')
    await expect(page.getByRole('heading', { name: '授業を取得できませんでした' })).toBeVisible()
    await expect(lecture(page, '通常の授業')).toHaveCount(0)
    await expect(page.getByText('件の授業が見つかりました')).toHaveCount(0)

    await mockList(page, { page: '1', search: '失敗' }, '復旧した授業')
    await page.getByRole('button', { name: '再試行' }).click()
    await expect(lecture(page, '復旧した授業')).toBeVisible()
    await expect(page.getByRole('heading', { name: '授業を取得できませんでした' })).toHaveCount(0)
  })
})

test('受講年が「その他・不明」のレビューに「年」を付けない', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockLectureReviews(page, buildLectureReviewsResponse({
    restrictionEnabled: false, accessGranted: true, reviews: [
      { ...fixtures.firstReview, period_year: 'その他・不明', period_term: '1ターム' },
      { ...fixtures.secondReview, period_year: '2025', period_term: '2ターム' },
    ],
  }))
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await expect(page.getByText('その他・不明 1ターム', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(page.getByText('2025年 2ターム', { exact: true }).filter({ visible: true })).toBeVisible()
})

test.describe('マイページ', () => {
  test.beforeEach(async ({ page }) => { await mockSession(page, loggedIn) })

  test('サーバーエラーを認証エラーとして扱わず、再試行できる', async ({ page }) => {
    let failing = true
    await page.route('**/api/v1/mypage', route => failing
      ? route.fulfill({ status: 500, json: { error: 'failed' } })
      : route.fulfill({ json: fixtures.mypageResponse }))
    await page.goto('/mypage')
    await expect(page.getByRole('heading', { name: 'エラーが発生しました', exact: true })).toBeVisible()
    await expect(page.getByText('認証エラーが発生しました')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '再度ログインする' })).toHaveCount(0)
    failing = false
    await page.getByRole('button', { name: '再試行' }).click()
    await expect(page.getByText(fixtures.mypageResponse.user.email)).toBeVisible()
  })

  // 削除をサーバー側にも反映する、小さな投稿レビューAPI。
  async function mockMyReviews(page: Page, count: number) {
    let reviews = Array.from({ length: count }, (_, index) => ({
      ...fixtures.mypageResponse.user_reviews[0], id: index + 1,
      lecture: { ...fixtures.mypageResponse.user_reviews[0].lecture, title: `授業${index + 1}` },
    }))
    await page.route('**/api/v1/mypage/reviews**', route => {
      const current = Number(new URL(route.request().url()).searchParams.get('page') || 1)
      return route.fulfill({ json: {
        reviews: reviews.slice((current - 1) * 10, current * 10),
        pagination: { current_page: current, total_pages: Math.ceil(reviews.length / 10), total_count: reviews.length, per_page: 10 },
        statistics: { total_reviews: reviews.length, average_rating: 4 },
      } })
    })
    await page.route('**/api/v1/reviews/*', route => {
      if (route.request().method() !== 'DELETE') return route.fallback()
      reviews = reviews.filter(review => review.id !== Number(route.request().url().split('/').pop()))
      return route.fulfill({ json: { success: true } })
    })
    page.on('dialog', dialog => dialog.accept())
  }

  // next dev（StrictMode）では、編集モーダルを閉じた後も react-modal が画面全体に aria-hidden を残す。
  // 本番ビルドでは残らないため、この画面の要素は aria-hidden を無視して探す。
  const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true, includeHidden: true })
  const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true, includeHidden: true })

  async function deleteFirst(page: Page) {
    await button(page, '編集').first().click()
    await page.getByRole('dialog').getByRole('button', { name: /削除/ }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }

  test('1ページ目のレビューをすべて削除したら、残りのレビューを表示する', async ({ page }) => {
    await mockMyReviews(page, 11)
    await page.goto('/mypage/reviews')
    for (let index = 1; index <= 10; index++) {
      await expect(heading(page, `授業${index}`)).toBeVisible()
      await deleteFirst(page)
    }
    await expect(heading(page, '授業11')).toBeVisible()
    await expect(page.getByText('まだレビューがありません')).toHaveCount(0)

    await deleteFirst(page)
    await expect(page.getByText('まだレビューがありません')).toBeVisible()
  })

  test('削除でページが減った後に、なくなったページを開いても最後のページを表示する', async ({ page }) => {
    await mockMyReviews(page, 11)
    await page.goto('/mypage/reviews')
    await expect(heading(page, '授業1')).toBeVisible()
    await deleteFirst(page)
    await button(page, '2').click()
    await expect(heading(page, '授業11')).toBeVisible()
    await expect(page).toHaveURL(/\/mypage\/reviews$/)
    await expect(page.getByText('まだレビューがありません')).toHaveCount(0)
  })

  test('総ページ数が0の応答でも、読み込み中のまま止まらない', async ({ page }) => {
    await page.route('**/api/v1/mypage/reviews**', route => route.fulfill({ json: {
      reviews: [], pagination: { current_page: 1, total_pages: 0, total_count: 3, per_page: 10 },
      statistics: { total_reviews: 3, average_rating: 4 },
    } }))
    await page.goto('/mypage/reviews?page=5')
    await expect(page.getByRole('heading', { name: '投稿したレビュー' })).toBeVisible()
    await expect(page).toHaveURL(/\/mypage\/reviews$/)
  })

  test('範囲外のページの取得中に戻っても、戻り先のURLを書き換えない', async ({ page }) => {
    await mockMyReviews(page, 3)
    // 投稿レビュー一覧へのリンクは、投稿が5件以上のときに出る
    const [review] = fixtures.mypageResponse.user_reviews
    await page.route('**/api/v1/mypage', route => route.fulfill({ json: {
      ...fixtures.mypageResponse, user_reviews: Array.from({ length: 5 }, (_, index) => ({ ...review, id: index + 1 })),
    } }))
    await page.goto('/mypage')
    await page.locator('a[href="/mypage/reviews"]').first().click()
    await expect(page.getByRole('heading', { name: '授業1', exact: true })).toBeVisible()
    await page.evaluate(() => window.history.replaceState(null, '', '/mypage/reviews?page=5'))

    // 再読み込み後に「戻る」を押し、一覧の応答が、戻り先の画面の応答より先に届く状況を作る
    let releaseList = () => {}
    let releaseScreen = () => {}
    const heldList = new Promise<void>(resolve => { releaseList = resolve })
    const heldScreen = new Promise<void>(resolve => { releaseScreen = resolve })
    await page.route('**/api/v1/mypage/reviews**', async route => { await heldList; return route.fallback() })
    await page.route(url => url.pathname === '/mypage' && url.searchParams.has('_rsc'), async route => {
      await heldScreen
      return route.fallback()
    })
    const listRequest = page.waitForRequest('**/api/v1/mypage/reviews?page=5**')
    await page.reload()
    await listRequest
    await page.evaluate(() => window.history.back())
    await expect(page).toHaveURL(/\/mypage$/)
    releaseList()
    await page.waitForTimeout(500)
    await expect(page).toHaveURL(/\/mypage$/)
    releaseScreen()
    await expect(page.getByRole('heading', { name: 'マイページ' })).toBeVisible()
    await expect(page).toHaveURL(/\/mypage$/)
  })

  test('削除の応答待ちに「進む」でページを移っても、URLのページの一覧を表示する', async ({ page }) => {
    await mockMyReviews(page, 21)
    let release = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/v1/reviews/*', async route => { await held; return route.fallback() })
    await page.goto('/mypage/reviews')
    await button(page, '2').click()
    await expect(heading(page, '授業11')).toBeVisible()
    await page.goBack()
    await expect(heading(page, '授業1')).toBeVisible()
    await button(page, '編集').first().click()
    await page.getByRole('dialog').getByRole('button', { name: /削除/ }).click()
    await page.goForward()
    await expect(heading(page, '授業11')).toBeVisible()
    release()
    // 1件減った後の2ページ目は、授業12〜21
    await expect(heading(page, '授業21')).toBeVisible()
    await expect(heading(page, '授業11')).toHaveCount(0)
    await expect(heading(page, '授業2')).toHaveCount(0)
    await expect(page).toHaveURL(/page=2/)
  })

  test('ログアウトの失敗を認証エラーとして扱わず、同じ操作をやり直せる', async ({ page }) => {
    let failing = true
    await page.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
    await page.route('**/api/auth/csrf**', route => route.fulfill({ json: { csrfToken: 'test-csrf' } }))
    await page.route('**/api/v1/auth/logout', route => route.fulfill({ status: failing ? 503 : 200, json: {} }))
    await page.route('**/api/auth/signout', route => route.fulfill({ json: { url: '/' } }))
    await page.goto('/mypage')
    await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'ログアウトできませんでした' })).toBeVisible()
    await expect(page.getByText('認証エラーが発生しました')).toHaveCount(0)
    failing = false
    await page.getByRole('button', { name: 'もう一度ログアウトする' }).click()
    await expect(page).toHaveURL(/\/$/)
  })
})

test.describe('ログイン状態の確認', () => {
  const session = { user: loggedIn.user, backendToken: loggedIn.backendToken, expires: '2099-01-01T00:00:00.000Z' }
  const draft = '通信が切れても残っていてほしい、書きかけのレビュー本文です。'.repeat(2)
  // 別のタブやアプリから戻ったときと同じイベント
  const returnToTab = (page: Page) => page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
  const userName = (page: Page) => page.getByRole('banner').getByText(loggedIn.user.name, { exact: true })
  const foundSignedIn = (page: Page) => page.getByText('ログイン中のアカウントの投稿になります')

  async function openForm(page: Page) {
    await mockSession(page, loggedIn)
    await mockAuthMe(page, loggedIn.user)
    await mockLectureDetail(page, fixtures.lectureResponse)
    await page.route('https://www.google.com/recaptcha/**', route => route.abort())
  }

  for (const failure of ['通信の切断', 'サーバーエラー']) {
    test(`タブに戻ったときの確認が${failure}で失敗しても、書きかけのレビューとログイン状態を保つ`, async ({ page }) => {
      await openForm(page)
      let answer: 'ok' | 'fail' | 'signedOut' = 'ok'
      let failed = 0
      await page.route('**/api/auth/session**', route => {
        if (answer === 'ok') return route.fulfill({ json: session })
        if (answer === 'signedOut') return route.fulfill({ json: {} })
        failed += 1
        return failure === 'サーバーエラー' ? route.fulfill({ status: 500, json: {} }) : route.abort('internetdisconnected')
      })
      await page.goto(`/lectures/${fixtures.lectureId}/review`)
      await expect(userName(page)).toBeVisible()
      await page.locator('#content').fill(draft)

      answer = 'fail'
      await returnToTab(page)
      await expect.poll(() => failed).toBeGreaterThan(0)
      await page.waitForTimeout(300)
      await expect(page.locator('#content')).toHaveValue(draft)
      await expect(userName(page)).toBeVisible()
      // 入力する前からログイン中なので、「ログイン中と確認できました」とは伝えない
      await expect(foundSignedIn(page)).toHaveCount(0)

      // 通信が戻ったら自動で確認し直し、別の場所でログアウトしていればログアウト表示にする
      answer = 'signedOut'
      await expect(userName(page)).toHaveCount(0, { timeout: 15_000 })
      await expect(page.locator('#content')).toHaveValue('')
    })
  }

  test('ログインの有効期限が切れたら理由を表示し、書きかけのレビューを残す', async ({ page }) => {
    await openForm(page)
    let ended = false
    await page.route('**/api/auth/session**', route => route.fulfill({ json: ended ? {} : { ...session, expiresIn: 3 } }))
    await page.goto(`/lectures/${fixtures.lectureId}/review`)
    await expect(userName(page)).toBeVisible()
    await page.locator('#content').fill(draft)
    await page.getByRole('button', { name: '5つ星を選択' }).click()
    ended = true

    await expect(userName(page)).toHaveCount(0, { timeout: 15_000 })
    await expect(page.locator('#content')).toHaveValue(draft)
    await expect(page.getByRole('group', { name: /総合評価/ })).toContainText('5/ 5')
    await expect(page.getByText('このまま投稿すると、ログインなしの投稿になります')).toBeVisible()
    await expect(foundSignedIn(page)).toHaveCount(0)
    await expect(page.getByText('続けるには、もう一度ログインしてください')).toBeVisible()

    // 引き継ぐのは一度だけ。開き直した投稿フォームは空にする
    await page.getByRole('button', { name: '授業詳細に戻る' }).click()
    await expect(page).toHaveURL(new RegExp(`/lectures/${fixtures.lectureId}$`))
    await page.goBack()
    await expect(page.locator('#content')).toHaveValue('')
    await expect(page.getByText('このまま投稿すると、ログインなしの投稿になります')).toHaveCount(0)
  })

  test('最後の入力から30分を過ぎて有効期限が切れたら、書きかけのレビューを次の人に見せない', async ({ page }) => {
    await openForm(page)
    let ended = false
    await page.route('**/api/auth/session**', route => route.fulfill({ json: ended ? {} : { ...session, expiresIn: 1200 } }))
    await page.goto(`/lectures/${fixtures.lectureId}/review`)
    await expect(userName(page)).toBeVisible()
    await page.locator('#content').fill(draft)
    ended = true
    await page.evaluate(() => {
      const now = Date.now
      Date.now = () => now() + 31 * 60_000
    })
    await returnToTab(page)
    await expect(page.getByText('続けるには、もう一度ログインしてください')).toBeVisible()
    await expect(page.locator('#content')).toHaveValue('')
  })

  test('投稿の送信中に有効期限が切れたら、投稿が済んでいる可能性を伝える', async ({ page }) => {
    await openForm(page)
    let ended = false
    let posted = 0
    await page.route('**/api/auth/session**', route => route.fulfill({ json: ended ? {} : { ...session, expiresIn: 3 } }))
    await page.route('**/api/v1/lectures/*/reviews', route => {
      if (route.request().method() !== 'POST') return route.fallback()
      posted += 1 // 応答を返さない
    })
    await page.goto(`/lectures/${fixtures.lectureId}/review`)
    await expect(userName(page)).toBeVisible()
    await page.evaluate(() => {
      Object.defineProperty(window, 'grecaptcha', { configurable: true, value: { execute: async () => 'test-token' } })
    })
    await page.locator('#content').fill(draft)
    await page.getByRole('button', { name: 'レビューを投稿' }).click()
    await expect.poll(() => posted).toBe(1)
    ended = true
    await expect(page.getByText('投稿が済んでいる可能性があります')).toBeVisible({ timeout: 15_000 })
  })

  test('投稿できた後に有効期限が切れたら、投稿した内容を入力欄に戻さない', async ({ page }) => {
    await openForm(page)
    let ended = false
    await page.route('**/api/auth/session**', route => route.fulfill({ json: ended ? {} : { ...session, expiresIn: 3 } }))
    await page.route('**/api/v1/lectures/*/reviews', route => route.request().method() === 'POST'
      ? route.fulfill({ status: 201, json: { success: true, review: fixtures.firstReview } })
      : route.fallback())
    // 授業のページの応答を返さず、投稿画面が残っている状態にする
    await page.route(url => url.pathname === `/lectures/${fixtures.lectureId}`, () => {})
    await page.goto(`/lectures/${fixtures.lectureId}/review`)
    await expect(userName(page)).toBeVisible()
    await page.evaluate(() => {
      Object.defineProperty(window, 'grecaptcha', { configurable: true, value: { execute: async () => 'test-token' } })
    })
    await page.locator('#content').fill(draft)
    await page.getByRole('button', { name: 'レビューを投稿' }).click()
    await expect(page.getByRole('button', { name: '投稿しました' })).toBeVisible()
    ended = true
    await expect(userName(page)).toHaveCount(0, { timeout: 15_000 })
    await expect(page.locator('#content')).toHaveValue('')
  })

  test.describe('マイページの個人情報', () => {
    const email = (page: Page) => page.getByText(fixtures.mypageResponse.user.email).first()

    test.beforeEach(async ({ page }) => {
      await mockSession(page, loggedIn)
      await mockAuthMe(page, loggedIn.user)
      await page.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
    })

    // 画面の移動や再読み込みをせずに、開いている画面から消えたことをページの中で調べる
    // （locator は移動が終わるまで待ち、開発サーバーは画面を再読み込みすることがある）
    async function watchHidden(page: Page) {
      let hidden = false
      await page.exposeFunction('reportHidden', () => { hidden = true })
      await page.evaluate(address => {
        const timer = setInterval(() => {
          if (document.body.innerText.includes(address)) return
          clearInterval(timer)
          void (window as unknown as { reportHidden: () => void }).reportHidden()
        }, 50)
      }, fixtures.mypageResponse.user.email)
      return () => hidden
    }

    async function mockSignOut(page: Page) {
      await page.route('**/api/auth/csrf**', route => route.fulfill({ json: { csrfToken: 'test-csrf' } }))
      await page.route('**/api/v1/auth/logout', route => route.fulfill({ json: {} }))
      await page.route('**/api/auth/signout', route => route.fulfill({ json: { url: '/faq' } }))
    }

    test('ログアウトしたら、次の画面へ移る前に消える', async ({ page }) => {
      await mockSignOut(page)
      let release = () => {}
      const held = new Promise<void>(resolve => { release = resolve })
      let signedOut = false
      await page.route('**/api/auth/signout', route => { signedOut = true; return route.fallback() })
      // サインアウト後の確認は失敗し、次の画面もまだ届かない
      await page.route('**/api/auth/session**', route => signedOut ? route.fulfill({ status: 500, json: {} }) : route.fallback())
      await page.route('**/faq', async route => { await held; return route.fallback() })
      await page.goto('/mypage')
      await expect(email(page)).toBeVisible()
      const hidden = await watchHidden(page)
      await page.getByRole('button', { name: 'ログアウト', exact: true }).click()
      await expect.poll(hidden).toBe(true)
      release()
      await expect(page).toHaveURL(/\/faq$/)
    })

    test('別のタブでログアウトしたら、確認に失敗しているタブからも消える', async ({ page, context }) => {
      await page.goto('/mypage')
      await expect(email(page)).toBeVisible()
      await page.route('**/api/auth/session**', route => route.fulfill({ status: 500, json: {} }))

      const other = await context.newPage()
      await mockSession(other, loggedIn)
      await other.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
      await mockSignOut(other)
      await other.goto('/mypage')
      const hidden = await watchHidden(page)
      await other.getByRole('button', { name: 'ログアウト', exact: true }).click()
      await expect.poll(hidden).toBe(true)
      await expect(other).toHaveURL(/\/faq$/)
    })

    test('別の端末でログアウトしていたら、タブに戻ったときにログアウトする', async ({ page }) => {
      await mockSignOut(page)
      await page.goto('/mypage')
      await expect(email(page)).toBeVisible()
      await page.route('**/api/v1/auth/me**', route => route.fulfill({ status: 401, json: { error: '認証が必要です' } }))
      await returnToTab(page)
      await expect(page).toHaveURL(/\/auth\/signin\?error=SessionExpired$/)
      await expect(email(page)).toHaveCount(0)
    })

    test('有効期限の確認に応答がなくても、終了時刻を過ぎたら消える', async ({ page }) => {
      let hanging = false
      await page.route('**/api/auth/session**', route => {
        if (!hanging) return route.fulfill({ json: { ...session, expiresIn: 1 } })
      })
      await page.goto('/mypage')
      await expect(email(page)).toBeVisible()
      hanging = true
      await returnToTab(page)
      await expect(email(page)).toHaveCount(0, { timeout: 25_000 })
    })

    test('最初のログイン状態の取得に失敗しても、ログイン画面と往復し続けない', async ({ page }) => {
      let moves = 0
      let failing = true
      page.on('framenavigated', frame => {
        moves += 1
        if (frame.url().includes('/auth/signin')) failing = false
      })
      await page.route('**/api/auth/session**', route => failing ? route.fulfill({ status: 500, json: {} }) : route.fallback())
      await page.goto('/mypage')
      await expect.poll(() => failing).toBe(false)
      await expect(email(page)).toBeVisible()
      await page.waitForTimeout(1_000)
      await expect(page).toHaveURL(/\/mypage$/)
      expect(moves).toBeLessThan(10)
    })
  })

  test('マイページで編集中にタブを切り替えて戻っても、編集内容が残る', async ({ page }) => {
    await mockSession(page, loggedIn)
    await mockAuthMe(page, loggedIn.user)
    let requests = 0
    await page.route('**/api/v1/mypage', route => { requests += 1; return route.fulfill({ json: fixtures.mypageResponse }) })
    await page.goto('/mypage')
    await page.getByRole('button', { name: '編集' }).first().click()
    const editor = page.getByRole('dialog').locator('textarea')
    await editor.fill(draft)
    const before = requests
    const checked = page.waitForResponse('**/api/auth/session**')
    await returnToTab(page)
    await checked
    await page.waitForTimeout(500)
    await expect(editor).toHaveValue(draft)
    expect(requests).toBe(before)
  })

  test('ログイン済みでログイン画面を開いた後、「戻る」で元の画面へ戻れる', async ({ page }) => {
    await mockSession(page, loggedIn)
    await page.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
    await page.goto('/faq')
    await page.goto('/auth/signin')
    await expect(page).toHaveURL(/\/mypage$/)
    await expect(page.getByRole('heading', { name: 'マイページ' })).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/faq$/)
  })
})

test.describe('ブックマークとマイページの件数', () => {
  const bookmark = (id: number) => ({
    id, title: `授業${id}`, lecturer: 'テスト教員', faculty: 'T:工学部',
    bookmarked_at: '2026-10-01T00:00:00Z', review_count: 1, avg_rating: 4,
  })
  const review = fixtures.mypageResponse.user_reviews[0]

  // 解除をサーバー側にも反映する、小さなブックマークAPI。
  async function mockBookmarks(page: Page, count: number) {
    await mockSession(page, loggedIn)
    let bookmarks = Array.from({ length: count }, (_, index) => bookmark(index + 1))
    await page.route('**/api/v1/mypage/bookmarks**', route => {
      const current = Number(new URL(route.request().url()).searchParams.get('page') || 1)
      return route.fulfill({ json: {
        bookmarks: bookmarks.slice((current - 1) * 10, current * 10),
        pagination: { current_page: current, total_pages: Math.ceil(bookmarks.length / 10), total_count: bookmarks.length, per_page: 10 },
        statistics: { total_bookmarks: bookmarks.length },
      } })
    })
    await page.route('**/api/v1/lectures/*/bookmarks', route => {
      const id = Number(new URL(route.request().url()).pathname.split('/').at(-2))
      if (route.request().method() === 'DELETE') bookmarks = bookmarks.filter(item => item.id !== id)
      return route.fulfill({ json: { success: true, bookmarked: bookmarks.some(item => item.id === id) } })
    })
    page.on('dialog', dialog => dialog.accept())
  }

  test('1ページ目をすべて解除して2ページ目へ進んでも、残りの授業を表示する', async ({ page }) => {
    await mockBookmarks(page, 11)
    await page.goto('/mypage/bookmarks')
    const marked = page.getByRole('button', { name: 'ブックマーク済み' })
    await expect(marked).toHaveCount(10)
    for (let left = 9; left >= 0; left--) {
      await marked.first().click()
      await expect(marked).toHaveCount(left)
    }
    await page.getByRole('button', { name: '2', exact: true }).click()
    await expect(page.getByRole('heading', { name: '授業11', exact: true })).toBeVisible()
    await expect(page.getByText('まだブックマークした授業がありません')).toHaveCount(0)
    await expect(page).toHaveURL(/\/mypage\/bookmarks$/)
  })

  test('最後のページの1件を解除して再読み込みしても、残りの授業を表示する', async ({ page }) => {
    await mockBookmarks(page, 11)
    await page.goto('/mypage/bookmarks?page=2')
    await page.getByRole('button', { name: 'ブックマーク済み' }).click()
    await expect(page.getByRole('button', { name: 'ブックマーク済み' })).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { name: '授業1', exact: true })).toBeVisible()
    await expect(page.getByText('まだブックマークした授業がありません')).toHaveCount(0)
  })

  test('マイページの「他 N 件」は、APIが返す10件ではなく全体の件数から数える', async ({ page }) => {
    await mockSession(page, loggedIn)
    await page.route('**/api/v1/mypage', route => route.fulfill({ json: {
      ...fixtures.mypageResponse,
      statistics: { ...fixtures.mypageResponse.statistics, reviews_count: 25 },
      user_reviews: Array.from({ length: 10 }, (_, index) => ({ ...review, id: index + 1 })),
      // ブックマークの総数はこのAPIにないため、上限の10件なら「以上」を付ける
      bookmarked_lectures: Array.from({ length: 10 }, (_, index) => bookmark(index + 1)),
    } }))
    await page.goto('/mypage')
    await expect(page.getByText('他 21 件の投稿レビュー', { exact: true })).toBeVisible()
    await expect(page.getByText('他 6 件以上のブックマーク', { exact: true })).toBeVisible()
  })
})

test('投稿する授業の検索に失敗したら0件と表示せず、同じ条件で再試行できる', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  let failing = true
  await page.route('**/api/v1/lectures?**', route => failing ? route.abort('internetdisconnected') : route.fulfill({ json: {
    lectures: [{ id: 4001, title: '復旧した授業', lecturer: 'テスト教員', faculty: 'T:工学部' }],
    pagination: { current_page: 1, total_pages: 1, total_count: 1, per_page: 20 },
  } }))
  await page.goto('/reviews/new')
  await page.getByPlaceholder('授業名、講師名で検索...').fill('英語')
  await expect(page.getByText('授業を検索できませんでした')).toBeVisible()
  await expect(page.getByText('該当する授業が見つかりません')).toHaveCount(0)
  failing = false
  await page.getByRole('button', { name: '再試行' }).click()
  await expect(page.getByRole('heading', { name: '復旧した授業' })).toBeVisible()
  await expect(page.getByText('授業を検索できませんでした')).toHaveCount(0)
  await expect(page.getByText('「英語」の検索結果: 1件')).toBeFocused()
})

test('以前の投稿に付いている「前期」「後期」でも、詳細検索で絞り込める', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockList(page, { page: '1' }, '通常の授業')
  await mockList(page, { page: '1', period_term: '前期' }, '前期の授業')
  await page.goto('/lectures?detailed=true')
  await page.getByLabel('開講期間').selectOption('後期')
  await page.getByLabel('開講期間').selectOption('前期')
  await page.getByRole('button', { name: '現在の検索条件で授業を検索' }).click()
  await expect(page.getByRole('heading', { name: '前期の授業', exact: true })).toBeVisible()
})

test('ホーム画面のアイコンのショートカットが、すべて開ける', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  const response = await page.request.get('/manifest.json')
  expect(response.headers()['cache-control']).toBe('public, max-age=0, must-revalidate')
  const manifest = await response.json()
  expect(manifest.shortcuts.map((shortcut: { url: string }) => shortcut.url)).toEqual(['/lectures', '/reviews/new'])
  // 古いmanifestを保存している端末は、以前のURLを開き続ける
  await page.goto('/lectures/new')
  await expect(page).toHaveURL(/\/reviews\/new$/)
  await expect(page.getByRole('heading', { name: 'レビューする授業を選択' })).toBeVisible()
})

test.describe('ありがとうとブックマーク', () => {
  type Reply = { status?: number; json: unknown }
  const limited: Reply = { status: 429, json: { error: 'リクエストが多すぎます。しばらく待ってから再試行してください' } }

  async function openLecture(page: Page, thanks: (method: string) => Reply | Promise<Reply>, bookmarks: (method: string) => Reply) {
    await mockSession(page, loggedIn)
    await mockAuthMe(page, loggedIn.user)
    await mockLectureDetail(page, fixtures.lectureResponse)
    await mockLectureReviews(page, buildLectureReviewsResponse({
      restrictionEnabled: false, accessGranted: true, reviews: [fixtures.firstReview],
    }))
    await page.route('**/api/v1/reviews/*/thanks', async route => route.fulfill(await thanks(route.request().method())))
    await page.route('**/api/v1/lectures/*/bookmarks', route => route.fulfill(bookmarks(route.request().method())))
    await page.goto(`/lectures/${fixtures.lectureId}`)
  }
  const thanksButton = (page: Page) => page.getByRole('button', { name: /ありがとう/ })

  test('押した後に古い状態の応答が届いても、表示を戻さない', async ({ page }) => {
    let release = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    let delivered = 0
    await openLecture(page, async method => {
      if (method !== 'GET') return { json: { success: true, thanks_count: 1 } }
      await held
      delivered += 1
      return { json: { thanked: false, thanks_count: 0 } }
    }, () => ({ json: { bookmarked: false } }))
    await thanksButton(page).click()
    await expect(page.getByRole('button', { name: /ありがとう済み/ })).toBeVisible()
    release()
    await expect.poll(() => delivered).toBeGreaterThan(0)
    await page.waitForTimeout(300)
    await expect(page.getByRole('button', { name: /1\s*ありがとう済み/ })).toBeVisible()
  })

  test('アクセス制限（429）では、待てば再試行できることを伝える', async ({ page }) => {
    const messages: string[] = []
    page.on('dialog', dialog => { messages.push(dialog.message()); return dialog.accept() })
    await openLecture(page,
      method => method === 'GET' ? { json: { thanked: false, thanks_count: 0 } } : limited,
      method => method === 'GET' ? { json: { bookmarked: false } } : limited)
    await thanksButton(page).click()
    await expect.poll(() => messages.length).toBe(1)
    await page.getByRole('button', { name: 'ブックマーク', exact: true }).click()
    await expect.poll(() => messages.length).toBe(2)
    expect(messages).toEqual(Array(2).fill('リクエストが多すぎます。しばらく待ってから再試行してください'))
  })

  test('登録済みと分かる前に押して失敗したら、正しい状態を取り直す', async ({ page }) => {
    page.on('dialog', dialog => dialog.accept())
    let known = false
    await openLecture(page,
      method => {
        if (method !== 'GET') { known = true; return { status: 422, json: { success: false, errors: ['既にありがとうを送信しています'] } } }
        return known ? { json: { thanked: true, thanks_count: 3 } } : { status: 503, json: {} }
      },
      () => ({ json: { bookmarked: false } }))
    await thanksButton(page).click()
    await expect(page.getByRole('button', { name: /3\s*ありがとう済み/ })).toBeVisible()
  })

  test('タブに戻っただけでは、状態を取り直さない', async ({ page }) => {
    let reads = 0
    await openLecture(page, () => { reads += 1; return { json: { thanked: false, thanks_count: 0 } } }, () => ({ json: { bookmarked: false } }))
    await expect.poll(() => reads).toBeGreaterThan(0)
    await page.waitForTimeout(1000)
    const before = reads
    const checked = page.waitForResponse('**/api/auth/session**')
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await checked
    await page.waitForTimeout(500)
    expect(reads).toBe(before)
  })
})
