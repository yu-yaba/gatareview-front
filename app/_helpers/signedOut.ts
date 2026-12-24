// サインアウトの完了を、この画面と他のタブへすぐに伝える（受け取るのは useConfirmedSession）。
// セッションの再確認を待つと、その間に移動した画面が「戻る」で個人情報ごと復元されたり、
// 確認できないタブに個人情報が残ったりするため、サインアウトAPIの成功後に必ず呼ぶ。
const SIGNED_OUT = 'gatareview:signed-out'

export function announceSignedOut() {
  window.dispatchEvent(new Event(SIGNED_OUT))
  try {
    window.localStorage.setItem(SIGNED_OUT, String(Date.now()))
  } catch {
    // localStorage を使えないブラウザでは、他のタブは next-auth の通知かタブに戻ったときの確認で気づく
  }
}

export function onSignedOut(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === SIGNED_OUT && event.newValue) listener()
  }
  window.addEventListener(SIGNED_OUT, listener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(SIGNED_OUT, listener)
    window.removeEventListener('storage', onStorage)
  }
}
