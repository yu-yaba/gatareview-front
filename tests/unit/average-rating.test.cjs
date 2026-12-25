const assert = require('node:assert/strict')
const { test } = require('node:test')
const { averageRating } = require('../../app/_helpers/averageRating.ts')

const reviews = ratings => ratings.map(rating => ({ rating }))

test('平均点を、一覧（バックエンド）と同じ四捨五入で小数第1位までにする', () => {
  assert.equal(averageRating([]), '0.0')
  assert.equal(averageRating(reviews([4])), '4.0')
  assert.equal(averageRating(reviews([4, 4.5])), '4.3') // 4.25
  // 平均は 4.35。小数の誤差で 4.3 に切り捨てない
  assert.equal(averageRating(reviews([4.5, 4.5, 4.5, 4.5, 4.5, 4.5, 4.5, 4, 4, 4])), '4.4')
})
