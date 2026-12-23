"use client";

import Link from "next/link";
import { useState } from "react";
import { OrbitPanel } from "@/components/orbit/orbit-panel";

/**
 * The header's search button. Search itself is the next step of the plan
 * (PR 2); until then the button opens a panel that says so and points at the
 * search that exists. It is also the first thing to use Orbit's panel.
 */
export function OrbitSearchButton({ classicAvailable }: { classicAvailable: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-[7px] border border-orbit-line px-[9px] py-1.5 text-[14px] font-semibold text-orbit-ink hover:bg-orbit-raised min-[901px]:px-[17px] min-[901px]:py-2 min-[901px]:text-[15px]"
      >
        Search<span className="hidden min-[1100px]:inline">&nbsp;everything</span>
      </button>
      <OrbitPanel open={open} onClose={() => setOpen(false)} label="Search">
        <p className="font-orbit-mono text-orbit-label font-medium uppercase text-orbit-blue">Search</p>
        <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Search is not built yet.</h2>
        <p className="text-orbit-text">It will find opportunities and people from a question in plain words. Until then, funding notices can be searched in classic Prospera.</p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {classicAvailable ? (
            <Link href="/opportunities" className="inline-flex min-h-[44px] items-center justify-center rounded-[7px] bg-orbit-act px-[17px] py-2 text-[15px] font-semibold text-orbit-act-ink hover:text-orbit-act-ink hover:brightness-110">
              Search funding notices in classic Prospera
            </Link>
          ) : null}
          <button type="button" onClick={() => setOpen(false)} className="inline-flex min-h-[44px] items-center justify-center rounded-[7px] border border-orbit-line px-[17px] py-2 text-[15px] font-semibold text-orbit-ink hover:bg-orbit-raised">
            Close
          </button>
        </div>
      </OrbitPanel>
    </>
  );
}
