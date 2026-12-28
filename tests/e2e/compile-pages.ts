import type { FullConfig } from '@playwright/test'

// next dev はページを初めて開いたときにコンパイルする。CI ではコンパイルと表示を合わせて
// 5秒を超えることがあり、画面遷移を待つテストが時間切れになるため、テストを始める前に一度ずつ開いておく。
// コンパイルしたページは E2E_KEEP_COMPILED_PAGES（next.config.js）で最後まで残す。
const lectureId = process.env.PLAYWRIGHT_LECTURE_ID || '3886'
const paths = [
  '/',
  '/lectures',
  `/lectures/${lectureId}`,
  `/lectures/${lectureId}/review`,
  '/reviews/new',
  '/mypage',
  '/mypage/reviews',
  '/mypage/bookmarks',
  '/auth/signin',
  '/auth/signout',
  '/admin/review-access',
  '/terms',
  '/privacy',
  '/faq',
  '/api/auth/session',
  '/api/public/lectures?page=1',
]

export default async function compilePages(config: FullConfig) {
  const { baseURL } = config.projects[0].use
  for (const path of paths) {
    try {
      const response = await fetch(new URL(path, baseURL), { redirect: 'manual', signal: AbortSignal.timeout(60_000) })
      await response.arrayBuffer()
      if (response.status >= 400) throw new Error(`HTTP ${response.status}`)
    } catch (error) {
      throw new Error(`テスト前に ${path} をコンパイルできませんでした`, { cause: error })
    }
  }
}
