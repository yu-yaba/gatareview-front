'use client'

import { SessionContext, SessionProvider, useSession } from 'next-auth/react'
import { Fragment, ReactNode, useEffect, useState } from 'react'
import { info } from '../_helpers/notifications'
import { useConfirmedSession } from '../_hooks/useConfirmedSession'

interface ClientProvidersProps {
  children: ReactNode
}

function SessionBoundary({ children, isProvisional }: ClientProvidersProps & { isProvisional: boolean }) {
  const { data: session, status } = useSession()
  const backendToken = session?.backendToken || null
  const [identity, setIdentity] = useState({ backendToken: null as string | null, initialized: false, version: 0 })

  // Reset private client state and pending component updates when accounts or tokens change.
  // 仮に未ログインとして表示している間は、基準にする利用者を決めない。決めると、後でログイン中と
  // 分かったときに「利用者が変わった」とみなして画面を作り直し、書きかけのレビューが消える
  if (status !== 'loading' && !isProvisional && (!identity.initialized || identity.backendToken !== backendToken)) {
    setIdentity({ backendToken, initialized: true, version: identity.version + (identity.initialized ? 1 : 0) })
  }

  return <Fragment key={identity.version}>{children}</Fragment>
}

function ConfirmedSession({ children }: ClientProvidersProps) {
  const { value, expiredCount, isProvisional } = useConfirmedSession()

  // 画面を作り直した後に表示する（作り直す前の通知欄に出すと、一緒に消える）
  useEffect(() => {
    if (expiredCount > 0) info('ログインの有効期限が切れました。続けるには、もう一度ログインしてください。')
  }, [expiredCount])

  return (
    <SessionContext.Provider value={value}>
      <SessionBoundary isProvisional={isProvisional}>{children}</SessionBoundary>
    </SessionContext.Provider>
  )
}

export default function ClientProviders({ children }: ClientProvidersProps) {
  // 最初・タブに戻ったとき・終了時刻の確認は、失敗とログアウトを区別できる useConfirmedSession が行う。
  // session={null} を渡すと、next-auth 側は最初の確認をしない。
  return (
    <SessionProvider session={null} refetchOnWindowFocus={false}>
      <ConfirmedSession>{children}</ConfirmedSession>
    </SessionProvider>
  )
}
