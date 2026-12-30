"use client";

import { useState } from "react";
import { notMyLinkAction } from "@/app/actions/orbit-investigator-actions";
import { useMeKey } from "@/components/orbit/investigator/me-key";
import { button, primary } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import { OrbitPanel } from "@/components/orbit/orbit-panel";

/** Whose pages a personal link opened, and the office that made it. */
export type MePerson = { name: string; office: string };

/** "This isn't me", on a personal link: said first, then withdrawn on a second press. The page under it then shows that the link opens nothing. */
export function NotMePanel({ open, onClose, person }: { open: boolean; onClose: () => void; person: MePerson }) {
  const token = useMeKey();
  const { pending, write } = useOrbitWrite();
  return (
    <OrbitPanel open={open} onClose={onClose} label="This isn’t me">
      <h2 className="font-orbit-serif text-orbit-h2 font-[450] text-orbit-ink">These pages are {person.name}’s.</h2>
      <p className="text-orbit-text">If that is not you, withdraw the link. It stops working for everyone who has it, and {person.office} is told.</p>
      <div className="flex flex-wrap gap-2.5 pt-1">
        {/* First, so that it is what the panel opens on: withdrawing cannot be undone. */}
        <button type="button" className={button} onClick={onClose}>
          Cancel
        </button>
        <button type="button" className={primary} disabled={pending} onClick={() => write(() => notMyLinkAction({ token }), () => (onClose(), { message: "The link is withdrawn." }))}>
          Withdraw this link
        </button>
      </div>
    </OrbitPanel>
  );
}

/** The same from the foot of a page. */
export function NotMeButton({ person, className }: { person: MePerson; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)} className={className}>
        Not {person.name}? This isn’t me
      </button>
      <NotMePanel open={open} onClose={() => setOpen(false)} person={person} />
    </>
  );
}
