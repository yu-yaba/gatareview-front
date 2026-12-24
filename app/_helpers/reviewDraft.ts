import type { LectureSchema } from '../_types/LectureSchema'
import type { ReviewData } from '../_types/ReviewData'

// ログインの有効期限が切れると、前の利用者の情報を残さないように画面を作り直す（ClientProviders）。
// そのとき書きかけのレビュー投稿だけを、作り直した投稿フォームへメモリ上で一度だけ引き継ぐ。
// 端末には保存しない。ログアウトやアカウントの切り替えでは引き継がない。
export interface ReviewDraft {
  lecture: LectureSchema
  review: ReviewData
  // 最後に入力した時刻（ミリ秒）。一度も入力していなければ null
  editedAt: number | null
  // 送信の応答を待っていたか。投稿が済んでいる可能性がある
  submitting: boolean
}

// 共用PCで席を離れたまま期限が切れたときに、次の人へ見せないための上限
const KEEP_WITHIN_MS = 30 * 60_000

let readOpenForm: (() => ReviewDraft | null) | null = null
let kept: ReviewDraft | null = null

// 開いている投稿フォームの、いまの入力内容の読み方を登録する。
export function registerReviewForm(read: () => ReviewDraft | null) {
  readOpenForm = read
  return () => { if (readOpenForm === read) readOpenForm = null }
}

export function keepReviewDraft() {
  const draft = readOpenForm?.() ?? null
  kept = draft?.editedAt && Date.now() - draft.editedAt <= KEEP_WITHIN_MS ? draft : null
}

export function keptReviewDraft(lectureId: string): ReviewDraft | null {
  return kept && String(kept.lecture.id) === lectureId ? kept : null
}

export function clearReviewDraft() {
  kept = null
}
