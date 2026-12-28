import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { faqData } from '../../app/faq/faqData'
import {
  buildLectureReviewsResponse, fixtures, mockAuthMe, mockHomePageData, mockLectureDetail, mockLectureReviews,
  mockLectureStatusEndpoints, mockSession,
} from './review-access.helpers'

// 主な画面を axe（アクセシビリティの自動チェック）にかける。ボタンや入力欄の名前がない、見出しやラベルの
// 関連付けが切れている、といった問題を、画面を直すたびに見つけるため。
// 文字色の濃さ（color-contrast）は、配色全体の見直しが必要なため対象外にしている。

const axe = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8')
const loggedIn = {
  authenticated: true as const,
  user: { id: '1', name: 'テスト利用者', email: 'test@example.com', reviews_count: 1 },
  backendToken: 'test-only-backend-token',
}

async function expectNoViolations(page: Page) {
  await page.evaluate(axe)
  const violations = await page.evaluate(async () => {
    const result = await (window as any).axe.run(document, {
      runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'],
      rules: { 'color-contrast': { enabled: false } },
    })
    return result.violations.map((violation: any) => ({
      rule: violation.id, help: violation.help, nodes: violation.nodes.map((node: any) => node.html.slice(0, 200)),
    }))
  })
  expect(violations).toEqual([])
}

async function mockPages(page: Page, session: Parameters<typeof mockSession>[1]) {
  await mockSession(page, session)
  await mockAuthMe(page, loggedIn.user)
  await mockHomePageData(page)
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockLectureReviews(page, buildLectureReviewsResponse({
    restrictionEnabled: true, accessGranted: session.authenticated, maskContent: true,
    reviews: [fixtures.firstReview, fixtures.secondReview],
  }))
  await mockLectureStatusEndpoints(page, {}, fixtures.lectureId, [fixtures.firstReview.id, fixtures.secondReview.id])
  await page.route('**/api/v1/mypage', route => route.fulfill({ json: fixtures.mypageResponse }))
  const [review] = fixtures.mypageResponse.user_reviews
  const [bookmark] = fixtures.mypageResponse.bookmarked_lectures
  const pagination = { current_page: 1, total_pages: 3, total_count: 21, per_page: 10 }
  await page.route('**/api/v1/mypage/reviews**', route => route.fulfill({ json: {
    reviews: [review], pagination, statistics: { total_reviews: 21, average_rating: 4 },
  } }))
  await page.route('**/api/v1/mypage/bookmarks**', route => route.fulfill({ json: {
    bookmarks: [bookmark], pagination, statistics: { total_bookmarks: 21 },
  } }))
}

// スマホの幅では文字を隠してアイコンだけにするボタンがあり、名前の付け忘れが起きやすい
test.use({ viewport: { width: 390, height: 844 } })

for (const [path, ready] of [
  ['/', '現在の総レビュー数'],
  ['/lectures', '件の授業が見つかりました'],
  [`/lectures/${fixtures.lectureId}`, fixtures.firstReview.content],
  [`/lectures/${fixtures.lectureId}/review`, '授業の評価とコメントを投稿してください'],
  ['/reviews/new', 'レビューする授業を選択'],
  ['/faq', 'よくある質問'],
  ['/terms', '利用規約'],
  ['/privacy', 'プライバシーポリシー'],
  ['/auth/signin', 'ガタレビュにログイン'],
  ['/not-found-page', '404'],
]) {
  test(`未ログイン ${path}`, async ({ page }) => {
    await mockPages(page, { authenticated: false })
    await page.goto(path)
    await expect(page.getByText(ready).first()).toBeVisible()
    await expectNoViolations(page)
  })
}

for (const [path, ready] of [
  ['/mypage', fixtures.mypageResponse.user.email],
  ['/mypage/reviews', fixtures.mypageResponse.user_reviews[0].lecture.title],
  ['/mypage/bookmarks', fixtures.mypageResponse.bookmarked_lectures[0].title],
  [`/lectures/${fixtures.lectureId}`, fixtures.secondReview.content],
  ['/auth/signout', 'ガタレビュからログアウトします'],
]) {
  test(`ログイン中 ${path}`, async ({ page }) => {
    await mockPages(page, loggedIn)
    await page.goto(path)
    await expect(page.getByText(ready).first()).toBeVisible()
    await expectNoViolations(page)
  })
}

test('開いた状態の、レビューの編集画面・詳細検索・ログイン案内', async ({ page }) => {
  await mockPages(page, loggedIn)
  await page.goto('/mypage/reviews')
  await page.getByRole('button', { name: '編集', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'レビューを編集' })).toBeVisible()
  await expectNoViolations(page)

  await page.goto('/lectures')
  await page.getByRole('button', { name: /詳細検索/ }).click()
  await expect(page.locator('#textbook')).toBeVisible()
  await expectNoViolations(page)

  await mockPages(page, { authenticated: false })
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await page.getByRole('button', { name: 'ブックマーク', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'ブックマーク機能' })).toBeVisible()
  await expectNoViolations(page)
})

test('件数だけを見せる「ありがとう」にも、読み上げ用の名前がある', async ({ page }) => {
  await mockPages(page, loggedIn)
  await page.goto(`/lectures/${fixtures.lectureId}`)
  await expect(page.getByRole('button', { name: /ありがとう/ })).toHaveCount(2)
})

test('「よくある質問」の回答は、開くまで読み上げの対象にしない', async ({ page }) => {
  await mockPages(page, { authenticated: false })
  await page.goto('/faq')
  const [{ question, answer }] = faqData
  await expect(page.getByRole('button', { name: question })).toBeVisible()
  await expect(page.getByText(answer)).toBeHidden()
  await page.getByRole('button', { name: question }).click()
  await expect(page.getByText(answer)).toBeVisible()
})
