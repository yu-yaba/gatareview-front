import { FaChevronLeft, FaChevronRight } from 'react-icons/fa'

interface PaginationProps {
  currentPage: number
  totalPages: number
  onPageChange: (page: number) => void
}

const base = 'flex h-11 min-w-8 items-center justify-center rounded-xl border px-0.5 text-sm min-[375px]:min-w-9 font-bold transition-colors sm:min-w-12 sm:px-2'
const idle = `${base} border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50`

// 両端と、いまのページの前後だけを並べる（ページ数が3桁でも、スマホの幅で1行に収まるようにする）
export default function Pagination({ currentPage, totalPages, onPageChange }: PaginationProps) {
  if (totalPages <= 1) return null

  const pages = Array.from({ length: totalPages }, (_, index) => index + 1)
    .filter(page => page === 1 || page === totalPages || Math.abs(page - currentPage) <= 1)

  return (
    <nav aria-label="ページ送り" className="mt-8 mb-6 flex flex-wrap items-center justify-center gap-0.5 sm:gap-2">
      <button type="button" onClick={() => onPageChange(currentPage - 1)} disabled={currentPage <= 1} className={idle}>
        <FaChevronLeft className="h-4 w-4 sm:mr-1" aria-hidden="true" />
        <span className="sr-only sm:not-sr-only">前へ</span>
      </button>
      {pages.flatMap((page, index) => [
        index > 0 && page - pages[index - 1] > 1 && (
          <span key={`gap-${page}`} className="px-0.5 text-gray-500" aria-hidden="true">…</span>
        ),
        <button
          key={page}
          type="button"
          onClick={() => onPageChange(page)}
          aria-current={page === currentPage ? 'page' : undefined}
          className={page === currentPage ? `${base} border-green-700 bg-green-700 text-white` : idle}
        >
          {page}
        </button>,
      ])}
      <button type="button" onClick={() => onPageChange(currentPage + 1)} disabled={currentPage >= totalPages} className={idle}>
        <span className="sr-only sm:not-sr-only">次へ</span>
        <FaChevronRight className="h-4 w-4 sm:ml-1" aria-hidden="true" />
      </button>
    </nav>
  )
}
