'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useSession } from 'next-auth/react'
import { FaHeart, FaRegHeart, FaSpinner } from 'react-icons/fa'
import LoginPromptModal from './LoginPromptModal'
import { handleBackendUnauthorized } from '../_helpers/sessionExpiry'
import { apiErrorMessage } from '../_helpers/helpers'

interface ThanksButtonProps {
  reviewId: number
  // 分かっているときに渡すと、現在の状態を取得する通信を省く
  initialThanked?: boolean
  initialThanksCount?: number
  isOwnReview?: boolean
  onThanksChange?: (thanked: boolean, thanksCount: number) => void
}

export default function ThanksButton({ 
  reviewId, 
  initialThanked, 
  initialThanksCount = 0,
  isOwnReview = false,
  onThanksChange 
}: ThanksButtonProps) {
  const { data: session } = useSession()
  const [thanked, setThanked] = useState(initialThanked ?? false)
  const [thanksCount, setThanksCount] = useState(initialThanksCount)
  const [isLoading, setIsLoading] = useState(false)
  const [showLoginModal, setShowLoginModal] = useState(false)

  // ボタンの操作が成功した後に、操作前の状態を表す古い応答が届いても使わない
  const latestFetch = useRef(0)

  const fetchThanksStatus = useCallback(async () => {
    const id = ++latestFetch.current
    try {
      const headers: { [key: string]: string } = {};
      if (session?.backendToken) {
        headers['Authorization'] = `Bearer ${session.backendToken}`;
      }
      const res = await fetch(`${process.env.NEXT_PUBLIC_ENV}/api/v1/reviews/${reviewId}/thanks`, {
        headers,
      })
      
      if (res.ok) {
        const data = await res.json()
        if (id !== latestFetch.current) return
        setThanked(data.thanked)
        setThanksCount(data.thanks_count)
      } else if (res.status === 401) {
        void handleBackendUnauthorized(session?.backendToken)
      }
    } catch (error) {
      console.error('ありがとう状態の取得に失敗:', error)
    }
  }, [reviewId, session])

  useEffect(() => {
    if (session && !isOwnReview && initialThanked === undefined) {
      fetchThanksStatus()
    }
  }, [session, isOwnReview, initialThanked, fetchThanksStatus])

  const handleThanksToggle = async () => {
    if (isLoading) return
    if (!session) {
      setShowLoginModal(true)
      return
    }

    setIsLoading(true)
    
    try {
      const url = `${process.env.NEXT_PUBLIC_ENV}/api/v1/reviews/${reviewId}/thanks`
      const method = thanked ? 'DELETE' : 'POST'
      
      const res = await fetch(url, {
        method: method,
        headers: {
          'Authorization': `Bearer ${session.backendToken}`,
          'Content-Type': 'application/json',
        },
      })
      
      if (res.ok) {
        const data = await res.json()
        latestFetch.current += 1
        const newThanked = !thanked
        const newThanksCount = data.thanks_count
        
        setThanked(newThanked)
        setThanksCount(newThanksCount)
        
        onThanksChange?.(newThanked, newThanksCount)
      } else if (res.status === 401) {
        void handleBackendUnauthorized(session.backendToken)
      } else {
        const errorData = await res.json()
        alert(apiErrorMessage(errorData, 'エラーが発生しました'))
        // 「送信済み」などの失敗は表示が古いときに起きるので、正しい状態を取り直す
        if (res.status !== 429) void fetchThanksStatus()
      }
    } catch (error) {
      console.error('ありがとうの送信に失敗:', error)
      alert('エラーが発生しました')
    } finally {
      setIsLoading(false)
    }
  }

  // 自分のレビューには送れないので、押せるボタンにせず、もらった件数だけを見せる
  if (isOwnReview) {
    return (
      <span className="flex items-center gap-2 rounded-xl border border-gray-200/50 bg-gray-50 px-3 py-2 text-gray-600">
        <FaRegHeart className="w-4 h-4" aria-hidden="true" />
        <span className="text-sm font-medium min-w-[20px] text-center">{thanksCount}</span>
        <span className="text-xs sr-only sm:not-sr-only font-medium">ありがとう</span>
      </span>
    )
  }

  if (!session) {
    return (
      <>
        <button
          onClick={handleThanksToggle}
          className="group flex items-center gap-2 px-3 py-2 rounded-xl bg-linear-to-r from-gray-50 to-slate-50 text-gray-500 hover:from-gray-100 hover:to-slate-100 shadow-xs border border-gray-200/50 backdrop-blur-xs transition-all duration-200 hover:scale-105"
        >
          <FaRegHeart className="w-4 h-4 opacity-60 group-hover:opacity-80" />
          <span className="text-sm font-medium min-w-[20px] text-center">
            {thanksCount}
          </span>
          {/* スマホの幅では件数だけを見せる。読み上げでは何のボタンか分かるように残す */}
          <span className="text-xs sr-only sm:not-sr-only font-medium">ありがとう</span>
        </button>
        
        <LoginPromptModal
          isOpen={showLoginModal}
          onClose={() => setShowLoginModal(false)}
          featureType="thanks"
        />
      </>
    )
  }

  return (
    <button
      onClick={handleThanksToggle}
      // disabled にすると、送信中にキーボードのフォーカスが外れる
      aria-disabled={isLoading}
      className={`group relative flex items-center gap-2 px-3 py-2 rounded-xl font-medium transition-all duration-300 shadow-xs border backdrop-blur-xs overflow-hidden ${
        thanked
          ? 'bg-linear-to-r from-rose-50 to-pink-50 text-rose-600 border-rose-200/50 hover:from-rose-100 hover:to-pink-100 hover:shadow-rose-200/25'
          : 'bg-linear-to-r from-gray-50 to-slate-50 text-gray-600 border-gray-200/50 hover:from-slate-100 hover:to-gray-100 hover:shadow-slate-200/25'
      } ${isLoading ? 'cursor-not-allowed' : 'hover:scale-[1.02] hover:shadow-lg active:scale-[0.98]'}`}
    >
      <div className="absolute inset-0 bg-linear-to-r from-white/0 via-white/40 to-white/0 -translate-x-full group-hover:translate-x-full transition-transform duration-700 ease-out" />
      
      <div className="relative flex items-center gap-2">
        {isLoading ? (
          <FaSpinner className="w-4 h-4 animate-spin" />
        ) : thanked ? (
          <FaHeart className={`w-4 h-4 transform transition-all duration-200 group-hover:scale-110 ${thanked ? 'animate-pulse' : ''}`} />
        ) : (
          <FaRegHeart className="w-4 h-4 transform group-hover:scale-110 transition-transform duration-200" />
        )}
        
        <div className={`flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-lg text-xs font-bold transition-all duration-200 ${
          thanked 
            ? 'bg-rose-100 text-rose-700' 
            : 'bg-gray-100 text-gray-700'
        }`}>
          {thanksCount}
        </div>
        
        <span className="text-xs sr-only sm:not-sr-only">
          {isLoading ? '処理中...' : thanked ? 'ありがとう済み' : 'ありがとう'}
        </span>
      </div>

      {/* Pulse effect for liked state */}
      {thanked && (
        <div className="absolute inset-0 rounded-xl bg-linear-to-r from-rose-400/20 to-pink-400/20 animate-ping opacity-20" />
      )}

      {/* Subtle glow effect */}
      <div className={`absolute inset-0 rounded-xl transition-opacity duration-300 ${
        thanked 
          ? 'bg-linear-to-r from-rose-400/20 to-pink-400/20 opacity-0 group-hover:opacity-100' 
          : 'bg-linear-to-r from-slate-400/10 to-gray-400/10 opacity-0 group-hover:opacity-100'
      }`} />
    </button>
  )
}