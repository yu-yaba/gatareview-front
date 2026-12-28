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
  // 変わった項目。null は削除
  fields: Partial<ReviewSchema> | null
}

const changes: ReviewChange[] = []
const listeners = new Set<() => void>()
// レビューを受け取った時点で記録済みだった結果の数。そこまでの結果は、受け取った内容に含まれている
const countOnArrival = new WeakMap<ReviewSchema[], number>()

export function recordReviewChange(change: ReviewChange) {
  changes.push(change)
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useReviewChanges(received: ReviewSchema[], backendToken: string | null): ReviewSchema[] {
  const count = useSyncExternalStore(subscribe, () => changes.length, () => 0)
  return useMemo(() => {
    if (!countOnArrival.has(received)) countOnArrival.set(received, count)
    return changes.slice(countOnArrival.get(received), count)
      .filter(change => change.backendToken === backendToken)
      .reduce((reviews, { reviewId, fields }) => fields
        ? reviews.map(review => review.id === reviewId ? { ...review, ...fields } : review)
        : reviews.filter(review => review.id !== reviewId), received)
  }, [received, backendToken, count])
}
