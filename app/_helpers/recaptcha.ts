declare global {
  interface Window {
    grecaptcha: any
  }
}

const SITE_KEY = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY

// 通信が止まると応答が返らず「投稿中...」のままになるため、待つ時間を区切る
const TIMEOUT_MS = 10_000

// 最初の読み込みに失敗していたら読み込み直す。ページの再読み込みに頼ると、入力した内容が消えてしまう
const loadScript = () => new Promise<void>((resolve, reject) => {
  const script = document.createElement('script')
  script.src = `https://www.google.com/recaptcha/api.js?render=${SITE_KEY}`
  script.onload = () => resolve()
  script.onerror = () => reject(new Error('reCAPTCHA failed to load'))
  document.head.append(script)
})

async function requestToken(): Promise<string> {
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
  } finally {
    clearTimeout(timer)
  }
}
