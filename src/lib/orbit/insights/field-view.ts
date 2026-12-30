/**
 * The Field (Insights spec, section 5). Pure: records in, a view out. No
 * Supabase, no clock.
 *
 * It shows every field of science in scope: its people at the centre, its
 * open notices around them, nearer as their dates near. Where a field sits
 * on the page means nothing, and the key says so. Everything a picture shows
 * is also a row in a list, so the view works without the pictures.
 *
 * "Rising demand" is not here: it compares two years of notices, and the
 * catalog does not hold two full ones.
 */
import { connectionsHref, ORBIT_ROOT, withCommunity } from "@/lib/orbit/paths";
import { countOf } from "@/lib/orbit/dates";
import { buildBlindSpots, fieldDetail, fieldMapOf, hrefOf, listOf, movingNotices, NOT_READ_IN_FULL, peopleById, quietCaveat, openNotices, slugOf, unaskedFits, UNREAD, Word, type BlindSpot, type BriefingFacts, type FieldDetail } from "@/lib/orbit/insights/briefing";
import { bridgesOf, FIELD_LENS_WORD, FIELD_LENSES, fieldHref, FIT_MARK_WORD, FIT_MARKS, inSentence, noticeMarks, pictureOf, quietFields, quietKnown, REACH_MARK_WORD, REACH_MARKS, runupDays, type FieldFacts, type FieldHere, type FieldLens, type FieldPicture, type FieldRequest, type FitMark, type ReachMark } from "@/lib/orbit/insights/field";
import { BRIDGE_PAIRS_SHOWN, SHARED_SUBJECTS_NAMED } from "@/lib/orbit/insights/rules";

export type FieldTile = { key: string; name: string; href: string; current: boolean; people: number; open: number; /** Notices with someone asked or shortlisted. Null where that could not be read. */ asked: number | null; /** Close fits nobody has asked about, on these notices. Null where that could not be read. */ unasked: number | null; picture: FieldPicture; /** The same in words, for whoever does not see the picture. */ says: string; note: string | null };
export type BridgeRow = {
  key: string;
  headline: string;
  why: string;
  a: { name: string; href: string };
  b: { name: string; href: string };
  pairs: Array<{ key: string; a: { name: string; href: string | null }; b: { name: string; href: string | null }; subjects: string }>;
  more: string | null;
};

export type FieldView = {
  view: "field";
  headline: string;
  /** "26 fields", for the overline. */
  count: string | null;
  lead: string | null;
  unread: string[];
  lenses: Array<{ lens: FieldLens | null; word: string; count: number | null; href: string; current: boolean }>;
  /** What the chosen lens shows, or why it shows nothing. */
  note: string | null;
  tiles: FieldTile[];
  bridges: BridgeRow[];
  chosen: { detail: FieldDetail; line: string; note: string | null; closeHref: string } | null;
  key: { people: Array<{ mark: ReachMark; word: string }>; notices: Array<{ mark: FitMark; word: string }>; asked: boolean; says: string };
  /** People and notices in no field. */
  apart: string[];
  order: string | null;
  blind: BlindSpot[];
};

export const FIELD_HEADLINE = "Where your science meets the funding.";
export const FIELD_KEY_NOTE = "Position has no meaning. Distance from the center is time to the date, up to a year. A notice with no date stands on the outer edge. The dotted ring is the usual run-up for a large application, 30 working days.";
export const FIELD_ORDER = "Fields with the most open notices for each person come first, and those with nobody last. People are listed by name. Nothing here is a score.";
const GENERAL_NOTE = "Laboratory and data work serves every field. People are placed here only where no other field holds their theme.";
const OFF = "This site does not read Atlas, so nobody can be placed in a field.";
/** How far ahead a close fit counts here: the longest period the Briefing offers. */
const UNASKED_MONTHS = 12;

const people = (n: number): string => countOf(n, "person", "people");

/** Pure. "3 people and 14 open notices. 2 notices with someone asked." */
function lineOf(f: FieldHere, asked: number | null, facts: BriefingFacts): string {
  const who = f.people.length ? people(f.people.length) : "Nobody";
  const where = facts.community ? ` in ${facts.community.label}` : "";
  const open = f.notices.length ? countOf(f.notices.length, "open notice") : "no open notice";
  const reached = !f.notices.length || asked == null ? "" : asked ? ` Someone has been asked or shortlisted for ${f.notices.length === 1 ? "it" : asked === f.notices.length ? "all of them" : asked === 1 ? "one of them" : `${asked} of them`}.` : ` Nobody has been asked or shortlisted for ${f.notices.length === 1 ? "it" : "any of them"}.`;
  return `${who}${where} and ${open}.${reached}`;
}

/** Pure. The Field, for one request. */
export function buildField(facts: BriefingFacts, asked: FieldRequest): FieldView {
  const slug = slugOf(facts);
  const map = fieldMapOf(facts);
  const all = map?.fields ?? [];
  const request: FieldRequest = { ...asked, field: all.some((f) => f.key === asked.field) ? asked.field : null };
  const marksOf = noticeMarks(facts, movingNotices(facts));
  const runup = runupDays(facts);

  const fitsKnown = Boolean(facts.notices && facts.standingRead && facts.matching === "ready");
  const unasked = new Map<string, number>();
  if (fitsKnown) for (const fit of unaskedFits(facts, { funder: null, months: UNASKED_MONTHS })) unasked.set(fit.notice.id, (unasked.get(fit.notice.id) ?? 0) + 1);
  const unaskedOf = (f: FieldHere) => (fitsKnown ? f.notices.reduce((n, x) => n + (unasked.get(x.id) ?? 0), 0) : null);
  const askedOf = (f: FieldHere) => (facts.standingRead ? f.notices.filter((n) => marksOf(n.id).asked).length : null);

  const together = facts.together && facts.together !== "off" ? facts.together : null;
  const bridges = map && together ? bridgesOf(map, together, (facts.fields as FieldFacts).labels) : [];
  const under: Record<FieldLens, FieldHere[]> = {
    unasked: all.filter((f) => unaskedOf(f)),
    quiet: map ? quietFields(map) : [],
    bridges: [],
  };
  const count = (lens: FieldLens | null): number | null => {
    if (!map) return null;
    if (!lens) return all.length;
    if (lens === "bridges") return together ? bridges.length : null;
    if (lens === "quiet") return quietKnown(map) ? under.quiet.length : null;
    return fitsKnown && !(facts.cutShort && !under.unasked.length) ? under.unasked.length : null;
  };

  const shown = request.lens ? under[request.lens] : all;
  const tiles = shown.map((f): FieldTile => {
    const reached = askedOf(f);
    return { key: f.key, name: f.name, href: fieldHref({ ...request, field: f.key }, slug), current: f.key === request.field, people: f.people.length, open: f.notices.length, asked: reached, unasked: unaskedOf(f), picture: pictureOf(f, facts, marksOf, runup), says: lineOf(f, reached, facts), note: f.general ? GENERAL_NOTE : null };
  });
  const picked = all.find((f) => f.key === request.field);
  const detail = picked ? fieldDetail(picked, facts) : null;
  const pictures = [...tiles.map((t) => t.picture), ...(detail ? [detail.picture] : [])];

  const unread: string[] = [];
  if (facts.people?.length === 0) unread.push(facts.community?.slug ? UNREAD.nobody : "Nobody is on file yet.");
  if (!facts.people) unread.push(UNREAD.directory);
  if (!facts.notices) unread.push(UNREAD.catalog);
  if (facts.fields === null) unread.push(UNREAD.fields);
  if (facts.fields === "off") unread.push(OFF);
  if (facts.matching !== "ready") unread.push(UNREAD[facts.matching]);
  if (!facts.standingRead) unread.push(UNREAD.standing);
  else if (!facts.messages) unread.push(UNREAD.messages);
  if (facts.cutShort) unread.push(UNREAD.cutShort);
  if (!facts.internal) unread.push(UNREAD.internal);
  if (request.lens === "bridges" && facts.together === null) unread.push(UNREAD.together);

  const foundations = (openNotices(facts) ?? []).filter((n) => n.foundation).length;
  const nothing = { unasked: "No close fit in view is waiting to be asked.", quiet: "No field in view has many people and next to nothing open.", bridges: "No two fields in view share subjects and few papers." };
  const says = {
    unasked: "Fields with a close fit nobody has asked about, on a notice due in the next twelve months.",
    quiet: `Fields with many people and next to nothing open. Read with care. ${quietCaveat(foundations)}`,
    bridges: "Two fields whose people share scientific subjects and few papers. A population or a study method in common does not count. Each pair is one person from each field, and neither works in both. No paper together is a fact about the record. It does not say whether two people have met.",
  };
  const note = !map || !request.lens ? null : count(request.lens) == null ? (request.lens === "quiet" ? "Too many open notices have not been read for their subjects to call any field quiet." : null) : count(request.lens) ? says[request.lens] : nothing[request.lens];

  const apart: string[] = [];
  if (map) {
    const n = map.notices;
    const is = (k: number) => (k === 1 ? "is" : "are");
    if (n.any) apart.push(`${Word(n.any)} open ${n.any === 1 ? "notice leaves" : "notices leave"} the subject to the applicant, so ${n.any === 1 ? "it stands" : "they stand"} in no one field.`);
    if (n.elsewhere) apart.push(`${Word(n.elsewhere)} ${is(n.elsewhere)} about something no field here holds.`);
    if (n.unsettled) apart.push(`${Word(n.unsettled)} could not be settled from the text on file.`);
    if (map.people.unplaced) apart.push(`${Word(map.people.unplaced)} ${map.people.unplaced === 1 ? "investigator has" : "investigators have"} too few recent papers in any one field, or no theme that belongs to one.`);
    if (map.people.notInAtlas) apart.push(`${Word(map.people.notInAtlas)} ${map.people.notInAtlas === 1 ? "investigator is" : "investigators are"} not in Atlas, so nothing says which field ${map.people.notInAtlas === 1 ? "that person works" : "they work"} in.`);
  }

  const by = peopleById(facts);
  const linkOf = (id: string) => (by.get(id)!.page !== false && together?.held.has(id) ? connectionsHref(slug)(id) : hrefOf(by.get(id)!, slug));
  return {
    view: "field",
    headline: map || facts.fields === "off" ? FIELD_HEADLINE : NOT_READ_IN_FULL,
    count: map ? countOf(all.length, "field") : null,
    lead: map ? `${map.people.placed} of ${countOf(facts.people!.length, "investigator")} and ${map.notices.placed} of ${countOf(map.notices.open, "open notice")} are placed in at least one field. NIH parent announcements are not counted.` : null,
    unread,
    lenses: map ? [null, ...FIELD_LENSES].map((lens) => ({ lens, word: lens ? FIELD_LENS_WORD[lens] : "Everything", count: count(lens), href: fieldHref({ lens, field: null }, slug), current: lens === request.lens })) : [],
    note,
    tiles,
    bridges: request.lens === "bridges" ? bridges.map((b) => bridgeRow(b, slug, linkOf)) : [],
    chosen: picked && detail ? { detail, line: lineOf(picked, askedOf(picked), facts), note: picked.general ? GENERAL_NOTE : null, closeHref: fieldHref({ ...request, field: null }, slug) } : null,
    key: {
      people: REACH_MARKS.filter((m) => pictures.some((p) => p.people.some((x) => x.mark === m))).map((mark) => ({ mark, word: REACH_MARK_WORD[mark] })),
      notices: FIT_MARKS.filter((m) => pictures.some((p) => p.notices.some((x) => x.fit === m))).map((mark) => ({ mark, word: FIT_MARK_WORD[mark] })),
      asked: pictures.some((p) => p.notices.some((x) => x.asked)),
      says: FIELD_KEY_NOTE,
    },
    apart,
    order: tiles.length > 1 ? FIELD_ORDER : null,
    blind: buildBlindSpots(facts),
  };
}

function bridgeRow(b: ReturnType<typeof bridgesOf>[number], slug: string | null, linkOf: (id: string) => string | null): BridgeRow {
  const n = b.pairs.length;
  const times = new Map<string, number>();
  for (const p of b.pairs) for (const s of p.subjects) times.set(s, (times.get(s) ?? 0) + 1);
  const common = Array.from(times).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, SHARED_SUBJECTS_NAMED).map(([s]) => s);
  const rows = [...b.pairs].sort((x, y) => x.a.name.localeCompare(y.a.name) || x.b.name.localeCompare(y.b.name));
  const rest = n - BRIDGE_PAIRS_SHOWN;
  return {
    key: `${b.a.key}~${b.b.key}`,
    headline: `${b.a.name}, and ${inSentence(b.b.name)}`,
    why: `${Word(n)} pairs of people share subjects and have no paper together. ${b.papers ? `${Word(b.papers)} ${b.papers === 1 ? "pair has" : "pairs have"} published together.` : "No pair has a paper together on record."} The subjects they share most often: ${listOf(common)}.`,
    a: { name: b.a.name, href: fieldHref({ lens: null, field: b.a.key }, slug) },
    b: { name: b.b.name, href: fieldHref({ lens: null, field: b.b.key }, slug) },
    pairs: rows.slice(0, BRIDGE_PAIRS_SHOWN).map((p) => ({ key: `${p.a.id}~${p.b.id}`, a: { name: p.a.name, href: linkOf(p.a.id) }, b: { name: p.b.name, href: linkOf(p.b.id) }, subjects: p.subjects.slice(0, SHARED_SUBJECTS_NAMED).join(", ") })),
    more: rest > 0 ? `${Word(rest)} more ${rest === 1 ? "pair is" : "pairs are"} on the map of everyone, under Connections.` : null,
  };
}

/** Pure. The map of everyone, which draws every pair. */
export const everyoneHref = (slug: string | null): string => withCommunity(`${ORBIT_ROOT}/landscape?view=connections`, slug);
