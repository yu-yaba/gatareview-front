import { expect, test } from '@playwright/test';
import { buildLectureReviewsResponse, fixtures, mockLectureDetail, mockSession } from './review-access.helpers';

const mockApiURL = `http://127.0.0.1:${process.env.PLAYWRIGHT_MOCK_API_PORT || '3101'}`;

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`授業を開くのに時間がかかるときは、0.2秒待ってから、押したカードに線を出す（動きの設定: ${reducedMotion}）`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await mockSession(page, { authenticated: false });
    await page.request.post(`${mockApiURL}/_test/response`, {
      data: { path: `/api/v1/lectures/${fixtures.lectureId}`, body: fixtures.lectureResponse, delayMs: 3000 },
    });
    await page.goto('/lectures');
    const card = page.locator(`main a[href="/lectures/${fixtures.lectureId}"]`).first();
    const line = card.locator('[data-pending]');
    await expect(line).toHaveCSS('opacity', '0');
    await card.click();
    await expect(line).toHaveAttribute('data-pending', 'true');
    await expect(line).toHaveCSS('transition-delay', '0.2s');
    await expect(line).not.toHaveCSS('opacity', '0');
  });
}

test('レビューの応答を待つ間も授業情報を表示する', async ({ page }) => {
  await mockSession(page, { authenticated: false });
  await mockLectureDetail(page, fixtures.lectureResponse, fixtures.lectureId);
  await page.request.post(`${mockApiURL}/_test/response`, {
    data: {
      path: `/api/v1/lectures/${fixtures.lectureId}/reviews`,
      delayMs: 3000,
      body: buildLectureReviewsResponse({
        restrictionEnabled: false,
        accessGranted: true,
        reviews: [fixtures.firstReview, fixtures.secondReview],
      }),
    },
  });

  await page.goto(`/lectures/${fixtures.lectureId}`, { waitUntil: 'commit' });
  await expect(page.getByRole('heading', { name: fixtures.lectureResponse.title })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'レビューを読み込んでいます' })).toBeVisible();
  await expect(page.getByText(fixtures.firstReview.content, { exact: true })).not.toBeVisible();
  await expect(page.getByText(fixtures.firstReview.content, { exact: true })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'レビューを読み込んでいます' })).not.toBeVisible();
});
