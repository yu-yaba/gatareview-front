'use client';

import { useLinkStatus } from 'next/link';
import { FaSpinner } from 'react-icons/fa';

// <Link> の中に置くと、移動先の準備を待つ間だけ印を出す。すぐに移動できるときは出さない（0.2秒待ってから表示する）
export default function LinkPending() {
  const { pending } = useLinkStatus();
  return (
    <FaSpinner
      aria-hidden="true"
      data-pending={pending}
      className={`absolute bottom-3 right-3 h-5 w-5 animate-spin text-green-600 transition-opacity ${pending ? 'opacity-100 delay-200' : 'opacity-0'}`}
    />
  );
}
