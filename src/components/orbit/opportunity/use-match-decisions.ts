"use client";

import { bringBackMatchAction, setAsideMatchAction, shortlistMatchAction, snoozeMatchAction, undoShortlistMatchAction } from "@/app/actions/orbit-match-actions";
import { recordAnswerAction, recordContactedOutsideAction, undoContactedOutsideOrbitAction } from "@/app/actions/orbit-write-actions";
import { ANSWER_WORD, type AnswerKind } from "@/components/orbit/opportunity/answers";
import { dayWord } from "@/components/orbit/opportunity/styles";
import { useOrbitWrite } from "@/components/orbit/opportunity/use-orbit-write";
import type { PersonRow, SetAsideReason } from "@/lib/orbit/opportunity/model";
import type { OutsideWay } from "@/lib/outreach/outside-contact";

/** What the form for a contact made outside Prospera hands over. */
export type OutsideContact = { how: OutsideWay; /** YYYY-MM-DD. */ on: string; note: string };

/**
 * What the evidence panel can record about one person and one notice, with
 * the words said afterwards and the way back. The notice's page and a
 * person's page open the same panel, so both take its decisions from here.
 *
 * `back` is the way back from any decision. From a shortlist it is "Undo
 * shortlist", which also takes back a place made in Outreach; from a snooze
 * or a set-aside it is "Back to New". The row says which (`decide.back`).
 *
 * `onDone` runs after each write that went through, an Undo included. The
 * notice's page needs none: it is asked for again as a whole. A person's page
 * reads the panel by itself, so it has to read it again.
 */
export function useMatchDecisions(opportunityId: string, onDone?: (opportunityId: string) => void) {
  const { pending, write } = useOrbitWrite();
  const pair = (row: PersonRow) => ({ opportunityId, investigatorId: row.id });
  const done = () => onDone?.(opportunityId);

  const unshortlist = (row: PersonRow) => write(() => undoShortlistMatchAction(pair(row)), () => (done(), { message: `${row.name} is no longer shortlisted. Nothing had been sent.` }));
  const bringBack = (row: PersonRow) => write(() => bringBackMatchAction(pair(row)), () => (done(), { message: `${row.name} is back under New.` }));
  const back = (row: PersonRow) => (row.evidence.decide.back === "Undo shortlist" ? unshortlist(row) : bringBack(row));
  const shortlist = (row: PersonRow) => write(() => shortlistMatchAction({ ...pair(row), label: row.label }), () => (done(), { message: `Shortlisted ${row.name}. Nothing has been sent.`, undo: () => unshortlist(row) }));
  const snooze = (row: PersonRow) =>
    write(
      () => snoozeMatchAction({ ...pair(row), label: row.label }),
      (r) => (done(), { message: r.resurfaceOn ? `Snoozed ${row.name}. It comes back ${dayWord(r.resurfaceOn)}.` : `Snoozed ${row.name}, until someone brings it back.`, undo: () => bringBack(row) }),
    );
  const setAside = (row: PersonRow, reason: SetAsideReason) => write(() => setAsideMatchAction({ ...pair(row), reason: reason.id, label: row.label }), () => (done(), { message: `Set aside ${row.name}: ${reason.label.toLowerCase()}.`, undo: () => bringBack(row) }));
  const recordAnswer = (row: PersonRow, answer: AnswerKind, note: string) => write(() => recordAnswerAction({ ...pair(row), answer, note: note.trim() || null }), () => (done(), { message: `Recorded for ${row.name}: ${ANSWER_WORD[answer].toLowerCase()}.` }));

  const undoOutside = (row: PersonRow) => write(() => undoContactedOutsideOrbitAction(pair(row)), () => (done(), { message: `${row.name} is shortlisted again, with nothing sent.` }));
  const recordOutside = (row: PersonRow, contact: OutsideContact) =>
    write(
      () => recordContactedOutsideAction({ ...pair(row), how: contact.how, on: contact.on, note: contact.note.trim() || null }),
      () => (done(), { message: `Recorded: you contacted ${row.name} outside Prospera. Nothing was sent.`, undo: () => undoOutside(row) }),
    );

  return { pending, write, back, shortlist, snooze, setAside, recordAnswer, recordOutside, undoOutside };
}
