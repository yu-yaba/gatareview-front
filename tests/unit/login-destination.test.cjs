const assert = require('node:assert/strict')
const { test } = require('node:test')
const { loginDestination } = require('../../app/_helpers/loginDestination.ts')

test('ログイン後は、案内を開いた授業詳細に戻る。どのサイトの URL でも、パスだけを使う', () => {
  for (const callbackUrl of ['/lectures/3886', 'https://example.invalid/lectures/3886']) {
    assert.equal(loginDestination(callbackUrl), '/lectures/3886', callbackUrl)
  }
})

test('戻り先がないときと、授業詳細以外や細工された戻り先のときは、マイページへ移る', () => {
  for (const callbackUrl of [
    null, '', '/', '/lectures', '/lectures/1/review', '/auth/signin?callbackUrl=/lectures/1',
    '//example.invalid', '//example.invalid/lectures/1', '/\\example.invalid', 'https://example.invalid/mypage', 'javascript:alert(1)',
    '/lectures/1/../../auth/signout', '/lectures/1?next=//example.invalid', '/lectures/1#x', '/lectures/1\n', '\n/lectures/1',
  ]) {
    assert.equal(loginDestination(callbackUrl), '/mypage', JSON.stringify(callbackUrl))
  }
})
