import { expect, test } from '@playwright/test'
import {
  buildLectureReviewsResponse, fixtures, mockHomePageData, mockLectureDetail, mockLectureReviews, mockSession,
} from './review-access.helpers'

// 通信の失敗やブラウザの制限があっても、画面が使え、直ったらやり直せること。

const loggedIn = {
  authenticated: true as const,
  user: { id: '1', name: 'テスト利用者', email: 'test@example.com' },
  backendToken: 'test-only-backend-token',
}
const reviews = buildLectureReviewsResponse({
  restrictionEnabled: false, accessGranted: true, reviews: [fixtures.firstReview],
})

test('ブラウザの保存領域を使えなくても、主な画面と検索が動く', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await mockSession(page, { authenticated: false })
  await mockHomePageData(page)
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockLectureReviews(page, reviews)
  // Cookie をすべて拒否する設定の Chrome と同じく、参照するだけで例外にする
  await page.addInitScript(() => {
    for (const name of ['localStorage', 'sessionStorage']) {
      Object.defineProperty(window, name, {
        configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError') },
      })
    }
  })
  for (const [path, heading] of [
    ['/lectures', /授業レビュー検索/],
    [`/lectures/${fixtures.lectureId}`, fixtures.lectureResponse.title],
    [`/lectures/${fixtures.lectureId}/review`, 'レビュー投稿'],
    ['/reviews/new', 'レビューする授業を選択'],
  ] as const) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading }).first(), path).toBeVisible()
  }
  await page.goto('/')
  await page.getByPlaceholder('授業名、教授名で検索...').fill('英語')
  await page.getByPlaceholder('授業名、教授名で検索...').press('Enter')
  await expect(page).toHaveURL(/\/lectures\?search=/)
  expect(errors).toEqual([])
})

test('ログイン状態の最初の取得に失敗しても、ログイン画面へ移らずにマイページを表示する', async ({ page }) => {
  const visited: string[] = []
  page.on('framenavigated', frame => visited.push(new URL(frame.url()).pathname))
  await mockSession(page, loggedIn)
  await page.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
  // next dev（StrictMode）では最初の取得が2回続くので、回数ではなく時間で失敗させる
  let startedAt = 0
  await page.route('**/api/auth/session**', route => {
    startedAt ||= Date.now()
    return Date.now() - startedAt < 500 ? route.fulfill({ status: 500, json: {} }) : route.fallback()
  })
  await page.goto('/mypage')
  await expect(page.getByText(fixtures.mypageResponse.user.email)).toBeVisible()
  expect(visited).not.toContain('/auth/signin')
})

test('次のページへ移るときにログイン状態を確認できなくても、認証エラーにせず再試行できる', async ({ page }) => {
  await mockSession(page, loggedIn)
  const [review] = fixtures.mypageResponse.user_reviews
  await page.route('**/api/v1/mypage/reviews**', route => {
    const current = Number(new URL(route.request().url()).searchParams.get('page') || 1)
    return route.fulfill({ json: {
      reviews: [{ ...review, lecture: { ...review.lecture, title: `${current}ページ目の授業` } }],
      pagination: { current_page: current, total_pages: 2, total_count: 11, per_page: 10 },
      statistics: { total_reviews: 11, average_rating: 4 },
    } })
  })
  let failing = false
  await page.route('**/api/auth/session**', route => failing
    ? route.fulfill({ status: 500, json: {} }) : route.fallback())
  await page.goto('/mypage/reviews')
  await expect(page.getByRole('heading', { name: '1ページ目の授業' })).toBeVisible()
  failing = true
  await page.getByRole('button', { name: '次へ' }).click()
  await expect(page.getByRole('heading', { name: 'エラーが発生しました' })).toBeVisible()
  await expect(page.getByText(/有効期限|再度ログイン/)).toHaveCount(0)
  failing = false
  await page.getByRole('button', { name: '再試行' }).click()
  await expect(page.getByRole('heading', { name: '2ページ目の授業' })).toBeVisible()
})

test('レビューだけ取得に失敗したとき、再試行すると表示できる', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockLectureReviews(page, 'fail')
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await expect(page.getByText('レビューの取得に失敗しました')).toBeVisible()
  await mockLectureReviews(page, reviews)
  await page.getByRole('button', { name: '再試行' }).click()
  await expect(page.getByText(fixtures.firstReview.content)).toBeVisible()
  await expect(page.getByText('レビューの取得に失敗しました')).toHaveCount(0)
})
