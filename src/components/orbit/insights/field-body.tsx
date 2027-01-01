"use client";

import Link from "next/link";
import { useState } from "react";
import { action, BlindSpotList, label, PersonName, small, subhead } from "@/components/orbit/insights/briefing-body";
import { FieldMarkIcon, PictureOfField } from "@/components/orbit/insights/field-picture";
import { FieldLists } from "@/components/orbit/insights/field-lists";
import { chip } from "@/components/orbit/landscape/landscape-screen";
import type { BridgeRow, FieldTile, FieldView } from "@/lib/orbit/insights/field-view";
import { cn } from "@/lib/utils/cn";
import { HelpMark } from "@/components/orbit/help-mark";

/**
 * The Field (Insights spec, section 5): a picture of each field and the same
 * in a list. Every count and sentence comes from
 * `lib/orbit/insights/field-view.ts`. Nothing here writes. On a narrow
 * screen it is the list alone.
 */
export function FieldBody({ view: v }: { view: FieldView }) {
  return (
    <div className="flex flex-col">
      {v.lead ? <p className="max-w-[860px] pt-5 text-orbit-lead text-orbit-text">{v.lead}</p> : null}
      {v.unread.map((line) => (
        <p key={line} role="status" className="max-w-[860px] pt-3 text-[15px] text-orbit-amber">
          {line}
        </p>
      ))}
      {v.lenses.length ? (
        <nav aria-label="Which fields" className="mt-6 flex flex-wrap gap-2.5">
          {v.lenses.map((l) => (
            <Link key={l.word} href={l.href} scroll={false} aria-current={l.current ? "true" : undefined} className={cn(chip, l.current ? "border-orbit-blue text-orbit-ink hover:text-orbit-ink" : "border-orbit-line text-orbit-text hover:text-orbit-text")}>
              {l.word}
              {l.count == null ? null : <span className="font-orbit-mono text-[12px] text-orbit-muted"> {l.count}</span>}
            </Link>
          ))}
        </nav>
      ) : null}
      {v.note ? <p className="max-w-[860px] pt-4 text-[15px] leading-[1.5] text-orbit-text">{v.note}</p> : null}

      {v.tiles.length || v.chosen ? <Key k={v.key} /> : null}

      {v.chosen ? (
        <section aria-labelledby="chosen-field" className="mt-7 border-t border-orbit-line pt-6">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6">
            <h2 id="chosen-field" className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">
              {v.chosen.detail.name}
            </h2>
            <Link href={v.chosen.closeHref} scroll={false} className={action}>
              Close this field
            </Link>
          </div>
          <p className="max-w-[780px] pt-1 text-[16px] leading-[1.5] text-orbit-text">{v.chosen.line}</p>
          {v.chosen.note ? <p className={cn(small, "max-w-[780px] pt-1")}>{v.chosen.note}</p> : null}
          <div className="pt-5">
            <FieldLists detail={v.chosen.detail} />
          </div>
        </section>
      ) : null}

      {v.bridges.length ? (
        <ul className="mt-7">
          {v.bridges.map((b) => (
            <Bridge key={b.key} bridge={b} />
          ))}
        </ul>
      ) : null}

      {v.tiles.length ? (
        <section aria-labelledby="every-field" className="mt-7 border-t border-orbit-line pt-6">
          <h2 id="every-field" className={subhead}>
            {v.lenses.find((l) => l.current && l.lens)?.word ?? "Every field"}
          </h2>
          <div className="grid gap-x-9 gap-y-6 pt-3 min-[1180px]:grid-cols-[minmax(0,1fr)_400px]">
            <div className="max-[720px]:hidden">
              <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-5">
                {v.tiles.map((t) => (
                  // The list beside it holds the same link, so this one is for the pointer only.
                  <Link key={t.key} href={t.href} tabIndex={-1} aria-hidden="true" className="group block text-orbit-text hover:text-orbit-text">
                    <PictureOfField picture={t.picture} className={cn("rounded-full", t.current ? "ring-2 ring-orbit-blue" : "group-hover:ring-1 group-hover:ring-orbit-line")} />
                    <span className="block pt-2 text-center text-[13.5px] font-semibold leading-[1.3] text-orbit-ink">{t.name}</span>
                    <span className="block text-center text-[12.5px] text-orbit-muted">
                      {t.people} here · {t.open} open
                    </span>
                  </Link>
                ))}
              </div>
            </div>
            <FieldTable tiles={v.tiles} />
          </div>
        </section>
      ) : null}

      {v.apart.length ? (
        <section aria-labelledby="in-no-field" className="mt-7 border-t border-orbit-line pt-5">
          <h2 id="in-no-field" className={subhead}>
            In no field
          </h2>
          <ul className="flex max-w-[860px] flex-col gap-1 pt-2 text-[14.5px] leading-[1.5] text-orbit-text">
            {v.apart.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}
      <details className="group mt-7 border-t border-orbit-line pt-2">
        <summary className={cn(action, "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>What this view cannot see</summary>
        <BlindSpotList spots={v.blind} />
      </details>
      {v.order ? <p className={cn(small, "max-w-[860px] pb-4 pt-4")}>{v.order}</p> : null}
    </div>
  );
}

const cell = "border-b border-orbit-rule text-right text-[14px] text-orbit-text";
const head = "border-b border-orbit-line pb-2 font-orbit-mono text-[10.5px] font-medium uppercase tracking-[0.06em] text-orbit-muted";

/** Every field with its counts. It is the whole view on a phone. */
function FieldTable({ tiles }: { tiles: FieldTile[] }) {
  return (
    <table className="w-full table-fixed border-collapse self-start">
      <thead>
        <tr>
          <th scope="col" className={cn(head, "text-left")}>
            Field
          </th>
          <th scope="col" className={cn(head, "w-[62px] text-right")}>
            People
          </th>
          <th scope="col" className={cn(head, "w-[54px] text-right")}>
            Open
          </th>
          <th scope="col" className={cn(head, "w-[58px] text-right")}>
            Asked
          </th>
        </tr>
      </thead>
      <tbody>
        {tiles.map((t) => (
          <tr key={t.key} className={t.current ? "bg-orbit-panel" : undefined}>
            <th scope="row" className="border-b border-orbit-rule text-left font-normal">
              <Link href={t.href} aria-current={t.current ? "true" : undefined} className="flex min-h-[44px] items-center py-1.5 text-[15px] font-semibold leading-[1.3] text-orbit-ink hover:text-orbit-ink hover:underline hover:underline-offset-4">
                {t.name}
              </Link>
            </th>
            <td className={cell}>{t.people}</td>
            <td className={cell}>{t.open}</td>
            <td className={cell}>{t.asked ?? "Not known"}</td>
          </tr>
        ))}
      </tbody>
      <caption className={cn(small, "caption-bottom pt-2.5 text-left")}>Open is the open notices about it. Asked is how many of those have someone asked or shortlisted.</caption>
    </table>
  );
}

function Key({ k }: { k: FieldView["key"] }) {
  return (
    <section aria-label="Key to the pictures" className="mt-6 max-[720px]:hidden">
      <ul className={cn(small, "flex flex-wrap items-center gap-x-5 gap-y-1.5")}>
        <li className={cn(label, "text-orbit-muted")}>People, at the center</li>
        {k.people.map((m) => (
          <li key={m.mark} className="inline-flex items-center gap-1.5">
            <FieldMarkIcon person={m.mark} />
            {m.word}
          </li>
        ))}
      </ul>
      <ul className={cn(small, "flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-1.5")}>
        <li className={cn(label, "text-orbit-muted")}>Open notices, around them</li>
        {k.notices.map((m) => (
          <li key={m.mark} className="inline-flex items-center gap-1.5">
            <FieldMarkIcon notice={m.mark} />
            {m.word}
          </li>
        ))}
        {k.asked ? (
          <li className="inline-flex items-center gap-1.5">
            <FieldMarkIcon asked />
            Ringed: someone has been asked or shortlisted
          </li>
        ) : null}
      </ul>
      <p className={cn(small, "flex items-center gap-2 pt-2")}>
        How to read this
        <HelpMark about="How to read this">{k.says}</HelpMark>
      </p>
    </section>
  );
}

function Bridge({ bridge: b }: { bridge: BridgeRow }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="border-t border-orbit-line py-5">
      <h2 className="text-balance font-orbit-serif text-[23px] font-[450] leading-[1.25] text-orbit-ink">{b.headline}</h2>
      <p className="max-w-[780px] pt-1.5 text-[15px] leading-[1.5] text-orbit-text">{b.why}</p>
      <div className="flex flex-wrap gap-x-5">
        <button type="button" aria-expanded={open} aria-label={`${open ? "Hide" : "Show"} pairs for ${b.headline}`} onClick={() => setOpen((o) => !o)} className={cn(action, "underline underline-offset-4")}>
          {open ? "Hide the pairs" : "Show the pairs"}
        </button>
        {[b.a, b.b].map((f) => (
          <Link key={f.name} href={f.href} className={action}>
            {f.name}
          </Link>
        ))}
      </div>
      {open ? (
        <>
          <ul className="mt-1 border-t border-orbit-rule">
            {b.pairs.map((p) => (
              <li key={p.key} className="border-b border-orbit-rule pb-2">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <PersonName href={p.a.href}>{p.a.name}</PersonName>
                  <span className={small}>and</span>
                  <PersonName href={p.b.href}>{p.b.name}</PersonName>
                </span>
                <span className="block pt-0.5 text-[14px] text-orbit-text">Both publish on {p.subjects}.</span>
              </li>
            ))}
          </ul>
          {b.more ? <p className={cn(small, "pt-2.5")}>{b.more}</p> : null}
        </>
      ) : null}
    </li>
  );
}
