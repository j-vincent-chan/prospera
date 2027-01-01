"use client";

import { useState } from "react";
import { useLooking, useMeKey } from "@/components/orbit/investigator/me-key";
import { button, overline } from "@/components/orbit/opportunity/styles";
import { OrbitPanel } from "@/components/orbit/orbit-panel";
import { OWN_ACCOUNT } from "@/lib/orbit/links/paths";
import { cn } from "@/lib/utils/cn";

/**
 * Who sees what, in one place (investigator plan, step 1). Every line is a
 * promise the code keeps, and most have a test: `private-boundary.test.ts`.
 * Change a line here only together with what it describes.
 */
const PARTS: ReadonlyArray<{ heading: string; tone: string; lines: readonly string[] }> = [
  {
    heading: "Only you",
    tone: "text-orbit-mint",
    lines: [
      "Your answer to something Prospera found, when “Tell” your office is turned off beside it. Your reason, either way.",
      "What you mark as outside your work.",
      "What you search for. It is not kept, unless you save a search or ask Prospera to keep looking.",
      "Your saved searches, and the emails Prospera sends you about them.",
      "Directions you have not shared.",
      "Weeks you mark as away, and your answers to the checks on an opportunity.",
      "The day you ask to have something back, unless a person sent it to you.",
    ],
  },
  {
    heading: "Your research development office",
    tone: "text-orbit-blue",
    lines: [
      "Every answer to something a person there sent you, with your reason. With “Not now”, also the day you want it back, if you choose one.",
      "Your answer to something Prospera found, while “Tell” your office is on beside it. It is on unless you turn it off. “Not now” and “Not for me” answers you gave before this could be chosen stay with you.",
      "“I’m interested” on something you found by searching.",
      "What you bookmark.",
      "A photo you put up of yourself. It is the picture the office sees beside your name.",
      "Later changes of answer on something you found by searching and said you were interested in.",
      "Messages you write there, and the checklist you share on a pursuit. Everyone in the office can read them.",
      "Directions you choose to share, and how often you want the brief.",
    ],
  },
  {
    heading: "What the office has that you do not see here",
    tone: "text-orbit-muted",
    lines: ["Its own view of how closely an opportunity fits your published record. Here you see which of your records it was connected with, not that view."],
  },
];

/** Only where a person can correct their record: a correction goes one step further than the office. */
const CORRECTIONS: (typeof PARTS)[number] = {
  heading: "Your office and the Atlas team",
  tone: "text-orbit-blue",
  lines: ["Corrections you make to your record. The Atlas team keeps the shared record Prospera reads from."],
};

export function WhoSeesPanel({ open, onClose, record }: { open: boolean; onClose: () => void; /** They can correct their record here. */ record: boolean }) {
  const looking = useLooking();
  const byLink = useMeKey() !== OWN_ACCOUNT && !looking;
  const parts = record ? [...PARTS.slice(0, 2), CORRECTIONS, ...PARTS.slice(2)] : PARTS;
  return (
    <OrbitPanel open={open} onClose={onClose} label="Who sees what">
      <p className={cn(overline, "text-orbit-blue")}>Privacy</p>
      <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">Who sees what</h2>
      <p className="text-orbit-text">Opening a page tells no one. Something is shared only when you press a button that says so.</p>
      {byLink ? <p className="text-orbit-text">You opened these pages from a personal link. Anyone who has the link can see them, answer and write as you until it runs out or is withdrawn, so do not pass it on.</p> : null}
      {parts.map((p) => (
        <section key={p.heading} className="border-t border-orbit-rule pt-4">
          <h3 className={cn(overline, p.tone)}>{p.heading}</h3>
          <ul className="mt-2 flex flex-col gap-2 text-[15px] text-orbit-text">
            {p.lines.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </section>
      ))}
      <p className="pt-1">
        <button type="button" onClick={onClose} className={button}>
          Close
        </button>
      </p>
    </OrbitPanel>
  );
}

/** A quiet control that opens the panel from inside a page. */
export function WhoSeesButton({ record, className }: { record: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={className}>
        Who sees what
      </button>
      <WhoSeesPanel open={open} onClose={() => setOpen(false)} record={record} />
    </>
  );
}
