// Cookie をすべて拒否したブラウザでは、localStorage や sessionStorage に触れただけで例外になる。
// 保存できなくても画面は使えるように、失敗は無視する（読み取りは「保存なし」として扱う）。
type StorageName = 'localStorage' | 'sessionStorage'

export function readStorage(name: StorageName, key: string): string | null {
  try {
    return window[name].getItem(key)
  } catch {
    return null
  }
}

export function writeStorage(name: StorageName, key: string, value: string) {
  try {
    window[name].setItem(key, value)
  } catch {}
}

export function removeStorage(name: StorageName, key: string) {
  try {
    window[name].removeItem(key)
  } catch {}
}
