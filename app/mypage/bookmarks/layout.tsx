import type { Metadata } from 'next';
import { noindexPageMetadata } from '../../_helpers/seo';

export const metadata: Metadata = noindexPageMetadata('ブックマークした授業 - ガタレビュ！');

export default function BookmarksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
