import { useMemo, useSyncExternalStore } from 'react'
import type { ReviewSchema } from '../_types/ReviewSchema'

// このタブで行った「ありがとう」・編集・削除の結果。授業のページは、サーバーから受け取ったレビューに、その後の結果を重ねて
// 表示する。「戻る」で開くと Next.js は前に受け取ったレビューをそのまま渡すため、重ねないと操作前の表示に戻り、
// そこから編集すると、先に保存した編集が消える。画面を移った後に応答が届いても、ここに記録すれば反映できる。
// サーバーから取り直す方法は、通信が切れたときにページごと「オフラインです」に変わるため使わない
interface ReviewChange {
  reviewId: number
  // 操作した利用者。別の利用者の表示には重ねない
  backendToken: string | null | undefined
  // 何番目に始めた操作か。状態を読んだだけのときは 0
  order: number
  // 変わった項目。null は削除
  fields: Partial<ReviewSchema> | null
}

const changes: ReviewChange[] = []
const listeners = new Set<() => void>()
let operationCount = 0
// 最後にサーバーから取得し始めた時点で、記録済みだった結果の数
let countAtRequest = 0
// 受け取ったレビューごとの、その数。そこまでの結果は、受け取った内容に含まれているので重ねない
const includedCount = new WeakMap<ReviewSchema[], number>()

// サーバーから取得し始めるときに呼ぶ。画面の移動は instrumentation-client.ts から、取り直しは授業のページから
export function markRequestStart() {
  countAtRequest = changes.length
}

function start(reviewId: number, backendToken: string | null | undefined, order: number) {
  const countAtStart = changes.length
  return (fields: ReviewChange['fields']) => {
    // 応答を待つ間に、後から始めた操作の結果が記録されていたら、遅れて届いた古い結果で上書きしない
    if (changes.slice(countAtStart).some(change =>
      change.reviewId === reviewId && change.backendToken === backendToken && change.order > order)) return
    changes.push({ reviewId, backendToken, order, fields })
    listeners.forEach(listener => listener())
  }
}

// 操作を始めるときに呼び、成功したら、返した関数に結果を渡す
export function startReviewChange(reviewId: number, backendToken: string | null | undefined) {
  return start(reviewId, backendToken, ++operationCount)
}

// 状態を読み始めるときに呼び、読めたら、返した関数に渡す。待つ間に操作が成功したら、読んだ状態は使わない
export function startReviewRead(reviewId: number, backendToken: string | null | undefined) {
  return start(reviewId, backendToken, 0)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useReviewChanges(received: ReviewSchema[], backendToken: string | null): ReviewSchema[] {
  const count = useSyncExternalStore(subscribe, () => changes.length, () => 0)
  return useMemo(() => {
    if (!includedCount.has(received)) includedCount.set(received, countAtRequest)
    return changes.slice(includedCount.get(received), count)
      .filter(change => change.backendToken === backendToken)
      .reduce((reviews, { reviewId, fields }) => fields
        ? reviews.map(review => review.id === reviewId ? { ...review, ...fields } : review)
        : reviews.filter(review => review.id !== reviewId), received)
  }, [received, backendToken, count])
}
