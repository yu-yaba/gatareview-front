import { expect, test, type Page } from '@playwright/test'
import {
  dismissInstallPromptIfVisible, fixtures, mockAuthMe, mockHomePageData, mockLectureDetail, mockSession,
} from './review-access.helpers'

// 授業の画面: 「ありがとう」と編集の結果が別の画面から戻っても残り、同じことを何度もAPIに問い合わせないこと。

const viewer = { id: '901', name: 'テスト利用者', email: 'viewer@example.com', reviews_count: 1 }
const [ownReview, otherReview] = [fixtures.firstReview, fixtures.secondReview]
const path = `/lectures/${fixtures.lectureId}`
const reviewsPath = `/api/v1${path}/reviews`

async function mockReviews(page: Page, reviews: object[], accessGranted = true) {
  const api = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`
  await page.request.post(`${api}/_test/response`, { data: {
    path: reviewsPath, body: { reviews, access: { restriction_enabled: !accessGranted, access_granted: accessGranted } },
  } })
}

async function openLecture(page: Page, reviews: object[]) {
  await mockSession(page, { authenticated: true, user: viewer, backendToken: 'test-only-backend-token' })
  await mockAuthMe(page, viewer)
  await mockHomePageData(page)
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockReviews(page, reviews)
  await page.route(`**${path}/bookmarks`, route => route.fulfill({ json: { bookmarked: false } }))
  await page.goto(path)
  await expect(page.getByRole('heading', { name: fixtures.lectureResponse.title })).toBeVisible()
  await dismissInstallPromptIfVisible(page)
}

// next dev（StrictMode）では、編集モーダルを閉じた後も react-modal が画面全体に aria-hidden を残すため、
// 役割（role）ではなく要素で探す
async function leaveAndComeBack(page: Page) {
  await page.locator('header a[href="/"]').click()
  await expect(page).toHaveURL(url => url.pathname === '/')
  await page.goBack()
  await expect(page.locator('h1', { hasText: fixtures.lectureResponse.title })).toBeVisible()
}

test('「ありがとう」の状態は一覧から分かるので1件ずつ問い合わせず、押した結果は戻っても残る', async ({ page }) => {
  const asked: string[] = []
  await page.route('**/api/v1/reviews/*/thanks', route => {
    asked.push(route.request().method())
    return route.fulfill({ json: { thanked: true, thanks_count: 2 } })
  })
  const own = { ...ownReview, is_own: true, thanked: false, thanks_count: 3 }
  const other = { ...otherReview, is_own: false, thanked: false, thanks_count: 1 }
  await openLecture(page, [own, other])
  const thanks = page.getByRole('button', { name: /ありがとう/ })
  // 自分のレビューには送れないので、件数だけを見せる
  await expect(thanks).toHaveCount(1)
  await expect(page.getByText('3', { exact: true })).toBeVisible()

  await mockReviews(page, [own, { ...other, thanked: true, thanks_count: 2 }])
  await thanks.click()
  await expect(thanks).toHaveAccessibleName(/2\s*ありがとう済み/)
  await leaveAndComeBack(page)
  await expect(thanks).toHaveAccessibleName(/2\s*ありがとう済み/)
  expect(asked).toEqual(['POST'])
})

test('レビューを編集して別の画面へ移り、「戻る」で開いても、編集後の内容を表示する', async ({ page }) => {
  const own = { ...ownReview, is_own: true, thanked: false }
  const content = '編集した後の本文です。戻ってきたときにも、この内容が表示されることを確認します。'
  await openLecture(page, [own])
  await page.route(`**/api/v1/reviews/${own.id}`, route =>
    route.fulfill({ json: { success: true, review: { ...own, content } } }))
  await page.getByRole('button', { name: '編集', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'レビューを編集' })
  await dialog.getByLabel('レビュー内容').fill(content)
  await mockReviews(page, [{ ...own, content }])
  await dialog.getByRole('button', { name: '更新', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText(content)).toBeVisible()
  await leaveAndComeBack(page)
  await expect(page.getByText(content)).toBeVisible()
})

test('ぼかして見せる架空の文章を、本物のレビューとして読み上げない', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockReviews(page, [ownReview, { ...otherReview, content: fixtures.secondReviewPreview }], false)
  await page.goto(path)
  await expect(page.getByRole('button', { name: /レビューして閲覧する/ })).toBeVisible()
  await expect(page.getByText('この授業は非常に興味深く')).toHaveCount(1)
  expect(await page.locator('main').ariaSnapshot()).not.toContain('この授業は非常に興味深く')
})
