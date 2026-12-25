declare global {
  interface Window {
    grecaptcha?: any
    ___grecaptcha_cfg?: unknown
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY

// 通信が止まると応答が返らず「投稿中...」のままになるため、待つ時間を区切る
const TIMEOUT_MS = 10_000

let failures = 0

// 最初の読み込みに失敗していたら読み込み直す。ページの再読み込みに頼ると、入力した内容が消えてしまう
const loadScript = () => new Promise<void>((resolve, reject) => {
  const script = document.createElement('script')
  // 同じ URL を読み込み直すと、Chrome は応答のない前回の通信が終わるのを待つため、URL を変える
  const retry = failures > 0 ? `&retry=${failures}` : ''
  script.src = `https://www.google.com/recaptcha/api.js?render=${SITE_KEY}${retry}`
  script.onload = () => resolve()
  script.onerror = () => reject(new Error('reCAPTCHA failed to load'))
  document.head.append(script)
})

async function requestToken(): Promise<string> {
  // api.js は小さなスクリプトで、読み込まれた後に本体を取得する。本体だけ届かないと、execute がないまま待ち続ける
  if (failures > 0 && !window.grecaptcha?.execute) {
    // 途中の状態を残したまま読み込み直すと、画面の右下に出る reCAPTCHA のバッジが二重になる
    delete window.grecaptcha
    delete window.___grecaptcha_cfg
  }
  if (!window.grecaptcha) await loadScript()
  const { grecaptcha } = window
  // 読み込んだ直後は、本体の準備ができるまで execute がない
  if (grecaptcha.ready) await new Promise<void>(resolve => grecaptcha.ready(resolve))
  return grecaptcha.execute(SITE_KEY, { action: 'submit' })
}

export async function getRecaptchaToken(): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('reCAPTCHA timed out')), TIMEOUT_MS)
  })
  try {
    return await Promise.race([requestToken(), timeout])
  } catch (error) {
    failures += 1
    throw error
  } finally {
    clearTimeout(timer)
  }
}
