'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ContextType } from 'react'
import type { Session } from 'next-auth'
import { SessionContext, useSession } from 'next-auth/react'
import { writeStorage } from '../_helpers/browserStorage'
import { keepReviewDraft } from '../_helpers/reviewDraft'
import { handleBackendUnauthorized } from '../_helpers/sessionExpiry'
import { SESSION_MISMATCH_EVENT, sessionRefetchInterval, sessionRetryDelay } from '../_helpers/sessionRefetch'
import { onSignedOut } from '../_helpers/signedOut'

type SessionValue = NonNullable<ContextType<typeof SessionContext>>

// サーバーが返す残り秒数は秒未満を切り上げているため、終了直前のログアウトも期限切れとみなす。
const EXPIRY_MARGIN_MS = 5_000
const CHECK_TIMEOUT_MS = 10_000

// next-auth がページを開くたびに送っていた通知と同じもの。ほかのタブは、受け取るとログイン状態を取り直す。
// これがないと、あるタブでログインしても、開いたままのほかのタブは未ログインのまま変わらない。
function notifyOtherTabs() {
  writeStorage('localStorage', 'nextauth.message', JSON.stringify({
    event: 'session', data: { trigger: 'getSession' }, timestamp: Date.now(),
  }))
}

// ログアウト済みは null、通信失敗・サーバーエラーで確認できなかったときは undefined を返す。
async function readSession(): Promise<Session | null | undefined> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS)
  try {
    const response = await fetch('/api/auth/session', {
      credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
    if (!response.ok) return undefined
    const session = await response.json()
    if (session === null) return null
    if (typeof session !== 'object' || Array.isArray(session)) return undefined
    return Object.keys(session).length > 0 ? session : null
  } catch {
    return undefined
  } finally {
    window.clearTimeout(timeout)
  }
}

// 別の端末でログアウトすると、このブラウザのセッションは有効なまま、APIトークンだけが使えなくなる。
async function endIfRevoked(backendToken: string | null) {
  if (!backendToken) return
  try {
    const response = await fetch(`${process.env.NEXT_PUBLIC_ENV}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${backendToken}` },
    })
    if (response.status === 401) void handleBackendUnauthorized(backendToken)
  } catch {
    // 確認できないときはログイン状態を保つ。次にタブへ戻ったときや、APIを使う操作で確認する
  }
}

const isSameLogin = (a: Session, b: Session) =>
  a.backendToken === b.backendToken && JSON.stringify(a.user) === JSON.stringify(b.user)

// next-auth はセッションの取得に失敗したときも「未ログイン」とし、その後は取得し直さない。
// そこで最初の取得からここで行い、ログアウトを確認できるまでログイン状態を保つ。確認できなければ後で確認し直す。
// 同じログインの間は同じ session を返すので、タブに戻るたびに各画面がデータを取り直すこともない。
export function useConfirmedSession() {
  const live = useSession()
  // undefined は初回の取得中
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [lifetime, setLifetime] = useState<{ expiresIn: number | null }>({ expiresIn: null })
  const [retry, setRetry] = useState<{ delay: number } | null>(null)
  const [expiredCount, setExpiredCount] = useState(0)
  // 確認できないまま、仮に未ログインとして表示しているか
  const [isProvisional, setIsProvisional] = useState(false)
  const current = useRef<Session | null | undefined>(undefined)
  const endsAt = useRef(Infinity)
  const latestCheck = useRef(0)
  const failures = useRef(0)
  // ログイン中か未ログインかを、サーバーの応答で一度でも確認できたか
  const confirmed = useRef(false)

  const accept = useCallback((next: Session | null, { signedOut = false, provisional = false } = {}) => {
    setRetry(null)
    setIsProvisional(provisional)
    failures.current = 0
    const previous = current.current
    if (!next && !signedOut && previous && Date.now() + EXPIRY_MARGIN_MS >= endsAt.current) {
      keepReviewDraft()
      setExpiredCount(count => count + 1)
    }
    const expiresIn = next?.expiresIn ?? null
    endsAt.current = expiresIn === null ? Infinity : Date.now() + expiresIn * 1000
    setLifetime({ expiresIn })
    if (next && previous && isSameLogin(previous, next)) return
    latestCheck.current += 1 // 切り替わる前に始めた確認の応答は使わない
    current.current = next
    setSession(next)
  }, [])

  const check = useCallback(async ({ returned = false } = {}) => {
    const before = current.current
    if (!before && confirmed.current) return
    const id = ++latestCheck.current
    const startedAt = Date.now()
    const next = await readSession()
    if (id !== latestCheck.current) return
    if (next !== undefined) {
      if (!confirmed.current) notifyOtherTabs()
      confirmed.current = true
      accept(next)
      if (before && returned && next?.backendToken === before.backendToken) void endIfRevoked(before.backendToken)
      return
    }
    // 確認できなくても、終了時刻を過ぎたログインは続けない（共用PC対策）
    if (Date.now() >= endsAt.current) {
      accept(null)
      return
    }
    const failed = failures.current
    const first = before === undefined && failed === 0
    // 最初の確認に失敗したら、1秒後にもう一度確認する。それも失敗するか、応答がないまま時間切れになったら、
    // 未ログインとして画面を使えるようにする。その後も、確認できるまでは確認を続ける
    if (before === undefined && (!first || Date.now() - startedAt >= CHECK_TIMEOUT_MS)) accept(null, { provisional: true })
    failures.current = failed + 1
    setRetry({ delay: first ? 1_000 : sessionRetryDelay(failed) })
  }, [accept])

  useEffect(() => () => { latestCheck.current += 1 }, [])

  useEffect(() => {
    if (!retry) return
    const timer = window.setTimeout(() => void check(), retry.delay)
    return () => window.clearTimeout(timer)
  }, [retry, check])

  const liveSession = useRef(live.data)
  useEffect(() => {
    liveSession.current = live.data
    if (live.data) {
      confirmed.current = true
      accept(live.data)
    } else void check()
  }, [live.data, accept, check])

  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') void check({ returned: true }) }
    // next-auth 側が取得の失敗で null のままだと、別のタブでのログアウトが live に現れない
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'nextauth.message' && !liveSession.current) void check()
    }
    // 仮に未ログインとして表示している間は、通信が戻ったときと、投稿などを断ったときにも確認する。
    // 次の確認を待つと、その間は何度押しても断り続ける
    const onChance = () => { if (!confirmed.current) void check() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('storage', onStorage)
    window.addEventListener('online', onChance)
    window.addEventListener(SESSION_MISMATCH_EVENT, onChance)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener('online', onChance)
      window.removeEventListener(SESSION_MISMATCH_EVENT, onChance)
    }
  }, [check])

  useEffect(() => onSignedOut(() => { if (current.current) accept(null, { signedOut: true }) }), [accept])

  // 終了直後に確認してログアウト表示にする。確認のたびに残り秒数が変わり、その時点から数え直す。
  useEffect(() => {
    const seconds = sessionRefetchInterval(lifetime.expiresIn)
    if (!seconds) return
    // 繰り返すと、応答が返らない間に次の確認が前の確認を打ち切り続ける。失敗後の確認し直しは retry が行う
    const timer = window.setTimeout(() => void check(), seconds * 1000)
    return () => window.clearTimeout(timer)
  }, [lifetime, check])

  const { update } = live
  const value = useMemo(() => ({
    data: session ?? null,
    status: session === undefined ? 'loading' : session ? 'authenticated' : 'unauthenticated',
    update,
  }) as SessionValue, [session, update])

  return { value, expiredCount, isProvisional }
}
