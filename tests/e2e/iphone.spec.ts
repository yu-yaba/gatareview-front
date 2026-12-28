import { expect, test, type Page } from '@playwright/test'
import {
  buildLectureReviewsResponse, dismissInstallPromptIfVisible, fixtures, mockHomePageData, mockLectureDetail,
  mockLectureReviews, mockMypage, mockSession,
} from './review-access.helpers'

// 主な操作の確認。CI では iPhone の Safari と同じ描画エンジン（WebKit）でも実行する。

const loggedIn = {
  authenticated: true as const,
  user: { id: '1', name: 'テスト利用者', email: 'test@example.com' },
  backendToken: 'test-only-backend-token',
}
const errors: string[] = []

test.beforeEach(async ({ page }) => {
  errors.length = 0
  page.on('pageerror', error => errors.push(error.message))
  await page.route('https://www.google.com/recaptcha/**', route => route.abort())
})
test.afterEach(() => expect(errors).toEqual([]))

async function expectFitsWidth(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
}

test('ホームで検索し、授業を開いて、検索結果へ戻れる', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockHomePageData(page)
  await mockLectureDetail(page, fixtures.lectureResponse)
  await page.goto('/')
  await dismissInstallPromptIfVisible(page)
  await expectFitsWidth(page)
  const input = page.getByPlaceholder('授業名、教授名で検索...')
  await input.fill('テスト')
  await input.press('Enter')
  await expect(page).toHaveURL(url => url.pathname === '/lectures' && url.searchParams.get('search') === 'テスト')
  await expect(page.getByRole('heading', { name: 'テスト用授業' })).toBeVisible()
  await expectFitsWidth(page)
  await page.locator(`main a[href="/lectures/${fixtures.lectureId}"]`).click()
  await expect(page.getByText(fixtures.firstReview.content)).toBeVisible()
  await expectFitsWidth(page)
  await page.goBack()
  await expect(page.getByPlaceholder('授業・教授')).toHaveValue('テスト')
  await expect(page.getByRole('heading', { name: 'テスト用授業' })).toBeVisible()
})

test('レビューを投稿すると、授業の画面へ戻る', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  let posted: { review: { rating: number; content: string }; token: string } | undefined
  await page.route('**/api/v1/lectures/*/reviews', route => {
    if (route.request().method() !== 'POST') return route.continue()
    posted = route.request().postDataJSON()
    return route.fulfill({ json: { success: true } })
  })
  await page.goto(`/lectures/${fixtures.lectureId}/review`)
  await expect(page.getByRole('heading', { name: 'テスト用授業' })).toBeVisible()
  await dismissInstallPromptIfVisible(page)
  await expectFitsWidth(page)
  await page.evaluate(() => {
    Object.defineProperty(window, 'grecaptcha', { configurable: true, value: { execute: async () => 'test-token' } })
  })
  await page.getByRole('button', { name: '4つ星を選択' }).click()
  await page.locator('#content').fill('スマホから投稿できることを確認するための、三十文字以上の本文です。')
  await page.getByRole('button', { name: 'レビューを投稿', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/lectures/${fixtures.lectureId}$`))
  expect(posted).toMatchObject({ token: 'test-token', review: { rating: 4 } })
})

test('ログイン中は、マイページから自分のレビューを編集できる', async ({ page }) => {
  await mockSession(page, loggedIn)
  await mockMypage(page)
  await page.route('**/api/v1/reviews/8001', route => route.fulfill({
    json: { review: { id: 8001, ...route.request().postDataJSON().review } },
  }))
  await page.goto('/mypage')
  await expect(page.getByRole('heading', { name: 'マイページ' })).toBeVisible()
  await dismissInstallPromptIfVisible(page)
  await expectFitsWidth(page)
  await page.getByRole('button', { name: '編集' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('textarea').fill('スマホから編集できることを確認するための、三十文字以上の本文です。')
  await dialog.getByRole('button', { name: '更新' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('スマホから編集できることを確認するための、三十文字以上の本文です。')).toBeVisible()
})

test('「ありがとう」を押し、再読み込みしてから取り消しても、どちらの結果も表示する', async ({ page }) => {
  // 操作の番号は Cookie に残る（useReviewChanges）。再読み込みの後の操作も、その続きの番号になる
  const mockReview = (thanked: boolean, thanks_count: number) => mockLectureReviews(page, buildLectureReviewsResponse({
    restrictionEnabled: false, accessGranted: true, reviews: [{ ...fixtures.secondReview, is_own: false, thanked, thanks_count }],
  }))
  await mockSession(page, loggedIn)
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockReview(false, 1)
  await page.route('**/api/v1/reviews/*/thanks', route =>
    route.fulfill({ json: { thanks_count: route.request().method() === 'POST' ? 2 : 1 } }))
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await dismissInstallPromptIfVisible(page)
  await expectFitsWidth(page)
  const thanks = page.getByRole('button', { name: /ありがとう/ })
  await thanks.click()
  await expect(thanks).toHaveAccessibleName(/2\s*ありがとう済み/)
  await mockReview(true, 2)
  await page.reload()
  await thanks.click()
  await expect(thanks).toHaveAccessibleName(/1\s*ありがとう$/)
  // マイページでの操作も同じ番号で数えるので、Cookie はサイト全体で共有する
  const cookies = await page.context().cookies()
  expect(cookies.find(cookie => cookie.name === 'last-review-change')).toMatchObject({ value: '2', path: '/' })
})
