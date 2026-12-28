import { expect, test } from '@playwright/test'
import { mockSession } from './review-access.helpers'

// 投稿する授業を選ぶ画面（/reviews/new）の検索。

test.beforeEach(async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await page.route('**/api/v1/lectures?**', route => {
    const query = new URL(route.request().url()).searchParams
    const number = Number(query.get('page'))
    return route.fulfill({ json: {
      lectures: Array.from({ length: 20 }, (_, i) => ({ id: number * 100 + i, title: `${query.get('search')}の授業${(number - 1) * 20 + i + 1}`, lecturer: 'テスト教員' })),
      pagination: { current_page: number, total_pages: 3, total_count: 60, per_page: 20 },
    } })
  })
})

test('続けて検索しても、1ページ分の20件をすべて表示する', async ({ page }) => {
  await page.goto('/reviews/new')
  const input = page.getByPlaceholder('授業名、講師名で検索...')
  for (const word of ['英語', '英語A']) {
    await input.fill(word)
    await expect(page.getByText(`「${word}」の検索結果: 60件`)).toBeVisible()
  }
  await page.getByRole('button', { name: '次へ' }).scrollIntoViewIfNeeded()
  await expect(page.getByRole('heading', { name: /^英語Aの授業\d+$/ })).toHaveCount(20)
})

test('入力の途中の検索で履歴を増やさず、「戻る」1回で前の画面へ戻れる', async ({ page }) => {
  await page.goto('/')
  await page.goto('/reviews/new')
  const input = page.getByPlaceholder('授業名、講師名で検索...')
  for (const word of ['英', '英語', '英語A']) {
    await input.fill(word)
    await expect(page.getByText(`「${word}」の検索結果: 60件`)).toBeVisible()
  }
  await expect(page).toHaveURL(url => url.searchParams.get('search') === '英語A')
  await page.goBack()
  await expect(page).toHaveURL('/')
})

test('ページを移った後の「戻る」では、前のページの結果に戻る', async ({ page }) => {
  await page.goto('/reviews/new')
  await page.getByPlaceholder('授業名、講師名で検索...').fill('英語')
  await expect(page.getByRole('heading', { name: '英語の授業1', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '次へ' }).click()
  await expect(page.getByRole('heading', { name: '英語の授業21', exact: true })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: '英語の授業1', exact: true })).toBeVisible()
  await expect(page.getByPlaceholder('授業名、講師名で検索...')).toHaveValue('英語')
})

test('ページを移ると結果の先頭へフォーカスが移り、読み込み中に入力を始めた人のカーソルは奪わない', async ({ page }) => {
  await page.goto('/reviews/new')
  const input = page.getByPlaceholder('授業名、講師名で検索...')
  const next = page.getByRole('button', { name: '次へ' })
  await input.fill('英語')
  await next.click()
  await expect(page.getByRole('heading', { name: '英語の授業21', exact: true })).toBeVisible()
  await expect(page.getByText('「英語」の検索結果: 60件')).toBeFocused()

  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await page.route('**/api/v1/lectures?**page=3**', async route => { await held; await route.fallback() })
  await next.click()
  await expect(page.getByRole('status', { name: '検索中' })).toBeVisible()
  await input.click()
  await input.press('End')
  await input.pressSequentially('ABC', { delay: 50 })
  release()
  await expect(page.getByText('「英語ABC」の検索結果: 60件')).toBeVisible()
  await expect(input).toBeFocused()
})

test('いまのページの番号を押しても、検索し直さない', async ({ page }) => {
  let searches = 0
  page.on('request', request => { if (request.url().includes('/api/v1/lectures?')) searches += 1 })
  await page.clock.install()
  await page.goto('/reviews/new?search=英語')
  await expect(page.getByText('「英語」の検索結果: 60件')).toBeVisible()
  const before = searches
  await page.clock.fastForward(10 * 60_000) // 検索結果を使い回す5分を過ぎた状態にする
  await page.getByRole('button', { name: '1', exact: true }).click()
  await page.waitForTimeout(300)
  expect(searches).toBe(before)
})

test('検索欄を空にすると案内に戻り、履歴は増やさない', async ({ page }) => {
  await page.goto('/')
  await page.goto('/reviews/new?search=英語')
  await expect(page.getByText('「英語」の検索結果: 60件')).toBeVisible()
  await page.getByPlaceholder('授業名、講師名で検索...').fill('')
  await expect(page.getByText('授業名または講師名を入力して検索してください')).toBeVisible()
  await expect(page).toHaveURL('/reviews/new')
  await page.goBack()
  await expect(page).toHaveURL('/')
})
