"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { hasUnsaved } from "@/components/orbit/morning/unsaved";
import { cn } from "@/lib/utils/cn";

type Notice = { title: string; href: string | null };

/**
 * A notice's title, leading to its page. It keeps the look of the words it
 * stands in, with a faint line under it. A title is a wide target, so while
 * something typed on the page is not saved it asks before it leaves.
 */
export function NoticeTitle({ notice, className }: { notice: Notice; className?: string }) {
  if (!notice.href) return <>{notice.title}</>;
  const ask = (e: MouseEvent) => {
    // A new tab or window leaves this page as it is.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !hasUnsaved()) return;
    if (!window.confirm("Something you typed here is not saved. Leave this page and discard it?")) e.preventDefault();
  };
  return (
    <Link href={notice.href} data-title="" onClick={ask} className={cn("underline decoration-orbit-line decoration-1 underline-offset-[0.18em] hover:decoration-orbit-blue", className)}>
      {notice.title}
    </Link>
  );
}

/** A sentence that names a notice, with the title in it leading to the notice. A sentence that does not name it is left as it is. */
export function WithNoticeTitle({ text, notice }: { text: string; notice: Notice | null | undefined }) {
  const at = notice?.title && notice.href ? text.indexOf(notice.title) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <NoticeTitle notice={notice!} />
      {text.slice(at + notice!.title.length)}
    </>
  );
}
