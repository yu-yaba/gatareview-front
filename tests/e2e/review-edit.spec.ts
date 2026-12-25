import { expect, test, type Page, type Route } from '@playwright/test'
import { mockSession, dismissInstallPromptIfVisible } from './review-access.helpers'

test.beforeEach(async ({ page }) => {
  await mockSession(page, {
    authenticated: true,
    user: { id: '1', name: 'テスト利用者', email: 'test@example.com' },
    backendToken: 'test-only-backend-token',
  })
})

for (const scenario of [
  { name: '既存の短文を保持したまま半星評価を編集できる', original: '既存の短文レビューです', changed: false },
  { name: '既存の1000文字超の本文を保持したまま半星評価を編集できる', original: '旧'.repeat(1001), changed: false },
  { name: '新しく短い本文へ変更した場合は送信を拒否する', original: '元'.repeat(30), changed: true },
]) {
  test(scenario.name, async ({ page }) => {
    const review = {
      id: 100, rating: 3.5, content: scenario.original, textbook: '', attendance: '', grading_type: '',
      content_difficulty: '', content_quality: '', period_year: '', period_term: '', thanks_count: 0,
      created_at: '2026-10-01T00:00:00Z', lecture: { id: 3886, title: 'テスト授業', lecturer: 'テスト教員', faculty: '工学部' },
    }
    let updated: { content: string; rating: number } | null = null
    await page.route('**/api/v1/mypage/reviews**', route => route.fulfill({ json: {
      reviews: [review], pagination: { current_page: 1, total_pages: 1, total_count: 1, per_page: 10 },
      statistics: { total_reviews: 1, average_rating: 3.5 },
    } }))
    await page.route('**/api/v1/reviews/100', async route => {
      expect(route.request().method()).toBe('PATCH')
      expect(route.request().headers().authorization).toBe('Bearer test-only-backend-token')
      updated = route.request().postDataJSON().review
      await route.fulfill({ json: { review: { ...review, ...updated } } })
    })
    await page.goto('/mypage/reviews')
    await dismissInstallPromptIfVisible(page)
    await page.getByRole('button', { name: '編集', exact: true }).click()
    const modal = page.locator('.ReactModal__Content')
    const textarea = modal.locator('textarea')
    if (scenario.changed) await textarea.fill('新しく変更した短文')
    expect(await textarea.evaluate(element => (element as HTMLTextAreaElement).checkValidity())).toBe(true)
    // 半星の既存UIで5番目の星の左側を選ぶと4.5点になる。
    await modal.locator('span[data-index="4"]').click({ position: { x: 5, y: 15 } })
    await expect(modal.getByText('4.5', { exact: true })).toBeVisible()
    await modal.getByRole('button', { name: '更新', exact: true }).click()
    if (scenario.changed) {
      await expect(page.getByText('コメントは前後の空白・改行を除いて30文字以上で入力してください', { exact: true })).toBeVisible()
      expect(updated).toBeNull()
      await expect(modal).toBeVisible()
    } else {
      await expect(modal).toHaveCount(0)
      // 変えた項目だけを送る（変えていない短い本文を送り直さない）
      expect(updated).toEqual({ rating: 4.5 })
    }
  })
}

test.describe('マイページの編集画面', () => {
  const review = {
    id: 100, rating: 3.5, content: '編集前のレビュー本文です。毎回の課題が丁寧で、理解が深まりました。',
    textbook: '必要', attendance: '', grading_type: '', content_difficulty: '', content_quality: '',
    period_year: '2020', period_term: '前期', thanks_count: 0, created_at: '2026-10-01T00:00:00Z',
    lecture: { id: 3886, title: 'テスト授業', lecturer: 'テスト教員', faculty: '工学部' },
  }
  const modal = (page: Page) => page.getByRole('dialog', { name: 'レビューを編集' })

  async function openEditor(page: Page, reply: (route: Route) => unknown = route => route.fallback()) {
    await page.route('**/api/v1/mypage/reviews**', route => route.fulfill({ json: {
      reviews: [review], pagination: { current_page: 1, total_pages: 1, total_count: 1, per_page: 10 },
      statistics: { total_reviews: 1, average_rating: 3.5 },
    } }))
    await page.route('**/api/v1/reviews/100', reply)
    await page.goto('/mypage/reviews')
    await page.getByRole('button', { name: '編集', exact: true }).click()
    await expect(modal(page)).toBeVisible()
  }

  test('どの欄にも名前があり、いまの選択肢にない古い値も選んだまま表示する', async ({ page }) => {
    await openEditor(page)
    await expect(modal(page).getByRole('slider', { name: '総合評価' })).toBeVisible()
    await expect(modal(page).getByLabel('レビュー内容')).toHaveValue(review.content)
    await expect(modal(page).getByLabel('教科書')).toHaveValue('必要')
    await expect(modal(page).getByLabel('授業を受けた年')).toHaveValue('2020')
    await expect(modal(page).getByLabel('開講')).toHaveValue('前期')
  })

  test('変えた項目だけを送る', async ({ page }) => {
    let sent: unknown
    await openEditor(page, route => {
      sent = route.request().postDataJSON()
      return route.fulfill({ json: { success: true, review: { ...review, attendance: 'なし' } } })
    })
    await modal(page).getByLabel('出席確認').selectOption('なし')
    await modal(page).getByRole('button', { name: '更新', exact: true }).click()
    await expect(modal(page)).toHaveCount(0)
    expect(sent).toEqual({ review: { attendance: 'なし' } })
  })

  test('書きかけの内容は、Esc を押しても確認なしに消えない', async ({ page }) => {
    const answers = [false, true]
    const messages: string[] = []
    page.on('dialog', dialog => {
      messages.push(dialog.message())
      return answers.shift() ? dialog.accept() : dialog.dismiss()
    })
    await openEditor(page)
    const content = modal(page).getByLabel('レビュー内容')
    await content.fill(`${review.content}追記`)
    await page.keyboard.press('Escape')
    await expect(content).toHaveValue(`${review.content}追記`)
    await page.keyboard.press('Escape')
    await expect(modal(page)).toHaveCount(0)
    expect(messages).toEqual(Array(2).fill('変更は保存されていません。編集をやめますか？'))
  })

  test('保存に失敗した理由を編集画面の中に表示し、入力した内容を残す', async ({ page }) => {
    await openEditor(page, route => route.fulfill({ status: 422, json: { success: false, errors: ['コメントが重複しています'] } }))
    await modal(page).getByLabel('レビュー内容').fill(`${review.content}追記`)
    await modal(page).getByRole('button', { name: '更新', exact: true }).click()
    await expect(modal(page).getByRole('alert')).toHaveText('コメントが重複しています')
    await expect(modal(page).getByLabel('レビュー内容')).toHaveValue(`${review.content}追記`)
  })

  test('保存の応答を待つ間は閉じない', async ({ page }) => {
    let respond = () => {}
    const held = new Promise<void>(resolve => { respond = resolve })
    await openEditor(page, async route => {
      await held
      await route.fulfill({ json: { success: true, review } })
    })
    await modal(page).getByLabel('出席確認').selectOption('なし')
    await modal(page).getByRole('button', { name: '更新', exact: true }).click()
    await expect(modal(page).getByRole('button', { name: '更新中...' })).toBeVisible()
    await page.keyboard.press('Escape')
    await modal(page).getByRole('button', { name: '閉じる' }).click()
    await expect(modal(page)).toBeVisible()
    respond()
    await expect(modal(page)).toHaveCount(0)
  })
})
