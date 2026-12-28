import { useCallback, useEffect, useRef } from 'react'
import { useSession } from 'next-auth/react'
import type { SessionBoundRequestConfig } from '../_helpers/api'
import { useCancelOnNavigation } from './useCancelOnNavigation'

export interface MutationRequest extends SessionBoundRequestConfig {
  signal: AbortSignal
  finish: () => void
}

// アカウント切替で再マウントされる画面の、待機中の更新処理を取り消す。
export function useMutationRequest() {
  const { data: session, status } = useSession()
  const backendToken = session?.backendToken?.trim() || null
  const active = useRef(new Set<AbortController>())
  const mounted = useRef(true)
  const cancelMutations = useCallback(() => {
    active.current.forEach(controller => controller.abort())
  }, [])
  useCancelOnNavigation(cancelMutations, cancelMutations)

  useEffect(() => {
    mounted.current = true
    const requests = active.current
    return () => {
      mounted.current = false
      requests.forEach(controller => controller.abort())
      requests.clear()
    }
  }, [])

  // 利用者が変わったら取り消す。ログイン状態を確認できないまま未ログインとして始めた処理は、ログイン中と
  // 分かっても取り消さず、送信の直前の確認に任せる。ここで取り消すと、理由が出ずに「投稿中...」で止まる
  useEffect(() => {
    if (!backendToken) return
    const requests = active.current
    return () => {
      requests.forEach(controller => controller.abort())
      requests.clear()
    }
  }, [backendToken])

  const beginMutation = useCallback((): MutationRequest | null => {
    if (status === 'loading' || !mounted.current || active.current.size > 0) return null
    const controller = new AbortController()
    active.current.add(controller)
    return {
      expectedBackendToken: backendToken,
      signal: controller.signal,
      finish: () => active.current.delete(controller),
    }
  }, [backendToken, status])

  return { beginMutation, cancelMutations, isSessionLoading: status === 'loading' }
}
