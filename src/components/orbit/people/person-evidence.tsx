"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadMatchEvidenceAction } from "@/app/actions/orbit-raise-actions";
import { EvidencePanel } from "@/components/orbit/opportunity/evidence-panel";
import { useMatchDecisions } from "@/components/orbit/opportunity/use-match-decisions";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import { heldReadOnly, readOnlyRow } from "@/lib/orbit/opportunity/read-only";
import type { MatchEvidence } from "@/lib/orbit/people/raise-facts";

/** The notice whose evidence is open. */
export type EvidenceOf = { opportunityId: string; title: string; href: string };

/** `again`: it is on show and being read once more, after a decision changed the record. */
type Read = { of: string; state: "loading" } | { of: string; state: "failed"; error: string } | { of: string; state: "ready"; match: MatchEvidence; again: boolean };

type Props = {
  of: EvidenceOf | null;
  personId: string;
  personName: string;
  onClose: () => void;
  /** Why the page holds outreach on this notice. The evidence can then be read, and nothing decided or sent. */
  hold?: string | null;
  /** For a page with a composer of its own. Without it, one opens here in the panel's place. */
  onWrite?: (opportunityId: string, personId: string) => void;
  /** After a decision or its Undo went through, for a page that keeps its own list of people. */
  onChanged?: (opportunityId: string) => void;
};

/**
 * The evidence for one person and one notice, over a page that is not the
 * notice's own: a person's page, and the matches on Today. It is the panel
 * the notice's page opens, with the same decisions: this part only reads
 * what the panel shows when it is opened, and reads it again after a
 * decision, so its buttons follow the record.
 *
 * Writing opens the composer in the panel's place, as it does there.
 */
export function PersonEvidence({ of, personId, personName, onClose, hold = null, onWrite, onChanged }: Props) {
  const router = useRouter();
  const [read, setRead] = useState<Read | null>(null);
  const [composing, setComposing] = useState<WriteRequest | null>(null);
  const openId = of?.opportunityId ?? null;
  // The pair, not only the notice: Today can open one person after another on the same notice.
  const pair = openId ? `${openId}:${personId}` : null;
  const open = useRef(pair);
  open.current = pair;
  // Only the latest read is shown: an answer that arrives after another notice was opened is dropped.
  const turn = useRef(0);

  const ask = useCallback(
    (opportunityId: string) => {
      const mine = ++turn.current;
      setRead((r) => (r?.state === "ready" && r.of === opportunityId ? { ...r, again: true } : { of: opportunityId, state: "loading" }));
      const settle = (next: Read) => (mine === turn.current ? setRead(next) : undefined);
      loadMatchEvidenceAction({ investigatorId: personId, opportunityId })
        .then((res) => settle(res.ok ? { of: opportunityId, state: "ready", match: res.match, again: false } : { of: opportunityId, state: "failed", error: res.error }))
        .catch(() => settle({ of: opportunityId, state: "failed", error: "The evidence could not be read just now." }));
    },
    [personId],
  );

  useEffect(() => {
    if (openId) ask(openId);
    else {
      turn.current += 1;
      setRead(null);
    }
  }, [openId, ask]);

  // An Undo can be pressed after the panel was closed, or with another notice open. Then there is nothing to read again.
  const { pending, shortlist, snooze, setAside, back, recordAnswer, recordOutside, undoOutside } = useMatchDecisions(openId ?? "", (id) => {
    if (open.current === `${id}:${personId}`) ask(id);
    onChanged?.(id);
  });

  const now = read && read.of === openId ? read : null;
  const match = now?.state === "ready" ? now.match : null;

  return (
    <>
      <EvidencePanel
        row={match ? (hold ? readOnlyRow(match.row, heldReadOnly(hold)) : match.row) : null}
        waiting={of && !match ? { heading: `${personName} and ${of.title}`, name: personName, error: now?.state === "failed" ? now.error : null, href: of.href } : null}
        title={match?.title ?? ""}
        noticeUrl={match?.noticeUrl ?? null}
        reasons={match?.reasons ?? []}
        pending={pending || (now?.state === "ready" && now.again)}
        onClose={onClose}
        onShortlist={shortlist}
        onSnooze={snooze}
        onSetAside={setAside}
        onBack={back}
        onWrite={(row) => {
          if (openId && onWrite) onWrite(openId, row.id);
          else if (openId) setComposing({ opportunityId: openId, people: [row.id] });
          onClose();
        }}
        onRecordAnswer={recordAnswer}
        onRecordOutside={recordOutside}
        onUndoOutside={undoOutside}
      />
      <WriteComposer request={composing} onClose={() => setComposing(null)} onSent={() => router.refresh()} />
    </>
  );
}
