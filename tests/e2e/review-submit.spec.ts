import { expect, test, type Page } from '@playwright/test'
import { fixtures, mockLectureDetail, mockSession } from './review-access.helpers'

// レビュー投稿画面: 投稿できなかった理由が分かり、入力した内容が残り、同じ投稿を2件作らせないこと。

const content = '毎回の課題が丁寧で、内容の理解が深まりました。テスト前の復習にも役立ちます。'
const form = `/lectures/${fixtures.lectureId}/review`
const submit = (page: Page) => page.getByRole('button', { name: 'レビューを投稿' })
const alertText = (page: Page, text: string) => page.getByRole('alert').filter({ hasText: text })

const mockRecaptcha = (page: Page, available = () => true) =>
  page.route('https://www.google.com/recaptcha/**', route => available()
    ? route.fulfill({
      contentType: 'text/javascript',
      body: "window.grecaptcha = { ready: run => run(), execute: async () => 'test-token' }",
    })
    : route.abort())

test.beforeEach(async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
})

test('reCAPTCHA を読み込めないと理由を表示し、つながった後に押し直すと投稿できる', async ({ page }) => {
  let available = false
  const tokens: string[] = []
  await mockRecaptcha(page, () => available)
  await page.route('**/api/v1/lectures/*/reviews', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    tokens.push(route.request().postDataJSON().token)
    return route.fulfill({ status: 201, json: { success: true, review: fixtures.firstReview } })
  })
  await page.goto(form)
  await page.locator('#content').fill(content)
  await submit(page).click()
  await expect(alertText(page, 'reCAPTCHA')).toContainText('入力した内容は残っています')
  await expect(page.locator('#content')).toHaveValue(content)
  expect(tokens).toEqual([])

  available = true
  await submit(page).click()
  await expect(page).toHaveURL(new RegExp(`/lectures/${fixtures.lectureId}$`))
  expect(tokens).toEqual(['test-token'])
})

test('reCAPTCHA の本体だけ読み込めなかったときも、押し直すと、途中の状態を消してから読み込み直して投稿できる', async ({ page }) => {
  const urls: string[] = []
  await page.clock.install()
  await page.route('https://www.google.com/recaptcha/**', route => {
    urls.push(route.request().url())
    return route.fulfill({
      contentType: 'text/javascript',
      // 最初の読み込みは、本体（gstatic.com）が届かず ready が呼ばれないままの状態
      body: urls.length === 1
        ? 'window.___grecaptcha_cfg = {}; window.grecaptcha = { ready() {} }'
        : `window.leftover = '___grecaptcha_cfg' in window
           window.grecaptcha = { ready: run => run(), execute: async () => 'test-token' }`,
    })
  })
  await page.route('**/api/v1/lectures/*/reviews', route => route.request().method() === 'POST'
    ? route.fulfill({ status: 201, json: { success: true, review: fixtures.firstReview } })
    : route.fallback())
  await page.goto(form)
  await page.locator('#content').fill(content)
  await submit(page).click()
  await expect(page.getByRole('button', { name: '投稿中' })).toBeVisible()
  await page.clock.fastForward(10_000)
  await expect(alertText(page, 'reCAPTCHA')).toContainText('入力した内容は残っています')

  await submit(page).click()
  await expect(page).toHaveURL(new RegExp(`/lectures/${fixtures.lectureId}$`))
  // 同じ URL だと、Chrome は応答のない前回の通信が終わるのを待つ
  expect(new Set(urls).size).toBe(2)
  // 残っていると、reCAPTCHA のバッジが二重に出る
  expect(await page.evaluate(() => (window as unknown as { leftover: boolean }).leftover)).toBe(false)
})

test('投稿できてから授業のページへ移るまでの間は、もう一度投稿できない', async ({ page }) => {
  let posts = 0
  let release = () => {}
  const held = new Promise<void>(resolve => { release = resolve })
  await mockRecaptcha(page)
  await page.route('**/api/v1/lectures/*/reviews', route => {
    if (route.request().method() !== 'POST') return route.fallback()
    posts += 1
    return route.fulfill({ status: 201, json: { success: true, review: fixtures.firstReview } })
  })
  await page.route(url => url.pathname === `/lectures/${fixtures.lectureId}`, async route => {
    await held
    await route.continue()
  })
  await page.goto(form)
  await page.locator('#content').fill(content)
  await submit(page).click()
  await expect(page.getByRole('button', { name: '投稿しました' })).toBeDisabled()
  release()
  await expect(page).toHaveURL(new RegExp(`/lectures/${fixtures.lectureId}$`))
  expect(posts).toBe(1)
})

for (const [name, fail] of [
  ['応答が届かない', { abort: true }],
  ['サーバーがエラーを返す', { abort: false }],
] as const) {
  test(`${name}ときは、押し直す前に授業のページで確認するよう案内する`, async ({ page }) => {
    await mockRecaptcha(page)
    await page.route('**/api/v1/lectures/*/reviews', route => {
      if (route.request().method() !== 'POST') return route.fallback()
      return fail.abort ? route.abort('connectionreset') : route.fulfill({ status: 503, body: 'timeout' })
    })
    await page.goto(form)
    await page.locator('#content').fill(content)
    await submit(page).click()
    const alert = alertText(page, '投稿できたか確認できませんでした')
    await expect(alert).toBeVisible()
    // 入力した内容を残したまま確認できるよう、別のタブで開く
    const link = alert.getByRole('link', { name: /授業のページ/ })
    await expect(link).toHaveAttribute('href', `/lectures/${fixtures.lectureId}`)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(page.locator('#content')).toHaveValue(content)
    await expect(submit(page)).toBeEnabled()
  })
}

test('コメントが短いと、理由を表示してコメント欄へ移動する', async ({ page }) => {
  await mockRecaptcha(page)
  await page.goto(form)
  await page.locator('#content').fill('短い')
  await submit(page).click()
  await expect(page.locator('#content')).toBeFocused()
  await expect(page.locator('#content')).toHaveAccessibleDescription(/30文字以上/)
})

test('選んだ星が、読み上げでも分かる', async ({ page }) => {
  await mockRecaptcha(page)
  await page.goto(form)
  const pressed = page.getByRole('group', { name: /総合評価/ }).getByRole('button', { pressed: true })
  await expect(pressed).toHaveAccessibleName('3つ星を選択')
  await page.getByRole('button', { name: '5つ星を選択' }).click()
  await expect(pressed).toHaveAccessibleName('5つ星を選択')
})

test('授業を取得できずに授業選択へ移った後、「戻る」1回で前の画面へ戻れる', async ({ page }) => {
  await mockRecaptcha(page)
  await page.route(`**/api/v1/lectures/${fixtures.lectureId}`, route => route.fulfill({ status: 503, json: {} }))
  await page.goto('/faq')
  await page.goto(form)
  await expect(page).toHaveURL(/\/reviews\/new$/)
  await page.goBack()
  await expect(page).toHaveURL(/\/faq$/)
})
