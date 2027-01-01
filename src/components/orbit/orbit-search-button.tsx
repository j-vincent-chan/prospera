"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { oppAddress } from "@/lib/orbit/opportunities/address";
import { DEFAULT_REQUEST } from "@/lib/orbit/opportunities/request";
import { COMMUNITY_PARAM } from "@/lib/orbit/paths";
import { QUERY_MAX } from "@/lib/orbit/search/query";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The header's search button. It opens a panel with one field, and the
 * search itself runs on Opportunities, in the All view, so the answer has an
 * address and the same explanations as a search typed there.
 *
 * Today it finds opportunities. People and pursuits join it when those
 * sections are built, and the panel says so.
 */
export function OrbitSearchButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const close = () => {
    setOpen(false);
    setQ("");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const query = q.replace(/\s+/g, " ").trim();
    if (!query) return;
    // The chosen community is read from the address at the moment of the search, so the panel needs nothing from the page under it.
    const community = new URLSearchParams(window.location.search).get(COMMUNITY_PARAM);
    router.push(oppAddress({ ...DEFAULT_REQUEST, q: query, view: "all" }, community));
    close();
  };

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
      <OrbitPanel open={open} onClose={close} label="Search">
        <p className="font-orbit-mono text-orbit-label font-medium uppercase text-orbit-blue">Search</p>
        <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Find an opportunity</h2>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={q}
            onChange={(e) => setQ(e.target.value.slice(0, QUERY_MAX))}
            maxLength={QUERY_MAX}
            aria-label="Search opportunities"
            placeholder="A topic, a funder, a mechanism, a date"
            autoComplete="off"
            spellCheck={false}
            // The panel was opened to type in it.
            autoFocus
            className="min-h-[44px] w-full rounded-[7px] border border-orbit-line bg-orbit-ground px-[13px] py-[9px] text-[16px] text-orbit-ink placeholder:text-orbit-muted"
          />
          <p className="flex items-center gap-2 text-[14px] text-orbit-text">
            Plain words work: “R01 due before March”, “early-career over $150k”.
            <HelpMark about="What is not searched">People and pursuits are not searched from here yet.</HelpMark>
          </p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="submit" disabled={!q.trim()} className="inline-flex min-h-[44px] items-center justify-center rounded-[7px] bg-orbit-act px-[17px] py-2 text-[15px] font-semibold text-orbit-act-ink hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45">
              Search opportunities
            </button>
            <button type="button" onClick={close} className="inline-flex min-h-[44px] items-center justify-center rounded-[7px] border border-orbit-line px-[17px] py-2 text-[15px] font-semibold text-orbit-ink hover:bg-orbit-raised">
              Close
            </button>
          </div>
        </form>
      </OrbitPanel>
    </>
  );
}
