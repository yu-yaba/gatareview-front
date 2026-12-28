import type { Metadata } from 'next';
import { getLectureForMetadata } from '../../../_helpers/serverLectureApi';
import { noindexPageMetadata } from '../../../_helpers/seo';

// 授業ごとのレビュー投稿フォーム。授業詳細（親の layout）と区別できる題名にし、canonical は消す。
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const lecture = await getLectureForMetadata((await params).id);
  return noindexPageMetadata(lecture ? `レビューを投稿 - ${lecture.title} | ガタレビュ！` : undefined);
}

export default function LectureReviewFormLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
