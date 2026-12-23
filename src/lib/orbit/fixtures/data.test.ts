import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURE_COMMUNITIES, FIXTURE_MATCHES, FIXTURE_NOTICES, FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { orbitState } from "@/lib/orbit/state";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("the invented world", () => {
  it("holds the prototype's six people and nobody else", () => {
    expect(FIXTURE_PEOPLE.map((p) => p.name)).toEqual(["Maya Chen", "Eli Navarro", "Sana Ellis", "Omar Bell", "Inés Duarte", "Theo Shah"]);
  });

  it("carries no email address of any kind", () => {
    const source = readFileSync(join(__dirname, "data.ts"), "utf8");
    expect(source).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i);
  });

  it("gives everything a distinct id shaped like a live one", () => {
    const ids = [...FIXTURE_PEOPLE, ...FIXTURE_NOTICES, ...FIXTURE_COMMUNITIES].map((x) => x.id);
    for (const id of ids) expect(id).toMatch(UUID);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("puts each person in communities that exist", () => {
    const slugs = new Set(FIXTURE_COMMUNITIES.map((c) => c.slug));
    for (const p of FIXTURE_PEOPLE) {
      expect(p.communities.length, p.name).toBeGreaterThan(0);
      for (const c of p.communities) expect(slugs.has(c), `${p.name} · ${c}`).toBe(true);
    }
  });

  it("assesses each pair once, between a person and a notice that exist", () => {
    const people = new Set(FIXTURE_PEOPLE.map((p) => p.id));
    const notices = new Set(FIXTURE_NOTICES.map((n) => n.id));
    const pairs = FIXTURE_MATCHES.map((m) => `${m.noticeId}:${m.personId}`);
    expect(new Set(pairs).size).toBe(pairs.length);
    for (const m of FIXTURE_MATCHES) {
      expect(people.has(m.personId)).toBe(true);
      expect(notices.has(m.noticeId)).toBe(true);
    }
  });
});

describe("where the invented matches stand", () => {
  const stateOf = (notice: string, person: string, includeLeads = false) => {
    const m = FIXTURE_MATCHES.find((x) => x.noticeKey === notice && x.personKey === person);
    return m ? orbitState(m.records, { today: FIXTURE_TODAY, includeLeads }) : "no record";
  };

  it("has two people waiting on the office and two the office is waiting on", () => {
    expect(stateOf("early", "sana")).toBe("interested");
    expect(stateOf("spatial", "theo")).toBe("question");
    expect(stateOf("cohort", "omar")).toBe("asked");
    expect(stateOf("tolerance", "maya")).toBe("asked");
  });

  it("leaves a close fit or one worth checking that nobody has touched as new", () => {
    expect(stateOf("tolerance", "theo")).toBe("new");
    expect(stateOf("repair", "eli")).toBe("new");
    expect(stateOf("therapy", "ines")).toBe("new");
  });

  it("keeps a possible lead out unless leads are turned on", () => {
    expect(stateOf("memory", "eli")).toBeNull();
    expect(stateOf("memory", "eli", true)).toBe("new");
  });

  it("gives a Poor result no state, and an unassessed pair no record", () => {
    expect(stateOf("cohort", "maya")).toBeNull();
    expect(stateOf("pilot", "maya")).toBe("no record");
    expect(stateOf("rural", "omar")).toBe("no record");
  });

  it("counts what the prototype's opening day shows", () => {
    const states = FIXTURE_MATCHES.map((m) => orbitState(m.records, { today: FIXTURE_TODAY, includeLeads: false }));
    const count = (s: string) => states.filter((x) => x === s).length;
    expect({ interested: count("interested"), question: count("question"), asked: count("asked"), shortlisted: count("shortlisted"), new: count("new"), snoozed: count("snoozed"), setAside: count("set_aside") }).toEqual({ interested: 1, question: 1, asked: 2, shortlisted: 1, new: 9, snoozed: 1, setAside: 1 });
  });
});
