import { expect, test } from '@playwright/test'
import {
  buildLectureReviewsResponse, fixtures, mockLectureDetail, mockLectureReviews, mockSession,
} from './review-access.helpers'

// ログインした後、元の授業に戻れること。別のサイトへ移動させる細工は受け付けないこと。

const loggedIn = {
  authenticated: true as const,
  user: { id: '1', name: 'テスト利用者', email: 'test@example.com' },
  backendToken: 'test-only-backend-token',
}

test('授業詳細のログイン案内からログインすると、同じ授業に戻る', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockLectureReviews(page, buildLectureReviewsResponse({
    restrictionEnabled: false, accessGranted: true, reviews: [fixtures.firstReview],
  }))
  await page.route('**/api/auth/providers', route => route.fulfill({ json: {
    google: { id: 'google', name: 'Google', type: 'oauth', signinUrl: '/api/auth/signin/google', callbackUrl: '/api/auth/callback/google' },
  } }))
  await page.route('**/api/auth/csrf', route => route.fulfill({ json: { csrfToken: 'test-only-csrf-token' } }))
  let returnTo: string | null = null
  await page.route('**/api/auth/signin/google**', route => {
    returnTo = new URLSearchParams(route.request().postData() ?? '').get('callbackUrl')
    return route.fulfill({ json: { url: '/faq' } })
  })
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await page.getByRole('button', { name: 'ブックマーク', exact: true }).click()
  await page.getByRole('dialog').getByRole('link', { name: 'ログインする' }).click()
  await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=/)
  await page.getByRole('button', { name: /Google/ }).click()
  await expect.poll(() => returnTo).not.toBeNull()
  expect(new URL(returnTo!, page.url()).pathname).toBe(`/lectures/${fixtures.lectureId}`)
})

test('レビュー閲覧の案内と、別のアカウントでのログインでも、戻り先を引き継ぐ', async ({ page }) => {
  const returnTo = `callbackUrl=${encodeURIComponent(`/lectures/${fixtures.lectureId}`)}`
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockLectureReviews(page, buildLectureReviewsResponse({
    restrictionEnabled: true, accessGranted: false, reviews: [fixtures.firstReview, fixtures.secondReview], maskContent: true,
  }))
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await page.getByRole('button', { name: /レビューして閲覧する/ }).click()
  await expect(page.getByRole('dialog').getByRole('link', { name: 'ログインする' })).toHaveAttribute('href', `/auth/signin?${returnTo}`)
  await page.goto(`/auth/signin?${returnTo}`)
  await expect(page.locator('a[href*="force=true"]')).toHaveAttribute('href', `/auth/signin?force=true&${returnTo}`)
})

// 受け付ける戻り先の一覧は、関数のテスト（tests/unit/login-destination.test.cjs）で確認する
test('ログイン中にログイン画面を開くと、授業詳細なら戻り、それ以外の戻り先ならマイページへ移る', async ({ page }) => {
  await mockSession(page, loggedIn)
  await mockLectureDetail(page, fixtures.lectureResponse)
  await page.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
  const lecturePath = `/lectures/${fixtures.lectureId}`
  for (const [callbackUrl, destination] of [
    [`https://example.invalid${lecturePath}`, lecturePath],
    ['//example.invalid', '/mypage'],
  ]) {
    await page.goto(`/auth/signin?${new URLSearchParams({ callbackUrl })}`)
    await expect(page, callbackUrl).toHaveURL(destination)
  }
})
