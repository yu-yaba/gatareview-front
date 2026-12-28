import { expect, test, type Page } from '@playwright/test'
import { mockSession } from './review-access.helpers'

// マイページの一覧（投稿したレビュー・ブックマーク）を、スマホの幅とキーボードで使えること。

const pages = 8
const lecture = (id: number) => ({
  id, title: `とても長い名前の授業その${id}（情報工学プログラム・知能情報システムプログラム対象）`,
  lecturer: 'テスト教員', faculty: 'T:工学部',
})
const pagination = (current: number) => ({ current_page: current, total_pages: pages, total_count: pages * 10, per_page: 10 })
const currentPage = (url: string) => Number(new URL(url).searchParams.get('page') || 1)
const items = <T,>(page: number, build: (id: number) => T) => Array.from({ length: 10 }, (_, i) => build(page * 100 + i))

test.beforeEach(async ({ page }) => {
  await mockSession(page, {
    authenticated: true,
    user: { id: '1', name: 'テスト利用者', email: 'test@example.com' },
    backendToken: 'test-only-backend-token',
  })
  await page.route('**/api/v1/mypage/bookmarks**', route => {
    const current = currentPage(route.request().url())
    return route.fulfill({ json: {
      bookmarks: items(current, id => ({ ...lecture(id), avg_rating: 4, review_count: 1, bookmarked_at: '2026-10-01T00:00:00Z' })),
      pagination: pagination(current), statistics: { total_bookmarks: pages * 10 },
    } })
  })
  await page.route('**/api/v1/mypage/reviews**', route => {
    const current = currentPage(route.request().url())
    return route.fulfill({ json: {
      reviews: items(current, id => ({
        id, rating: 4, content: '一覧の表示を確認するためのレビュー本文です。毎回の課題が丁寧でした。', thanks_count: 0,
        textbook: '', attendance: '', grading_type: '', content_difficulty: '', content_quality: '',
        period_year: '', period_term: '', created_at: '2026-10-01T00:00:00Z', lecture: lecture(id),
      })),
      pagination: pagination(current), statistics: { total_reviews: pages * 10, average_rating: 4 },
    } })
  })
})

const paginationBar = (page: Page) => page.getByRole('navigation', { name: 'ページ送り' })

for (const [path, heading] of [
  ['/mypage/reviews', '投稿したレビュー'],
  ['/mypage/bookmarks', 'ブックマークした授業'],
] as const) {
  test(`${path}: ページ数が多くても画面に収まり、移動後は見出しにフォーカスが移る`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`${path}?page=4`)
    await expect(paginationBar(page).getByRole('button', { name: '4', exact: true })).toHaveAttribute('aria-current', 'page')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
    for (const button of await paginationBar(page).getByRole('button').all()) {
      const box = (await button.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
    }
    await paginationBar(page).getByRole('button', { name: '次へ' }).click()
    await expect(page).toHaveURL(/page=5/)
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeFocused()
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeInViewport()
  })

  test(`${path}: 取得に失敗した後の再試行で表示できたら、見出しにフォーカスが移る`, async ({ page }) => {
    let failing = true
    await page.route(`**/api/v1${path}**`, route => failing ? route.fulfill({ status: 503, json: {} }) : route.fallback())
    await page.goto(path)
    const retry = page.getByRole('button', { name: '再試行' })
    await expect(retry).toBeVisible()
    failing = false
    await retry.click()
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeFocused()
  })
}

test('ブックマーク一覧は、ボタンが授業名に重ならず、授業ごとの状態の取得もしない', async ({ page }) => {
  const statusRequests: string[] = []
  page.on('request', request => { if (/\/lectures\/\d+\/bookmarks/.test(request.url())) statusRequests.push(request.url()) })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/mypage/bookmarks')
  const title = (await page.getByRole('link', { name: lecture(100).title }).boundingBox())!
  const button = (await page.getByRole('button', { name: 'ブックマーク済み' }).first().boundingBox())!
  expect(button.y).toBeGreaterThanOrEqual(title.y + title.height)
  // 授業名に、画面の幅のほとんどを使えること
  expect(title.width).toBeGreaterThan(250)
  await expect(page.getByRole('button', { name: 'ブックマーク済み' })).toHaveCount(10)
  expect(statusRequests).toEqual([])
})
