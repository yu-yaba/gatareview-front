'use client';

import { Suspense, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { handleAjaxError } from '../../_helpers/helpers';
import type { LectureSchema } from '@/app/_types/LectureSchema';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Loading from '../../_components/Loading';
import Pagination from '../../_components/Pagination';
import { debounce } from 'lodash';
import { readPageNumber } from '../../_helpers/pagination';
import { useCancelOnNavigation } from '../../_hooks/useCancelOnNavigation';
import { useFocusAfterLoad } from '../../_hooks/useFocusAfterLoad';

const NewReviewPage = () => {
  const router = useRouter();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const [searchWord, setSearchWord] = useState(searchParams.get('search') || '');
  const [fetchedLectures, setFetchedLectures] = useState<Array<LectureSchema>>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(readPageNumber(searchParams.get('page')));
  const [totalPages, setTotalPages] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [hasSearched, setHasSearched] = useState(false);
  // 取得に失敗した検索。0件と区別し、同じ条件で再試行する
  const [failedSearch, setFailedSearch] = useState<{ search: string; page: number } | null>(null);
  const [lastSearchTerm, setLastSearchTerm] = useState('');
  const { target: resultsTop, requestFocus } = useFocusAfterLoad<HTMLParagraphElement>(isLoading, fetchedLectures);

  // 検索結果キャッシュ
  const searchCache = useRef<Map<string, { lectures: LectureSchema[], pagination: any, timestamp: number }>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);
  const redirectRequest = useRef<AbortController | null>(null);
  const ownQuery = useRef<string | null>(null);

  // キャッシュ有効期限（5分）
  const CACHE_DURATION = 5 * 60 * 1000;

  useEffect(() => {
    const lectureId = searchParams.get('lectureId');
    if (!lectureId) return;
    const controller = new AbortController();
    redirectRequest.current = controller;
    const openLecture = async () => {
      try {
        const response = await fetch(`${process.env.NEXT_PUBLIC_ENV}/api/v1/lectures/${lectureId}`, { signal: controller.signal });
        if (!response.ok) throw new Error('Lecture unavailable');
        await response.json();
        if (!controller.signal.aborted) router.replace(`/lectures/${lectureId}/review`);
      } catch {
        if (!controller.signal.aborted) handleAjaxError('指定された授業の取得に失敗しました');
      }
    };
    openLecture();
    return () => controller.abort();
  }, [searchParams, router]);

  // 最適化された授業検索関数
  const fetchLectures = useCallback(async (search: string, page: number = 1) => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setFailedSearch(null);
    // 空文字の場合のみ何もしない
    if (!search.trim()) {
      setFetchedLectures([]);
      setTotalPages(0);
      setTotalCount(0);
      setHasSearched(false);
      setCurrentPage(1);
      setLastSearchTerm('');
      setIsLoading(false);
      return;
    }

    const cacheKey = `${search.trim()}_${page}`;
    const now = Date.now();

    // キャッシュチェック
    if (searchCache.current.has(cacheKey)) {
      const cached = searchCache.current.get(cacheKey)!;
      if (now - cached.timestamp < CACHE_DURATION) {
        setFetchedLectures(cached.lectures);
        setTotalPages(cached.pagination.total_pages);
        setTotalCount(cached.pagination.total_count);
        setCurrentPage(page);
        setHasSearched(true);
        setLastSearchTerm(search.trim());
        setIsLoading(false);
        return;
      } else {
        // 期限切れキャッシュを削除
        searchCache.current.delete(cacheKey);
      }
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      setIsLoading(true);
      const response = await fetch(
        `${process.env.NEXT_PUBLIC_ENV}/api/v1/lectures?search=${encodeURIComponent(search.trim())}&page=${page}`,
        { 
          signal: controller.signal,
          headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
          },
        }
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      if (controller.signal.aborted) return;

      // キャッシュに保存
      searchCache.current.set(cacheKey, {
        lectures: data.lectures || [],
        pagination: data.pagination,
        timestamp: now
      });

      // キャッシュサイズ制限（最大50エントリ）
      if (searchCache.current.size > 50) {
        const firstKey = searchCache.current.keys().next().value;
        if (firstKey) {
          searchCache.current.delete(firstKey);
        }
      }

      setFetchedLectures(data.lectures || []);
      setTotalPages(data.pagination?.total_pages || 0);
      setTotalCount(data.pagination?.total_count || 0);
      setCurrentPage(page);
      setHasSearched(true);
      setLastSearchTerm(search.trim());
    } catch (error: any) {
      if (controller.signal.aborted || error.name === 'AbortError') {
        return; // リクエストがキャンセルされた場合は何もしない
      }

      console.error('Search error:', error);
      
      // 通信できないとき、fetch は TypeError で失敗する
      handleAjaxError(error.name === 'TypeError'
        ? 'ネットワーク接続を確認してください。'
        : '授業の検索に失敗しました。しばらく時間をおいてから再度お試しください。');

      setFetchedLectures([]);
      setTotalPages(0);
      setTotalCount(0);
      setFailedSearch({ search, page });
    } finally {
      if (abortControllerRef.current === controller && !controller.signal.aborted) {
        setIsLoading(false);
        abortControllerRef.current = null;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 入力に合わせた検索は、入力の途中ごとに履歴を増やさないよう、いまの履歴を書き換える
  const commitSearch = useCallback((search: string, page = 1, { replace = false } = {}) => {
    if (window.location.pathname !== pathname) return;
    const params = new URLSearchParams(window.location.search);
    params.delete('lectureId');
    if (search.trim()) params.set('search', search.trim());
    else params.delete('search');
    if (page > 1) params.set('page', String(page));
    else params.delete('page');
    const query = params.toString();
    const nextURL = pathname + (query ? '?' + query : '');
    if (nextURL !== window.location.pathname + window.location.search) {
      ownQuery.current = query;
      if (replace) window.history.replaceState(null, '', nextURL);
      else window.history.pushState(null, '', nextURL);
    }
    else fetchLectures(search, page);
  }, [pathname, fetchLectures]);

  const debouncedFetchLectures = useMemo(
    () => debounce((search: string) => commitSearch(search, 1, { replace: true }), 300), [commitSearch]);
  const cancelPending = useCallback(() => {
    debouncedFetchLectures.cancel();
    abortControllerRef.current?.abort();
    redirectRequest.current?.abort();
  }, [debouncedFetchLectures]);
  const cancelHistory = useCallback(() => debouncedFetchLectures.cancel(), [debouncedFetchLectures]);
  useCancelOnNavigation(cancelPending, cancelHistory);

  useEffect(() => {
    const query = searchParams.toString();
    if (query !== new URLSearchParams(window.location.search).toString()) return;
    if (searchParams.get('lectureId')) return;
    const search = searchParams.get('search') || '';
    // An earlier debounced URL update must not discard the next typed search.
    if (ownQuery.current !== query) {
      debouncedFetchLectures.cancel();
      setSearchWord(search);
    }
    ownQuery.current = null;
    fetchLectures(search, readPageNumber(searchParams.get('page')));
    return () => abortControllerRef.current?.abort();
  }, [searchParams, fetchLectures, debouncedFetchLectures]);

  useEffect(() => () => debouncedFetchLectures.cancel(), [debouncedFetchLectures]);

  const handleSearchInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setSearchWord(value);
    requestFocus(null);
    abortControllerRef.current?.abort();
    setIsLoading(false);
    if (value.trim()) debouncedFetchLectures(value);
    else {
      debouncedFetchLectures.cancel();
      setFetchedLectures([]);
      setTotalPages(0);
      setTotalCount(0);
      setHasSearched(false);
      commitSearch('', 1, { replace: true });
    }
  }, [debouncedFetchLectures, commitSearch, requestFocus]);

  const handlePageChange = useCallback((page: number) => {
    if (!lastSearchTerm || page === currentPage) return;
    requestFocus('scroll');
    commitSearch(lastSearchTerm, page);
  }, [lastSearchTerm, currentPage, commitSearch, requestFocus]);

  // 講義選択ハンドラー
  const handleLectureSelect = useCallback((lecture: LectureSchema) => {
    cancelPending();
    router.push(`/lectures/${lecture.id}/review`);
  }, [router, cancelPending]);

  return (
    <section className="flex flex-col items-center p-4 md:p-8">
      <h1 className="text-2xl font-bold mb-4 2xl:text-4xl">レビューする授業を選択</h1>

      <div className="w-10/12 md:w-8/12 2xl:w-6/12 mb-6">
        <input
          type="text"
          value={searchWord}
          onChange={handleSearchInputChange}
          maxLength={255}
          placeholder="授業名、講師名で検索..."
          aria-label="授業名・講師名で検索"
          className="w-full p-3 border rounded-md shadow-sm focus:border-green-500 outline-hidden"
        />
      </div>

      {isLoading ? (
        <div role="status" aria-label="検索中" className="flex justify-center items-center h-64">
          <Loading type="bubbles" width={100} height={100} color="#1DBE67" />
        </div>
      ) : failedSearch ? (
        <div className="text-center mt-8">
          <p className="text-gray-500 mb-4">授業を検索できませんでした</p>
          <button
            onClick={() => { requestFocus('focus'); fetchLectures(failedSearch.search, failedSearch.page) }}
            className="px-6 py-2 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            再試行
          </button>
        </div>
      ) : !hasSearched ? (
        <p className="text-gray-500 text-center mt-8">授業名または講師名を入力して検索してください</p>
      ) : (
        <div className="w-full flex flex-col items-center">
          <p ref={resultsTop} tabIndex={-1} role="status" className="mb-4 text-center text-sm text-gray-600 outline-hidden">
            {fetchedLectures.length > 0
              ? `「${lastSearchTerm}」の検索結果: ${totalCount}件`
              : `「${lastSearchTerm}」に該当する授業が見つかりません。別のキーワードで検索してみてください`}
          </p>
          <div className="w-full max-w-6xl space-y-4">
            {fetchedLectures.map(lecture => (
              <button
                key={lecture.id}
                onClick={() => handleLectureSelect(lecture)}
                className="w-full bg-white/95 backdrop-blur-md rounded-2xl p-4 shadow-lg border border-green-100/50 hover:shadow-xl transform hover:scale-[1.01] transition-all duration-300 relative overflow-hidden group text-left"
              >
                {/* ホバーエフェクト */}
                <div className="absolute inset-0 bg-linear-to-r from-green-50/50 to-blue-50/50 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
                <h2 className="relative text-lg md:text-xl font-bold text-gray-800 leading-tight group-hover:text-green-600 transition-colors duration-300 mb-2">
                  {lecture.title}
                </h2>
                <p className="relative text-sm text-gray-600 group-hover:text-blue-600 transition-colors duration-300">
                  {lecture.lecturer}
                </p>
              </button>
            ))}
          </div>
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={handlePageChange} />
        </div>
      )}
    </section>
  );
};

export default function NewReviewPageWithSuspense() {
  return (
    <Suspense fallback={<section className="flex justify-center p-8"><Loading type="spin" color="#22c55e" /></section>}>
      <NewReviewPage />
    </Suspense>
  );
}
