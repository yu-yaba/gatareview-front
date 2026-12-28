import { expect, test } from '@playwright/test'
import { mockHomePageData, mockSession } from './review-access.helpers'

test.describe('JavaScript が動く前', () => {
  test.use({ javaScriptEnabled: false })

  // 通信や端末が遅いと、この状態がしばらく続く。検索エンジンも、この内容を読む
  test('ホームの見出しと検索欄が見え、レビュー数を0件と表示しない', async ({ page }) => {
    await mockSession(page, { authenticated: false })
    await mockHomePageData(page, { totalReviewsCount: 1234 })
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(page.getByPlaceholder('授業名、教授名で検索...')).toBeVisible()
    await expect(page.getByText('現在の総レビュー数').locator('..')).toContainText('1234件')
    // 数字を出す前に「件」だけを見せない
    await expect(page.getByText('件', { exact: true })).toHaveCSS('opacity', '0')
    // ページ全体をフェードインで隠さない
    const hidden = await page.getByRole('heading', { level: 1 }).evaluate(element => {
      for (let node: Element | null = element; node; node = node.parentElement) {
        if (getComputedStyle(node).opacity === '0') return node.className
      }
      return null
    })
    expect(hidden).toBeNull()
  })
})
