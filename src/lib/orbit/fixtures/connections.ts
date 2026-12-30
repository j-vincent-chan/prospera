/**
 * The Connections maps in fixtures mode. Everything here is invented: no
 * real investigator, paper, award, trial or subject belongs in this file.
 * The repository is public.
 *
 * Thirty-six invented people in four clusters, so the maps have groups,
 * links between groups, a new collaboration, an award with no joint paper,
 * a trial with no joint paper, pairs who share subjects and no paper, two
 * people with no connection at all, and one Atlas knows nothing about.
 * Five of them are the invented directory's own people and have pages;
 * the rest are "people Atlas holds who are not in this office's directory":
 * named on the map, and not linked.
 *
 * Theo Shah is not here: he stands as the person Atlas does not hold.
 */
import type { InputAward, InputPair, InputPaper, InputPerson, InputTrial, NetInput } from "@/lib/orbit/connections/model";
import { FIXTURE_PEOPLE, type FixturePersonKey } from "@/lib/orbit/fixtures/data";

/** The year of the invented results. */
export const FIXTURE_NET_YEAR = 2026;

type Seed = readonly [name: string, cluster: number, communities: string, key?: FixturePersonKey];

/** cluster: 0 T cell regulation, 1 islet biology, 2 cohorts and trials, 3 spatial biology, 4 nobody yet. communities: i ImmunoX, d Diabetes Center. */
const SEEDS: readonly Seed[] = [
  ["Maya Chen", 0, "id", "maya"],
  ["Sana Ellis", 0, "i", "sana"],
  ["Ada Lindqvist", 0, "i"],
  ["Jonah Reyes", 0, "i"],
  ["Noor Vance", 0, "i"],
  ["Kai Okafor", 0, "id"],
  ["Mira Chen", 0, "i"],
  ["Henrik Marchetti", 0, "i"],
  ["Amara Sato", 0, "i"],
  ["Lucia Whitlock", 0, "i"],
  ["Eli Navarro", 1, "d", "eli"],
  ["Lena Brandt", 1, "d"],
  ["Dmitri Eriksen", 1, "d"],
  ["Sofia Abara", 1, "d"],
  ["Kwame Novak", 1, "d"],
  ["Yuki Castellan", 1, "id"],
  ["Elena Bergstrom", 1, "d"],
  ["Mateo Halloran", 1, "d"],
  ["Omar Bell", 2, "d", "omar"],
  ["Inés Duarte", 2, "id", "ines"],
  ["Wei Zhao", 2, "d"],
  ["Priya Anand", 2, "d"],
  ["Hana Petrov", 2, "d"],
  ["Idris Quill", 2, "d"],
  ["Ravi Bell", 2, "d"],
  ["Clara Rasmus", 2, "id"],
  ["Tomas Okoro", 3, "i"],
  ["Arjun Tanaka", 3, "i"],
  ["Freya Underhill", 3, "i"],
  ["Tariq Varga", 3, "i"],
  ["Naomi Yilmaz", 3, "i"],
  ["Luca Zamora", 3, "id"],
  ["Zara Ashdown", 3, "i"],
  ["Emeka Brightwater", 4, "i"],
  ["Greta Corwin", 4, "d"],
  ["Nils Delacroix", 4, "d"],
];

/**
 * The invented people outside the directory's own six: name, department and
 * communities. Insights draws on them (`fixtures/insights.ts`), since six
 * people reach none of its thresholds.
 */
export const fixtureOthers = (): Array<{ id: string; name: string; role: string; communities: string[] }> =>
  SEEDS.flatMap(([name, cluster, communities, key], i) => (key ? [] : [{ id: `00000000-0000-4000-8000-0000000006${String(i + 1).padStart(2, "0")}`, name, role: ROLE[cluster]!, communities: [...(communities.includes("i") ? ["immunox"] : []), ...(communities.includes("d") ? ["diabetes-center"] : [])] }]));

const SUBJECTS: readonly (readonly string[])[] = [
  ["Regulatory T cells", "Immune tolerance", "Immune checkpoints", "Autoimmunity", "T cell memory", "Antigen presentation"],
  ["Islet biology", "Beta cell stress", "Islet repair", "Hormone secretion", "Type 1 diabetes", "Cell survival"],
  ["Longitudinal cohorts", "Risk prediction", "Clinical trials", "Type 1 diabetes", "Pediatric diabetes", "Prevention"],
  ["Spatial biology", "Tissue maps", "Multiplexed imaging", "Tissue injury", "Cell neighbourhoods", "Barrier tissues"],
];
const METHODS: readonly (readonly string[])[] = [["Single-cell sequencing", "Flow cytometry"], ["Islet isolation", "Live imaging"], ["Statistical modelling", "Cohort design"], ["Spatial transcriptomics", "Multiplexed imaging"]];
const ROLE = ["Immunology", "Islet Biology", "Epidemiology", "Pathology", "Medicine"] as const;
const OPENER = ["Mechanisms of", "A single-cell view of", "New models for", "Markers of", "Long-term outcomes in", "A closer look at", "Signals that shape", "Rethinking"] as const;
/** A second half, so two invented papers of one pair seldom share a title. */
const CLOSER = ["", " in mice", " in people", " across tissues", " over time", " in early disease", " after treatment"] as const;
/** A subject as it reads mid-sentence: "Islet repair" loses its capital, "T cell memory" keeps it. */
const midSentence = (subject: string): string => (/^[A-Z][a-z]/.test(subject) ? subject[0]!.toLowerCase() + subject.slice(1) : subject);

const rng = (seed: number) => {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const at = (name: string): number => SEEDS.findIndex((s) => s[0] === name);
const idOf = (i: number): string => `fixture-atlas-${String(i + 1).padStart(2, "0")}`;

/** [a, b, papers together]: links between clusters, and the heavier ones inside. Everyone else in a cluster is joined to its first person and to a neighbour. */
const LINKS: ReadonlyArray<readonly [string, string, number]> = [
  ["Maya Chen", "Eli Navarro", 6],
  ["Maya Chen", "Inés Duarte", 9],
  ["Maya Chen", "Sana Ellis", 11],
  ["Maya Chen", "Ada Lindqvist", 7],
  ["Sana Ellis", "Tomas Okoro", 7],
  ["Sana Ellis", "Jonah Reyes", 5],
  ["Kai Okafor", "Lena Brandt", 2],
  ["Eli Navarro", "Inés Duarte", 2],
  ["Eli Navarro", "Lena Brandt", 12],
  ["Eli Navarro", "Dmitri Eriksen", 8],
  ["Omar Bell", "Inés Duarte", 3],
  ["Omar Bell", "Priya Anand", 11],
  ["Omar Bell", "Wei Zhao", 6],
  ["Inés Duarte", "Wei Zhao", 5],
  ["Yuki Castellan", "Luca Zamora", 3],
  ["Tomas Okoro", "Arjun Tanaka", 9],
  ["Tomas Okoro", "Freya Underhill", 4],
  ["Clara Rasmus", "Kai Okafor", 1],
];
/** Pairs whose first paper together is recent: the "new collaborations". */
const NEW: ReadonlyArray<readonly [string, string, number]> = [
  ["Noor Vance", "Yuki Castellan", 2],
  ["Hana Petrov", "Zara Ashdown", 1],
  ["Mira Chen", "Henrik Marchetti", 3],
];
/** Papers three people wrote together. */
const TRIOS: ReadonlyArray<readonly [string, string, string, number]> = [
  ["Maya Chen", "Sana Ellis", "Ada Lindqvist", 3],
  ["Eli Navarro", "Lena Brandt", "Sofia Abara", 2],
  ["Omar Bell", "Priya Anand", "Idris Quill", 2],
];
/** Shared subjects with no joint paper: [a, b, [subject, a's papers, b's papers]...]. */
const SHARED: ReadonlyArray<readonly [string, string, ReadonlyArray<readonly [string, number, number]>]> = [
  ["Maya Chen", "Omar Bell", [["Type 1 diabetes", 6, 9], ["Immune tolerance", 8, 3]]],
  ["Sana Ellis", "Lena Brandt", [["Tissue injury", 5, 4], ["Cell survival", 3, 6]]],
  ["Eli Navarro", "Arjun Tanaka", [["Tissue maps", 3, 7], ["Islet repair", 9, 3], ["Cell neighbourhoods", 3, 5]]],
  ["Inés Duarte", "Noor Vance", [["Regulatory T cells", 4, 6], ["Clinical trials", 7, 3], ["Autoimmunity", 5, 5], ["Immune checkpoints", 3, 4]]],
  ["Priya Anand", "Dmitri Eriksen", [["Type 1 diabetes", 8, 5], ["Prevention", 4, 3]]],
  ["Freya Underhill", "Kwame Novak", [["Multiplexed imaging", 6, 3], ["Islet biology", 3, 8]]],
  ["Emeka Brightwater", "Maya Chen", [["Regulatory T cells", 4, 12], ["Antigen presentation", 3, 5]]],
  ["Greta Corwin", "Omar Bell", [["Risk prediction", 3, 10], ["Longitudinal cohorts", 4, 9]]],
  ["Jonah Reyes", "Tariq Varga", [["Barrier tissues", 4, 5], ["T cell memory", 6, 3]]],
];
/** NIH projects: [core, title, first year, last year, [person, leads it]...]. A P30 is a centre grant: listed, and joins nobody. */
const AWARDS: ReadonlyArray<readonly [string, string, number, number, ReadonlyArray<readonly [string, boolean]>]> = [
  ["R01AI990001", "Invented study of regulatory T cells in early diabetes", 2022, 2025, [["Maya Chen", true], ["Inés Duarte", true]]],
  ["R01DK990003", "Invented imaging of islets in children at risk", 2024, 2026, [["Omar Bell", true], ["Tomas Okoro", true]]],
  ["U01DK990002", "Invented consortium on islet recovery", 2021, 2026, [["Eli Navarro", true], ["Lena Brandt", false]]],
  ["P30DK990004", "Invented diabetes research centre", 2019, 2026, [["Eli Navarro", true], ["Omar Bell", true], ["Inés Duarte", true]]],
];
/** Clinical trials: [NCT id, title, start, people]. */
const TRIALS: ReadonlyArray<readonly [string, string, string, readonly string[]]> = [
  ["NCT09900001", "Invented early trial of engineered regulatory cells", "2024-03-01", ["Inés Duarte", "Wei Zhao"]],
  ["NCT09900002", "Invented trial of a tolerance-inducing treatment", "2025-06-01", ["Inés Duarte", "Sana Ellis"]],
];

type Built = { people: InputPerson[]; pairs: InputPair[]; communities: string[][] };
let built: Built | null = null;

function build(): Built {
  const n = SEEDS.length;
  const papers: InputPaper[][] = SEEDS.map(() => []);
  const together = new Map<string, number>();
  const pairKey = (a: number, b: number) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const random = rng(20261225);
  let serial = 0;

  /** One invented paper by two or three of the people, with the same PubMed id on each one's list. */
  const write = (who: number[], year: number) => {
    serial += 1;
    const pmid = String(90000000 + serial);
    const cluster = SEEDS[who[0]!]![1];
    const subject = (SUBJECTS[cluster] ?? SUBJECTS[0]!)[serial % 6]!;
    const title = `${OPENER[serial % OPENER.length]} ${midSentence(subject)}${CLOSER[Math.floor(serial / 3) % CLOSER.length]}`;
    const authors = who.length + Math.floor(random() * 12);
    who.forEach((i, k) => {
      // The first person named here is often the senior author; the second sometimes the first author.
      const led = k === 0 ? random() < 0.6 : k === 1 ? random() < 0.35 : false;
      papers[i]!.push({ pmid, year, authors, led, title, with: who.filter((j) => j !== i).map(idOf) });
    });
    for (let x = 0; x < who.length; x++) for (let y = x + 1; y < who.length; y++) together.set(pairKey(who[x]!, who[y]!), (together.get(pairKey(who[x]!, who[y]!)) ?? 0) + 1);
  };
  const spread = (a: number, b: number, count: number, from: number) => {
    for (let k = 0; k < count; k++) write([a, b], Math.min(FIXTURE_NET_YEAR, from + Math.floor(((FIXTURE_NET_YEAR - from + 1) * (k + random())) / count)));
  };

  const linked = new Set<string>();
  for (const [a, b, count] of LINKS) {
    spread(at(a), at(b), count, 2011 + Math.floor(random() * 6));
    linked.add(pairKey(at(a), at(b)));
  }
  for (const [a, b, count] of NEW) {
    spread(at(a), at(b), count, FIXTURE_NET_YEAR - 1);
    linked.add(pairKey(at(a), at(b)));
  }
  for (const [a, b, c, count] of TRIOS) for (let k = 0; k < count; k++) write([at(a), at(b), at(c)], 2016 + ((k * 4 + serial) % 10));
  // Inside each cluster everyone has written with its first person, and with the person listed after them.
  for (let cluster = 0; cluster < 4; cluster++) {
    const members = SEEDS.map((s, i) => (s[1] === cluster ? i : -1)).filter((i) => i >= 0);
    members.forEach((i, k) => {
      if (k === 0) return;
      if (!linked.has(pairKey(members[0]!, i))) spread(members[0]!, i, 1 + Math.floor(random() * 4), 2012 + Math.floor(random() * 8));
      const next = members[k + 1];
      if (next != null && k % 2 === 1 && !linked.has(pairKey(i, next))) spread(i, next, 1 + Math.floor(random() * 2), 2015 + Math.floor(random() * 8));
    });
  }

  const awards: InputAward[][] = SEEDS.map(() => []);
  for (const [core, title, first, last, holders] of AWARDS) {
    const fiscalYears = Array.from({ length: last - first + 1 }, (_, k) => first + k);
    for (const [name, lead] of holders) awards[at(name)]!.push({ cores: [core], fiscalYears, yearsText: `${first}–${last}`, lastYear: last, lead, title });
  }
  const trials: InputTrial[][] = SEEDS.map(() => []);
  for (const [nct, title, start, names] of TRIALS) for (const name of names) trials[at(name)]!.push({ nct, title, start });

  const subjectsOf = (i: number): string[] => {
    const cluster = SEEDS[i]![1];
    if (SEEDS[i]![0] === "Nils Delacroix") return [];
    const own = SUBJECTS[cluster === 4 ? (i % 2 === 0 ? 2 : 0) : cluster]!;
    const out = [own[i % 6]!, own[(i + 1) % 6]!, own[(i + 3) % 6]!];
    // A few people publish across two fields, as people do.
    if (i % 5 === 0 && cluster < 4) out.push(SUBJECTS[(cluster + 1) % 4]![i % 6]!);
    return Array.from(new Set(out));
  };

  const people: InputPerson[] = SEEDS.map(([name, cluster, , key], i) => ({
    id: idOf(i),
    name,
    investigatorId: key ? (FIXTURE_PEOPLE.find((p) => p.key === key)?.id ?? null) : null,
    role: `${i % 3 === 0 ? "Professor" : i % 3 === 1 ? "Associate Professor" : "Assistant Professor"} of ${ROLE[cluster]}`,
    papers: papers[i]!,
    nihProfile: cluster === 4 ? "none" : i % 7 === 3 ? "derived" : "confirmed",
    awards: awards[i]!,
    trials: trials[i]!,
    subjects: subjectsOf(i),
    methods: cluster < 4 ? [...METHODS[cluster]!] : [],
  }));

  const shared = new Map<string, InputPair["shared"]>();
  for (const [a, b, subjects] of SHARED) {
    const [i, j] = [at(a), at(b)];
    shared.set(pairKey(i, j), subjects.map(([subject, x, y]) => (i < j ? { subject, a: x, b: y } : { subject, a: y, b: x })));
  }
  const pairs: InputPair[] = [];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const mine = new Set(people[i]!.subjects);
      const both = people[j]!.subjects.filter((s) => mine.has(s)).length;
      const either = mine.size + people[j]!.subjects.length - both;
      const sim = either ? Math.round((100 * both) / either) : 0;
      const co = together.get(pairKey(i, j)) ?? 0;
      const st = shared.get(pairKey(i, j)) ?? [];
      if (co || sim || st.length) pairs.push({ a: idOf(i), b: idOf(j), co, sim, shared: co ? [] : st });
    }

  const communities = SEEDS.map(([, , where]) => [...(where.includes("i") ? ["immunox"] : []), ...(where.includes("d") ? ["diabetes-center"] : [])]);
  return { people, pairs, communities };
}

const world = (): Built => (built ??= build());

/** The invented network, as the arithmetic reads it. */
export function fixtureNetInput(): NetInput {
  const { people, pairs } = world();
  return { resultsYear: FIXTURE_NET_YEAR, people, pairs };
}

/** The slugs of the invented communities each person on the map belongs to, by their Atlas id. */
export function fixtureNetCommunities(): Map<string, string[]> {
  const { people, communities } = world();
  return new Map(people.map((p, i) => [p.id, communities[i]!]));
}

/** The Atlas id of one of the invented directory's people; null for the one Atlas does not hold. */
export function fixtureAtlasId(investigatorId: string): string | null {
  return world().people.find((p) => p.investigatorId === investigatorId)?.id ?? null;
}

/**
 * What the copy would hold about one invented pair: the papers both are on,
 * and Atlas's row for the two. In the shape the evidence is built from
 * (`lib/orbit/connections/pair.ts`).
 */
export function fixturePairRows(a: string, b: string) {
  const { people, pairs } = world();
  const [pa, pb] = [people.find((p) => p.id === a), people.find((p) => p.id === b)];
  if (!pa || !pb) return null;
  const joint = pa.papers.filter((p) => p.with.includes(b));
  const row = (who: InputPerson) => (p: InputPaper) => ({ person_id: who.id, pmid: p.pmid, title: p.title, year: p.year, author_role: p.led ? ("first" as const) : ("middle" as const), is_correction_notice: false, retracted: false });
  const pair = pairs.find((q) => (q.a === a && q.b === b) || (q.a === b && q.b === a));
  const flip = pair ? pair.a !== a : false;
  const mine = new Set(pa.subjects);
  const theirs = new Set(pb.subjects);
  const examples = (who: InputPerson) => who.papers.slice(0, 2).map((p) => p.pmid);
  return {
    connection: {
      person_id_a: a,
      person_id_b: b,
      shared_subjects: pa.subjects.filter((s) => theirs.has(s)),
      a_brings: pa.subjects.filter((s) => !theirs.has(s)),
      b_brings: pb.subjects.filter((s) => !mine.has(s)),
      a_methods: pa.methods.filter((m) => !pb.methods.includes(m)),
      b_methods: pb.methods.filter((m) => !pa.methods.includes(m)),
      a_example_pmids: examples(pa),
      b_example_pmids: examples(pb),
      suggested: Boolean(pair?.shared.length),
      suggested_subjects: (pair?.shared ?? []).map((s) => ({ subject: s.subject, a_papers: flip ? s.b : s.a, b_papers: flip ? s.a : s.b })),
      suggested_a_pmids: pair?.shared.length ? examples(pa) : [],
      suggested_b_pmids: pair?.shared.length ? examples(pb) : [],
    },
    shared: joint.map((p) => ({ pmid: p.pmid, through_group: false })),
    papers: [...pa.papers.map(row(pa)), ...pb.papers.map(row(pb))],
  };
}
