import { useCallback, useEffect, useRef } from 'react'

// 押したボタンが読み込み中に画面から消えると、フォーカスがページの先頭に戻り、キーボードと読み上げの利用者は
// 位置を見失う。読み込みが終わったら、結果の先頭へフォーカスを移す。
// 取得済みの結果に通信なしで切り替わる画面では、表示中の結果も results に渡す。
export function useFocusAfterLoad<T extends HTMLElement>(isLoading: boolean, results?: unknown) {
  const target = useRef<T>(null)
  const requested = useRef<'focus' | 'scroll' | null>(null)

  useEffect(() => {
    if (isLoading || !requested.current) return
    if (requested.current === 'scroll') target.current?.scrollIntoView({ block: 'start' })
    requested.current = null
    target.current?.focus({ preventScroll: true })
  }, [isLoading, results])

  // null は取り消し。読み込み中に入力を始めた人の、カーソルを奪わないため
  const requestFocus = useCallback((mode: 'focus' | 'scroll' | null) => { requested.current = mode }, [])
  return { target, requestFocus }
}
