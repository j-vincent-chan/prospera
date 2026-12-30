"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { loadMatchEvidenceAction } from "@/app/actions/orbit-raise-actions";
import { EvidencePanel } from "@/components/orbit/opportunity/evidence-panel";
import { useMatchDecisions } from "@/components/orbit/opportunity/use-match-decisions";
import { WriteComposer, type WriteRequest } from "@/components/orbit/write/composer";
import type { MatchEvidence } from "@/lib/orbit/people/raise-facts";

/** The notice whose evidence is open over a person's page. */
export type EvidenceOf = { opportunityId: string; title: string; href: string };

/** `again`: it is on show and being read once more, after a decision changed the record. */
type Read = { of: string; state: "loading" } | { of: string; state: "failed"; error: string } | { of: string; state: "ready"; match: MatchEvidence; again: boolean };

/**
 * The evidence for one person and one notice, over the person's own page. It
 * is the panel the notice's page opens, with the same decisions: this part
 * only reads what the panel shows when it is opened, and reads it again after
 * a decision, so its buttons follow the record.
 *
 * Writing opens the composer in the panel's place, as it does there.
 */
export function PersonEvidence({ of, personId, personName, onClose }: { of: EvidenceOf | null; personId: string; personName: string; onClose: () => void }) {
  const router = useRouter();
  const [read, setRead] = useState<Read | null>(null);
  const [composing, setComposing] = useState<WriteRequest | null>(null);
  const openId = of?.opportunityId ?? null;
  const open = useRef(openId);
  open.current = openId;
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
  const { pending, shortlist, snooze, setAside, back, recordAnswer } = useMatchDecisions(openId ?? "", (id) => (open.current === id ? ask(id) : undefined));

  const now = read && read.of === openId ? read : null;
  const match = now?.state === "ready" ? now.match : null;

  return (
    <>
      <EvidencePanel
        row={match?.row ?? null}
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
          if (openId) setComposing({ opportunityId: openId, people: [row.id] });
          onClose();
        }}
        onRecordAnswer={recordAnswer}
      />
      <WriteComposer request={composing} onClose={() => setComposing(null)} onSent={() => router.refresh()} />
    </>
  );
}
