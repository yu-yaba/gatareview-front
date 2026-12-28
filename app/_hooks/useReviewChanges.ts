import { useMemo, useSyncExternalStore } from 'react'
import { LAST_REVIEW_CHANGE_COOKIE } from '../_helpers/lastReviewChange'
import type { ReviewSchema } from '../_types/ReviewSchema'

// このタブで行った「ありがとう」・編集・削除の結果。授業のページは、サーバーから受け取ったレビューに、その後の結果を重ねて
// 表示する。「戻る」で開くと Next.js は前に受け取ったレビューをそのまま渡すため、重ねないと操作前の表示に戻り、
// そこから編集すると、先に保存した編集が消える。画面を移った後に応答が届いても、ここに記録すれば反映できる。
// サーバーから取り直す方法は、通信が切れたときにページごと「オフラインです」に変わるため使わない
interface ReviewChange {
  // 記録した順の番号。受け取ったレビューに含まれているかを、サーバーが返した番号と比べて決める
  number: number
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
let startedCount = 0

// 再読み込みの前の操作や、他のタブの操作も数えた、続きの番号
function nextNumber() {
  const last = document.cookie.match(new RegExp(`(?:^|; )${LAST_REVIEW_CHANGE_COOKIE}=(\\d+)`))?.[1] ?? 0
  const number = Number(last) + 1
  document.cookie = `${LAST_REVIEW_CHANGE_COOKIE}=${number}; path=/; samesite=lax`
  return number
}

// 操作を始めるときに呼び、成功したら、返した関数に結果を渡す。状態を読むだけのときは、order に 0 を渡す
export function startReviewChange(reviewId: number, backendToken: string | null | undefined, order = ++startedCount) {
  const countAtStart = changes.length
  return (fields: ReviewChange['fields']) => {
    // 応答を待つ間に、後から始めた操作の結果が記録されていたら、遅れて届いた古い結果で上書きしない。
    // 読んだ状態は、操作の前のものかもしれないので、どの操作よりも古いものとして扱う
    if (changes.slice(countAtStart).some(change =>
      change.reviewId === reviewId && change.backendToken === backendToken && change.order > order)) return
    changes.push({ number: nextNumber(), reviewId, backendToken, order, fields })
    listeners.forEach(listener => listener())
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// lastIncluded は、received に含まれている最後の操作の番号
export function useReviewChanges(received: ReviewSchema[], lastIncluded: number, backendToken: string | null): ReviewSchema[] {
  const count = useSyncExternalStore(subscribe, () => changes.length, () => 0)
  return useMemo(() => changes.slice(0, count)
    .filter(change => change.number > lastIncluded && change.backendToken === backendToken)
    .reduce((reviews, { reviewId, fields }) => fields
      ? reviews.map(review => review.id === reviewId ? { ...review, ...fields } : review)
      : reviews.filter(review => review.id !== reviewId), received), [received, lastIncluded, backendToken, count])
}
