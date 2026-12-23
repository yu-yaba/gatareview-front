import { expect, test, type Page } from '@playwright/test'
import {
  buildLectureReviewsResponse, fixtures, mockLectureDetail, mockLectureReviews, mockSession,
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

  test('削除の応答待ちにページを移っても、URLのページの一覧を表示する', async ({ page }) => {
    await mockMyReviews(page, 21)
    let release = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    await page.route('**/api/v1/reviews/*', async route => { await held; return route.fallback() })
    await page.goto('/mypage/reviews')
    await button(page, '編集').first().click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('button', { name: /削除/ }).click()
    await dialog.getByRole('button', { name: 'キャンセル' }).click()
    await button(page, '2').click()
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
