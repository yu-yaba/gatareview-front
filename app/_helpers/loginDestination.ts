// ログイン後の戻り先。別のサイトへ移動させる細工を防ぐため、ログインの案内がある授業詳細だけを受け付け、それ以外はマイページにする。
// Google での操作をキャンセルすると、NextAuth が「https://〜」を付けて返すので、パスだけを使う
export function loginDestination(callbackUrl: string | null): string {
  return /^(?:https?:\/\/[^/?#]+)?(\/lectures\/\d+)$/.exec(callbackUrl ?? '')?.[1] ?? '/mypage'
}
