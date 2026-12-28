import * as Sentry from '@sentry/nextjs'
import { sentryOptions } from './app/_helpers/monitoring'
import { markRequestStart } from './app/_hooks/useReviewChanges'

Sentry.init(sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN, process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.NODE_ENV))

// Next.js が、画面の移動を始めるたびに呼ぶ
export function onRouterTransitionStart(href: string, navigationType: string) {
  markRequestStart()
  Sentry.captureRouterTransitionStart(href, navigationType)
}
