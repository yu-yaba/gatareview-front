const FIRST_REVIEW_YEAR = 2020

export const getCurrentJapanYear = (date = new Date()) => (
  Number(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Tokyo',
      year: 'numeric',
    }).format(date)
  )
)

export const getReviewYearOptions = (currentYear = getCurrentJapanYear()) => {
  if (currentYear < FIRST_REVIEW_YEAR) return []

  return Array.from(
    { length: currentYear - FIRST_REVIEW_YEAR + 1 },
    (_, index) => String(currentYear - index)
  )
}

// 受講年と開講時期の表示。「その他・不明」のような数字以外の値には「年」を付けず、同じ値は1回だけ出す。
export const formatReviewPeriod = (year?: string | null, term?: string | null) => {
  const yearText = year && /^\d+$/.test(year) ? `${year}年` : year
  return Array.from(new Set([yearText, term].filter(Boolean))).join(' ')
}
