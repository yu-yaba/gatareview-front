'use client'

import { useMemo, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import Modal from 'react-modal'
import StarRating from '@/app/_components/StarRating'
import { FaTimes, FaSave, FaTrash } from 'react-icons/fa'
import { success } from '@/app/_helpers/notifications'
import { getModalAppElement } from '@/app/_helpers/modalAppElement'
import { getReviewYearOptions } from '@/app/_helpers/reviewYears'
import { handleBackendUnauthorized } from '@/app/_helpers/sessionExpiry'
import { apiErrorMessage } from '@/app/_helpers/helpers'
import { countCharacters, reviewContentError, REVIEW_CONTENT_MAX_LENGTH } from '@/app/_helpers/reviewContent'
import { toPublicReview } from '@/app/_helpers/publicReview'
import { recordReviewChange } from '@/app/_hooks/useReviewChanges'

interface ReviewEditModalProps {
  isOpen: boolean
  onClose: () => void
  review: {
    id: number
    rating: number
    content: string
    textbook: string
    attendance: string
    grading_type: string
    content_difficulty: string
    content_quality: string
    period_year: string
    period_term: string
  }
  // 授業のページの表示は useReviewChanges で変わるので、渡すのはマイページだけ
  onSave?: (updatedReview: any) => void
  onDelete?: (reviewId: number) => void
}

const SELECT_FIELDS = [
  { name: 'textbook', label: '教科書', options: ['必要', '不要', 'どちらでも', 'その他・不明'] },
  { name: 'attendance', label: '出席確認', options: ['毎回確認', 'たまに確認', 'なし', 'その他・不明'] },
  { name: 'grading_type', label: '採点方法', options: ['テストのみ', 'レポートのみ', 'テスト,レポート', 'その他・不明'] },
  { name: 'content_difficulty', label: '単位取得難易度', options: ['とても楽', '楽', '普通', '難', 'とても難しい'] },
  { name: 'content_quality', label: '内容充実度', options: ['とても良い', '良い', '普通', '悪い', 'とても悪い'] },
  { name: 'period_year', label: '授業を受けた年', options: [] },
  {
    name: 'period_term',
    label: '開講',
    options: ['1ターム', '2ターム', '1, 2ターム', '3ターム', '4ターム', '3, 4ターム', '通年', '集中', 'その他・不明'],
  },
] as const

// 応答がないと、画面を閉じられないまま待ち続けるため、待つ時間を区切る
const RESPONSE_TIMEOUT_MS = 10_000

export default function ReviewEditModal({ isOpen, onClose, review, onSave, onDelete }: ReviewEditModalProps) {
  const { data: session } = useSession()
  const reviewYearOptions = useMemo(() => [...getReviewYearOptions(), 'その他・不明'], [])
  const contentRef = useRef<HTMLTextAreaElement>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [contentError, setContentError] = useState('')
  const [requestError, setRequestError] = useState('')
  // 送ったが応答が届かず、保存されたか分からない項目。画面で元の値に戻しても、もう一度送る
  const [unconfirmedFields, setUnconfirmedFields] = useState<string[]>([])
  const [formData, setFormData] = useState({
    rating: review.rating,
    content: review.content,
    textbook: review.textbook,
    attendance: review.attendance,
    grading_type: review.grading_type,
    content_difficulty: review.content_difficulty,
    content_quality: review.content_quality,
    period_year: review.period_year,
    period_term: review.period_term
  })

  // 変えた項目だけを送る。別のタブや端末で保存した内容を、この画面の古い値で上書きしないため
  const changes = Object.fromEntries(Object.entries(formData)
    .filter(([field, value]) => unconfirmedFields.includes(field) || (value ?? '') !== (review[field as keyof typeof formData] ?? '')))
  const hasChanges = Object.keys(changes).length > 0
  // 応答を待つ間に閉じて別のレビューを開くと、応答が届いたときにそちらが閉じてしまう
  const isWaiting = isLoading || isDeleting

  const requestClose = () => {
    if (isWaiting) return
    // 背景のクリックや Esc でも閉じるため、書きかけの内容が確認なしに消えないようにする
    const state = unconfirmedFields.length > 0 ? '更新できたか確認できていません。' : '変更は保存されていません。'
    if (hasChanges && !window.confirm(`${state}編集をやめますか？`)) return
    onClose()
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setRequestError('')

    if (!session) {
      setRequestError('ログインが必要です')
      return
    }
    // 変更していない既存コメントは旧ルールの投稿でもそのまま保存できる（バックエンドも変更時だけ長さを検証）
    const invalid = formData.content !== review.content ? reviewContentError(formData.content) : ''
    setContentError(invalid)
    if (invalid) {
      contentRef.current?.focus()
      return
    }

    if (!hasChanges) {
      onClose()
      return
    }

    setIsLoading(true)
    
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_ENV}/api/v1/reviews/${review.id}`, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${session.backendToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ review: changes }),
        signal: AbortSignal.timeout(RESPONSE_TIMEOUT_MS),
      })
      if (res.status === 401) {
        void handleBackendUnauthorized(session.backendToken)
        return
      }

      const responseData = await res.json();
      
      if (res.ok) {
        recordReviewChange({
          reviewId: review.id,
          backendToken: session.backendToken,
          fields: toPublicReview(responseData.review, true),
        })
        onSave?.(responseData.review)
        onClose()
        success('レビューが更新されました')
      } else {
        setRequestError(apiErrorMessage(responseData, 'レビューの更新に失敗しました'))
      }
    } catch (err) {
      console.error('レビューの更新に失敗:', err)
      setUnconfirmedFields(Object.keys(changes))
      setRequestError('更新できたか確認できませんでした。通信状態を確認して、もう一度「更新」を押してください。入力した内容は残っています。')
    } finally {
      setIsLoading(false)
    }
  }

  const handleInputChange = (field: keyof typeof formData, value: string | number) => {
    if (field === 'content') setContentError('')
    setFormData(prev => ({
      ...prev,
      [field]: value
    }))
  }

  const handleDelete = async () => {
    if (!confirm('このレビューを削除しますか？この操作は取り消せません。')) {
      return
    }
    setRequestError('')

    if (!session) {
      setRequestError('ログインが必要です')
      return
    }

    setIsDeleting(true)
    
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_ENV}/api/v1/reviews/${review.id}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${session.backendToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(RESPONSE_TIMEOUT_MS),
      })
      
      // 404 は、応答が届かなかった前回の操作や、別の端末で、もう削除されている
      if (res.ok || res.status === 404) {
        recordReviewChange({ reviewId: review.id, backendToken: session.backendToken, fields: null })
        if (onDelete) {
          onDelete(review.id)
        }
        onClose()
        success('レビューが削除されました')
      } else if (res.status === 401) {
        void handleBackendUnauthorized(session.backendToken)
      } else {
        const errorData = await res.json()
        setRequestError(apiErrorMessage(errorData, 'レビューの削除に失敗しました'))
      }
    } catch (err) {
      console.error('レビューの削除に失敗:', err)
      setRequestError('削除できたか確認できませんでした。通信状態を確認して、もう一度「削除」を押してください。')
    } finally {
      setIsDeleting(false)
    }
  }

  const contentLength = countCharacters(formData.content)

  return (
    <Modal
      isOpen={isOpen}
      onRequestClose={requestClose}
      appElement={getModalAppElement()}
      contentLabel="レビューを編集"
      className="w-full max-w-6xl mx-auto mt-2 sm:mt-8 lg:mt-0 bg-white/95 backdrop-blur-md rounded-3xl shadow-xl border border-green-100/50 p-6 md:p-8 lg:p-10 max-h-[95vh] sm:max-h-[90vh] overflow-y-auto"
      overlayClassName="fixed inset-0 bg-black/50 flex items-start lg:items-center justify-center p-2 sm:p-4 z-50"
    >
      <div className="flex justify-between items-center mb-6">
        <h2 className="text-2xl font-bold text-gray-900">レビューを編集</h2>
        <button
          type="button"
          onClick={requestClose}
          disabled={isWaiting}
          aria-label="閉じる"
          className="p-2 hover:bg-gray-100 rounded-full transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <FaTimes className="w-5 h-5 text-gray-500" aria-hidden="true" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-2 lg:gap-10">
          <div className="space-y-8">
            {/* 評価 */}
            <div>
              <p className="font-bold mb-4 text-gray-800 text-lg">
                総合評価
                <span className="ml-3 text-sm font-normal text-red-500 bg-red-100 px-3 py-1 rounded-full">
                  必須
                </span>
              </p>
              <div className="flex flex-col items-center justify-center p-8 rounded-3xl shadow-lg border border-yellow-200/50 backdrop-blur-xs">
                <StarRating
                  count={5}
                  value={formData.rating}
                  onChange={(rating) => handleInputChange('rating', rating)}
                  size={40}
                  half={true}
                  className="flex mb-4"
                  aria-label="総合評価"
                />
                <div className="text-center">
                  <span className="text-2xl font-bold text-yellow-400">{formData.rating}</span>
                  <span className="text-lg text-gray-600 ml-1">/ 5</span>
                </div>
              </div>
            </div>

            {/* レビュー内容 */}
            <div>
              <p className="font-bold mb-4 text-gray-800 text-lg">
                <label htmlFor="edit-content">レビュー内容</label>
                <span className="ml-3 text-sm font-normal text-red-500 bg-red-100 px-3 py-1 rounded-full">
                  必須
                </span>
              </p>
              <textarea
                ref={contentRef}
                id="edit-content"
                value={formData.content ?? ''}
                onChange={(e) => handleInputChange('content', e.target.value)}
                rows={6}
                aria-describedby={contentError ? 'edit-content-count edit-content-error' : 'edit-content-count'}
                aria-invalid={contentError ? true : undefined}
                className={`p-4 w-full rounded-2xl shadow-lg bg-white/95 backdrop-blur-md border focus:ring-2 focus:outline-hidden text-gray-800 font-medium transition-all duration-300 resize-none hover:shadow-xl lg:min-h-[220px] ${contentError
                  ? 'border-red-300 focus:border-red-500 focus:ring-red-200 hover:border-red-400'
                  : 'border-green-100/50 focus:border-green-500 focus:ring-green-200 hover:border-green-300'}`}
                placeholder="授業の感想やアドバイスなどを30文字以上1000文字以内で入力してください..."
                required
              />
              <p
                id="edit-content-count"
                className={`mt-2 text-right text-sm ${contentLength > REVIEW_CONTENT_MAX_LENGTH ? 'text-red-600 font-medium' : 'text-gray-500'}`}
              >
                {contentLength} / {REVIEW_CONTENT_MAX_LENGTH}文字
              </p>
              {contentError && (
                <p id="edit-content-error" className="mt-2 text-sm text-red-600 font-medium">{contentError}</p>
              )}
            </div>
          </div>

          {/* 選択項目 */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-6">
            {SELECT_FIELDS.map(({ name, label, options }) => {
              const current: readonly string[] = name === 'period_year' ? reviewYearOptions : options
              // 「前期」など、いまの選択肢にない古い値も選んだままにする（空欄に見えると、消えたと誤解される）
              const saved = review[name]
              const choices = saved && !current.includes(saved) ? [saved, ...current] : current
              return (
                <div key={name}>
                  <p className="font-bold mb-3 text-gray-800">
                    <label htmlFor={`edit-${name}`}>{label}</label>
                    <span className="ml-2 text-sm font-normal text-gray-500 bg-gray-100 px-2 py-1 rounded-full">
                      任意
                    </span>
                  </p>
                  <div className="relative">
                    <select
                      id={`edit-${name}`}
                      value={formData[name] ?? ''}
                      onChange={(e) => handleInputChange(name, e.target.value)}
                      className="block appearance-none w-full bg-white/95 backdrop-blur-md p-4 rounded-2xl shadow-lg border border-green-100/50 focus:ring-2 focus:outline-hidden cursor-pointer text-gray-800 font-medium transition-all duration-300 hover:shadow-xl focus:border-green-500 focus:ring-green-200 hover:border-green-300"
                    >
                      <option value="">選択してください</option>
                      {choices.map(choice => (
                        <option key={choice} value={choice}>
                          {name === 'period_year' && /^\d+$/.test(choice) ? `${choice}年` : choice}
                        </option>
                      ))}
                    </select>
                    <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-green-600">
                      <svg className="fill-current h-5 w-5" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" aria-hidden="true">
                        <path d="M9.293 12.95l.707.707L15.657 8l-1.414-1.414L10 10.828 5.757 6.586 4.343 8z"></path>
                      </svg>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        {requestError && (
          <p role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700">
            {requestError}
          </p>
        )}

        {/* ボタン */}
        <div className="flex flex-col sm:flex-row gap-4 pt-8 border-t border-gray-200">
          <button
            type="button"
            onClick={requestClose}
            disabled={isWaiting}
            className="flex-1 px-8 py-4 bg-white/95 backdrop-blur-md border border-gray-300 text-gray-700 font-bold rounded-2xl hover:bg-gray-50 transform hover:scale-105 transition-all duration-300 shadow-lg hover:shadow-xl flex items-center justify-center relative overflow-hidden group disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none disabled:scale-100"
          >
            <div className="absolute inset-0 bg-linear-to-r from-gray-50 to-gray-100 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <FaTimes className="mr-2 relative z-10" />
            <span className="relative z-10">キャンセル</span>
          </button>
          
          {/* 削除ボタン（onDeleteが提供されている場合のみ表示） */}
          {onDelete && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={isWaiting}
              className="flex-1 px-8 py-4 bg-linear-to-r from-red-500 to-red-600 text-white font-bold rounded-2xl hover:from-red-600 hover:to-red-700 transform hover:scale-105 transition-all duration-300 shadow-2xl hover:shadow-red-500/25 flex items-center justify-center relative overflow-hidden group disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none disabled:scale-100"
            >
              <div className="absolute inset-0 bg-linear-to-r from-red-400 to-red-500 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
              <div className="absolute top-0 left-0 w-full h-full bg-linear-to-r from-transparent via-white/30 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-500"></div>
              {isDeleting ? (
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2 relative z-10"></div>
              ) : (
                <FaTrash className="w-4 h-4 mr-2 relative z-10 transform group-hover:scale-110 transition-transform duration-200" />
              )}
              <span className="relative z-10">{isDeleting ? '削除中...' : '削除'}</span>
            </button>
          )}
          
          <button
            type="submit"
            disabled={isWaiting}
            className="flex-1 px-8 py-4 bg-linear-to-r from-green-500 to-green-600 text-white font-bold rounded-2xl hover:from-green-600 hover:to-green-700 transform hover:scale-105 transition-all duration-300 shadow-2xl hover:shadow-green-500/25 flex items-center justify-center relative overflow-hidden group disabled:opacity-50 disabled:cursor-not-allowed disabled:transform-none disabled:scale-100"
          >
            <div className="absolute inset-0 bg-linear-to-r from-green-400 to-green-500 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
            <div className="absolute top-0 left-0 w-full h-full bg-linear-to-r from-transparent via-white/30 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-500"></div>
            {isLoading ? (
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2 relative z-10"></div>
            ) : (
              <FaSave className="w-4 h-4 mr-2 relative z-10 transform group-hover:scale-110 transition-transform duration-200" />
            )}
            <span className="relative z-10">{isLoading ? '更新中...' : '更新'}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}
