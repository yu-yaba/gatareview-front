'use client';

import { useLinkStatus } from 'next/link';

// <Link> の中に置くと、移動先の準備を待つ間だけ、枠の下端に線を出す。すぐに移動できるときは出さない（0.2秒待ってから表示する）。
// 下端なら、授業名や件数がどれだけ長くても文字に重ならない
export default function LinkPending() {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden="true"
      data-pending={pending}
      className={`absolute inset-x-6 bottom-0 h-1 rounded-full bg-green-600 transition-opacity ${pending ? 'animate-pulse opacity-100 delay-200 motion-reduce:animate-none' : 'opacity-0'}`}
    />
  );
}
