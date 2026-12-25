import type { Metadata } from 'next';
import { noindexPageMetadata } from '../../_helpers/seo';

export const metadata: Metadata = noindexPageMetadata('投稿したレビュー - ガタレビュ！');

export default function ReviewsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
