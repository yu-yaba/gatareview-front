// 授業一覧の平均点はバックエンドが小数第1位へ四捨五入した値。toFixed だけでは 4.35 が 4.3 になり、一覧（4.4）とずれる。
export function averageRating(reviews: readonly { rating: number }[]): string {
  if (reviews.length === 0) return '0.0'
  const average = reviews.reduce((total, review) => total + review.rating, 0) / reviews.length
  return (Math.round(average * 10) / 10).toFixed(1)
}
