import { expect, test, type Page } from '@playwright/test'
import {
  dismissInstallPromptIfVisible, fixtures, mockAuthMe, mockHomePageData, mockLectureDetail, mockSession,
} from './review-access.helpers'

// 授業の画面: 「ありがとう」と編集の結果が別の画面から戻っても残り、同じことを何度もAPIに問い合わせないこと。

const viewer = { id: '901', name: 'テスト利用者', email: 'viewer@example.com', reviews_count: 1 }
const [ownReview, otherReview] = [fixtures.firstReview, fixtures.secondReview]
const path = `/lectures/${fixtures.lectureId}`
const reviewsPath = `/api/v1${path}/reviews`

async function mockReviews(page: Page, reviews: object[], { accessGranted = true, status = 200, delayMs = 0 } = {}) {
  const api = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`
  await page.request.post(`${api}/_test/response`, { data: {
    path: reviewsPath, status, delayMs, body: { reviews, access: { restriction_enabled: !accessGranted, access_granted: accessGranted } },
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
async function reopen(page: Page) {
  await page.locator('header a[href="/"]').click()
  await page.locator(`main a[href="${path}"]`).first().click()
}

async function mockOwnReviews(page: Page, reviews: object[]) {
  const user_reviews = reviews.map(review => ({ ...fixtures.mypageResponse.user_reviews[0], ...review }))
  await page.route('**/api/v1/mypage', route => route.fulfill({ json: { ...fixtures.mypageResponse, user_reviews } }))
}

async function editOnMypage(page: Page, content: string) {
  await expect(page.locator('h1', { hasText: 'マイページ' })).toBeVisible()
  await page.locator('main button', { hasText: '編集' }).first().click()
  await page.getByLabel('レビュー内容').fill(content)
  await page.getByRole('button', { name: '更新', exact: true }).click()
}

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

  // リンクから開き直したときは、その間に他の人が送った分も含む、サーバーの最新の内容を表示する
  await mockReviews(page, [own, { ...other, thanked: true, thanks_count: 5 }])
  await reopen(page)
  await expect(thanks).toHaveAccessibleName(/5\s*ありがとう済み/)
  expect(asked).toEqual(['POST'])
})

test('「ありがとう」の後に通信が切れても、表示中のレビューと、書きかけの編集内容を消さない', async ({ page }) => {
  const own = { ...ownReview, is_own: true, thanked: false }
  const other = { ...otherReview, is_own: false, thanked: false }
  await openLecture(page, [own, other])
  await page.route(`**/api/v1/reviews/${other.id}/thanks`, route => route.fulfill({ json: { thanked: true, thanks_count: 2 } }))
  // 画面の取り直しに失敗すると、Next.js はページ全体を読み込み直す
  await page.route(url => url.pathname === path && url.searchParams.has('_rsc'), route => route.abort())
  await page.getByRole('button', { name: /ありがとう/ }).click()
  await page.getByRole('button', { name: '編集', exact: true }).click()
  const content = page.getByRole('dialog', { name: 'レビューを編集' }).getByLabel('レビュー内容')
  await content.fill(`${own.content}追記`)
  await page.waitForTimeout(1000) // 読み込み直す場合に、その結果が画面に出るのを待つ
  await expect(content).toHaveValue(`${own.content}追記`)
  await expect(page.getByText(other.content)).toBeVisible()
})

test('「ありがとう」とブックマークは、続けて押しても1回だけ送る', async ({ page }) => {
  await openLecture(page, [{ ...otherReview, is_own: false, thanked: false }])
  const sent: string[] = []
  let respond = () => {}
  for (const pattern of ['**/api/v1/reviews/*/thanks', `**${path}/bookmarks`]) {
    await page.route(pattern, async route => {
      if (route.request().method() === 'GET') return route.fallback()
      sent.push(route.request().url().split('/').pop()!)
      await new Promise<void>(resolve => { respond = resolve })
      await route.fulfill({ json: { thanked: true, thanks_count: 2, bookmarked: true } })
    })
  }
  for (const [name, done] of [[/ありがとう/, /ありがとう済み/], ['ブックマーク', 'ブックマーク済み']] as const) {
    await page.getByRole('button', { name }).click()
    // 待つ間もフォーカスを外さないよう、ボタンは disabled にしていない。処理の側で断る
    const waiting = page.getByRole('button', { name: '処理中' })
    for (let i = 0; i < 2; i++) await waiting.dispatchEvent('click')
    respond()
    await expect(page.getByRole('button', { name: done })).toBeVisible()
  }
  expect(sent).toEqual(['thanks', 'bookmarks'])
})

test('2つのレビューの「ありがとう」を続けて押し、先に押した方の応答が後から届いても、どちらの結果も表示する', async ({ page }) => {
  const [first, second] = [ownReview, otherReview].map(review => ({ ...review, is_own: false, thanked: false, thanks_count: 1 }))
  await openLecture(page, [first, second])
  let respondToFirst = () => {}
  await page.route('**/api/v1/reviews/*/thanks', async route => {
    if (route.request().url().includes(`/reviews/${first.id}/`)) await new Promise<void>(resolve => { respondToFirst = resolve })
    await route.fulfill({ json: { thanked: true, thanks_count: 2 } })
  })
  const thanks = page.locator('main button', { hasText: /ありがとう|処理中/ })
  await thanks.first().click()
  await thanks.last().click()
  await expect(thanks.last()).toContainText(/2\s*ありがとう済み/)
  respondToFirst()
  await expect(thanks.first()).toContainText(/2\s*ありがとう済み/)
  await expect(thanks.last()).toContainText(/2\s*ありがとう済み/)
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

test('「ありがとう」と編集の応答が、別の画面へ移った後に届いても、「戻る」で開いた画面に反映する', async ({ page }) => {
  const own = { ...ownReview, is_own: true, thanked: false }
  const other = { ...otherReview, is_own: false, thanked: false, thanks_count: 1 }
  const content = '応答を待たずに画面を移った後に、保存できたと分かった本文です。もう一度編集しても、この内容から始まります。'
  await openLecture(page, [own, other])
  const held: Array<() => void> = []
  const hold = () => new Promise<void>(resolve => { held.push(resolve) })
  await page.route(`**/api/v1/reviews/${other.id}/thanks`, async route => {
    await hold()
    await route.fulfill({ json: { thanked: true, thanks_count: 2 } })
  })
  await page.route(`**/api/v1/reviews/${own.id}`, async route => {
    await hold()
    await route.fulfill({ json: { success: true, review: { ...own, content } } })
  })
  await page.getByRole('button', { name: /ありがとう/ }).click()
  await page.getByRole('button', { name: '編集', exact: true }).click()
  await page.getByLabel('レビュー内容').fill(content)
  await page.getByRole('button', { name: '更新', exact: true }).click()
  await expect.poll(() => held.length).toBe(2)
  // 応答を待つ間は編集画面を閉じられないので、ブラウザの操作で離れたときと同じように、画面だけを移る
  await page.locator('header a[href="/"]').dispatchEvent('click')
  await expect(page).toHaveURL(url => url.pathname === '/')
  held.forEach(respond => respond())
  await expect(page.getByText('レビューが更新されました')).toBeVisible()

  await page.goBack()
  await expect(page.getByText(content)).toBeVisible()
  await expect(page.locator('main button', { hasText: 'ありがとう済み' })).toContainText('2')
  await page.locator('main button', { hasText: /^編集$/ }).click()
  await expect(page.getByLabel('レビュー内容')).toHaveValue(content)
})

test('先に送った編集の応答が後から届いても、後から保存した内容を表示し続ける', async ({ page }) => {
  const own = { ...ownReview, is_own: true, thanked: false }
  const [first, second] = ['先に', '後から'].map(order => `${order}保存した本文です。応答が届く順番が入れ替わっても、最後に保存した内容を表示します。`)
  await openLecture(page, [own])
  let respondToFirst = () => {}
  await page.route(`**/api/v1/reviews/${own.id}`, async route => {
    const { content } = route.request().postDataJSON().review
    if (content === first) await new Promise<void>(resolve => { respondToFirst = resolve })
    await route.fulfill({ json: { success: true, review: { ...own, content } } })
  })
  const save = async (content: string) => {
    await page.locator('main button', { hasText: /^編集$/ }).click()
    await page.getByLabel('レビュー内容').fill(content)
    await page.getByRole('button', { name: '更新', exact: true }).click()
  }
  const saved = page.getByText('レビューが更新されました')
  await save(first)
  await page.locator('header a[href="/"]').dispatchEvent('click')
  await expect(page).toHaveURL(url => url.pathname === '/')
  await page.goBack()
  await save(second)
  await saved.click() // 通知を閉じて、次の通知と区別する
  await expect(saved).toHaveCount(0)
  await expect(page.getByText(second)).toBeVisible()
  respondToFirst()
  await expect(saved).toBeVisible()
  await expect(page.getByText(second)).toBeVisible()
})

for (const [traverses, detail] of [[false, ''], [true, '（途中で「戻る」「進む」を押す）']] as const) {
  test(`「ありがとう」の応答を待つ間に、リンクから同じ授業を開き直しても、押した結果を表示する${detail}`, async ({ page }) => {
    const other = { ...otherReview, is_own: false, thanked: false, thanks_count: 1 }
    await openLecture(page, [other])
    let respond = () => {}
    await page.route(`**/api/v1/reviews/${other.id}/thanks`, async route => {
      await new Promise<void>(resolve => { respond = resolve })
      await route.fulfill({ json: { thanked: true, thanks_count: 2 } })
    })
    await page.getByRole('button', { name: /ありがとう/ }).click()
    // 開き直した画面は、「ありがとう」が保存される前の内容を、「ありがとう」の応答より後に受け取る
    await mockReviews(page, [other], { delayMs: 3000 })
    await reopen(page)
    await expect(page.getByText('レビューを読み込んでいます…')).toBeVisible()
    if (traverses) await page.goBack()
    const responded = page.waitForResponse(`**/api/v1/reviews/${other.id}/thanks`)
    respond()
    await responded
    if (traverses) {
      await page.waitForTimeout(300) // 応答の結果が記録されるのを待つ
      await page.goForward()
    }
    await expect(page.locator('main button', { hasText: 'ありがとう' })).toContainText(/2\s*ありがとう済み/)
  })
}

for (const [status, detail] of [[200, ''], [500, '（保存の後に500が返り、状態を取り直したとき）']] as const) {
  test(`先に取得し始めた「ありがとう」の状態が、押した後に届いても、押した結果を表示し続ける${detail}`, async ({ page }) => {
    // 公開の途中など、レビューの応答に thanked がないときは、状態を1件ずつ取得する
    const other = { ...otherReview, is_own: false, thanks_count: 1 }
    const saved = { thanked: true, thanks_count: 2 }
    const held: Array<() => void> = []
    let current = { thanked: false, thanks_count: 1 }
    let hasLeft = false
    let returned = 0
    await page.route(`**/api/v1/reviews/${other.id}/thanks`, async route => {
      if (route.request().method() === 'POST') {
        current = saved
        return route.fulfill({ status, json: status === 200 ? saved : {} })
      }
      const [json, isHeld] = [current, !hasLeft]
      if (isHeld) await new Promise<void>(resolve => { held.push(resolve) })
      await route.fulfill({ json })
      if (isHeld) returned += 1
    })
    await openLecture(page, [other])
    await expect.poll(() => held.length).toBeGreaterThan(0)
    await page.locator('header a[href="/"]').click()
    await expect(page).toHaveURL(url => url.pathname === '/')
    hasLeft = true
    await page.goBack()
    const thanks = page.getByRole('button', { name: /ありがとう/ })
    await thanks.click()
    await expect(thanks).toHaveAccessibleName(/2\s*ありがとう済み/)
    held.forEach(respond => respond())
    await expect.poll(() => returned).toBe(held.length)
    await page.waitForTimeout(300) // 古い状態で上書きする場合に、その結果が画面に出るのを待つ
    await expect(thanks).toHaveAccessibleName(/2\s*ありがとう済み/)

    // リンクから開き直したときは、取得し直した最新の状態を表示する
    current = { thanked: true, thanks_count: 7 }
    await reopen(page)
    await expect(thanks).toHaveAccessibleName(/7\s*ありがとう済み/)
  })
}

test('「ありがとう」の応答より先に、押す前の状態が届いても、応答が届いたら押した結果を表示する', async ({ page }) => {
  const other = { ...otherReview, is_own: false, thanks_count: 1 }
  await openLecture(page, [other])
  let respond = () => {}
  await page.route(`**/api/v1/reviews/${other.id}/thanks`, async route => {
    const isPost = route.request().method() === 'POST'
    if (isPost) await new Promise<void>(resolve => { respond = resolve })
    await route.fulfill({ json: isPost ? { thanked: true, thanks_count: 4 } : { thanked: false, thanks_count: 3 } })
  })
  const thanks = page.getByRole('button', { name: /ありがとう/ })
  await thanks.click()
  await reopen(page) // 開き直した画面が、状態を取得する
  await expect(thanks).toHaveAccessibleName(/3\s*ありがとう$/)
  respond()
  await expect(thanks).toHaveAccessibleName(/4\s*ありがとう済み/)
})

test('取り消しに失敗して取り直した状態を、先に押した「ありがとう」の遅れた応答で上書きしない', async ({ page }) => {
  const other = { ...otherReview, is_own: false, thanked: false, thanks_count: 1 }
  await openLecture(page, [other])
  let respond = () => {}
  await page.route(`**/api/v1/reviews/${other.id}/thanks`, async route => {
    const method = route.request().method()
    if (method === 'POST') await new Promise<void>(resolve => { respond = resolve })
    // 取り消しは、保存した後に500を返す
    if (method === 'DELETE') return route.fulfill({ status: 500, json: {} })
    await route.fulfill({ json: method === 'POST' ? { thanked: true, thanks_count: 2 } : { thanked: false, thanks_count: 1 } })
  })
  const thanks = page.getByRole('button', { name: /ありがとう/ })
  await thanks.click()
  await mockReviews(page, [{ ...other, thanked: true, thanks_count: 2 }])
  await reopen(page)
  await expect(thanks).toHaveAccessibleName(/2\s*ありがとう済み/)
  await thanks.click()
  await expect(thanks).toHaveAccessibleName(/1\s*ありがとう$/)
  const responded = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/thanks'))
  respond()
  await responded
  await page.waitForTimeout(300) // 古い応答で上書きする場合に、その結果が画面に出るのを待つ
  await expect(thanks).toHaveAccessibleName(/1\s*ありがとう$/)
})

for (const [leavesWhileLoading, detail] of [[false, ''], [true, '（読み込みが終わる前に離れたとき）']] as const) {
  test(`マイページで編集・削除したレビューは、「戻る」で開いた授業のページにも反映する${detail}`, async ({ page }) => {
    const [edited, deleted] = [ownReview, otherReview].map(review => ({ ...review, is_own: true, thanked: false }))
    const content = 'マイページで編集した後の本文です。授業のページへ戻ったときにも、この内容を表示します。'
    await openLecture(page, [edited, deleted])
    await mockOwnReviews(page, [edited, deleted])
    await page.route(/\/api\/v1\/reviews\/\d+$/, route => route.fulfill({
      json: route.request().method() === 'DELETE' ? { success: true } : { success: true, review: { ...edited, content } },
    }))
    page.on('dialog', dialog => dialog.accept())
    if (leavesWhileLoading) {
      // 操作する前の内容が、マイページへ移った後に届く
      await mockReviews(page, [edited, deleted], { delayMs: 3000 })
      await reopen(page)
      await expect(page.getByText('レビューを読み込んでいます…')).toBeVisible()
    }
    await page.locator('header a[href="/mypage"]').click()
    await editOnMypage(page, content)
    await expect(page.getByLabel('レビュー内容')).toHaveCount(0)
    await page.locator('main button', { hasText: '編集' }).last().click()
    await page.getByRole('button', { name: '削除', exact: true }).click()
    await expect(page.getByText('レビューが削除されました')).toBeVisible()
    await mockReviews(page, [{ ...edited, content }])

    if (leavesWhileLoading) {
      await page.locator('header a[href="/"]').click()
      await expect(page).toHaveURL(url => url.pathname === '/')
      await page.goBack()
      await expect(page.locator('h1', { hasText: 'マイページ' })).toBeVisible()
    }
    await page.goBack()
    await expect(page.locator('h1', { hasText: fixtures.lectureResponse.title })).toBeVisible()
    await expect(page.getByText(content)).toBeVisible()
    await expect(page.getByText(deleted.content)).toHaveCount(0)
    await expect(page.getByText('(1件のレビュー)')).toBeVisible()
  })
}

test('「戻る」でサーバーから取り直した最新の内容に、この画面で前に行った編集を重ねない', async ({ page }) => {
  const own = { ...ownReview, is_own: true, thanked: false }
  const [here, elsewhere] = ['この画面で', 'その後に別の端末で'].map(where => `${where}編集した本文です。サーバーから取り直したときは、最新の内容を表示します。`)
  await openLecture(page, [own])
  await mockOwnReviews(page, [own])
  await page.route(`**/api/v1/reviews/${own.id}`, route =>
    route.fulfill({ json: { success: true, review: { ...own, content: here } } }))
  await page.locator('header a[href="/mypage"]').click()
  await expect(page.locator('h1', { hasText: 'マイページ' })).toBeVisible()
  await page.reload() // 前に受け取った内容がブラウザからなくなり、「戻る」でも取り直す
  await editOnMypage(page, here)
  await expect(page.getByText('レビューが更新されました')).toBeVisible()
  await mockReviews(page, [{ ...own, content: elsewhere }])
  await page.goBack()
  await expect(page.getByText(elsewhere)).toBeVisible()
})

test('ぼかして見せる架空の文章を、本物のレビューとして読み上げない', async ({ page }) => {
  await mockSession(page, { authenticated: false })
  await mockLectureDetail(page, fixtures.lectureResponse)
  await mockReviews(page, [ownReview, { ...otherReview, content: fixtures.secondReviewPreview }], { accessGranted: false })
  await page.goto(path)
  await expect(page.getByRole('button', { name: /レビューして閲覧する/ })).toBeVisible()
  await expect(page.getByText('この授業は非常に興味深く')).toHaveCount(1)
  expect(await page.locator('main').ariaSnapshot()).not.toContain('この授業は非常に興味深く')
})
