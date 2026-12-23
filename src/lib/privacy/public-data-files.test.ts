/**
 * A guard on the two folders whose data files leave the repository as they
 * are: `public/` is served to anyone who asks for the path, and `examples/`
 * is what a newcomer copies. This repository is public, so a CSV or JSON file
 * in either must hold invented people only.
 *
 * The check is deliberately narrow and cheap: a campus address
 * (`name@ucsf.edu`, or any subdomain of it) in such a file fails the suite.
 * It reads the tree, the way `lib/supabase/embeds.test.ts` does, so the file
 * cannot come back unnoticed. A failure names the file and the count, never
 * the address, so a CI log does not repeat what the check exists to keep out.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..");
const GUARDED_DIRS = ["public", "examples"];
const DATA_FILE = /\.(csv|tsv|json|jsonl|ndjson)$/i;

/** Pure. Campus addresses in a text, lower-cased and distinct. Matches `ucsf.edu` and its subdomains, not look-alikes such as `notucsf.edu`. */
function campusAddresses(text: string): string[] {
  const found = text.match(/[a-z0-9._%+-]+@(?:[a-z0-9-]+\.)*ucsf\.edu\b/gi) ?? [];
  return Array.from(new Set(found.map((a) => a.toLowerCase())));
}

function dataFiles(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) dataFiles(p, out);
    else if (DATA_FILE.test(name)) out.push(p);
  }
  return out;
}

describe("campusAddresses", () => {
  it("finds a campus address, whatever its case or subdomain", () => {
    expect(campusAddresses("First,Last,Email\nAda,Example,Ada.Example@UCSF.edu\n")).toEqual(["ada.example@ucsf.edu"]);
    expect(campusAddresses('{"email":"a.example@medicine.ucsf.edu"}')).toEqual(["a.example@medicine.ucsf.edu"]);
  });

  it("counts an address once", () => {
    expect(campusAddresses("a@ucsf.edu; A@ucsf.edu; b@ucsf.edu")).toHaveLength(2);
  });

  it("ignores other domains and a bare mention of the campus", () => {
    expect(campusAddresses("ada@example.org, ada@notucsf.edu, ada@ucsf.education, see ucsf.edu/research")).toEqual([]);
  });
});

describe("data files under public/ and examples/", () => {
  const files = GUARDED_DIRS.flatMap((d) => dataFiles(join(ROOT, d)));

  it("sees the sample files", () => {
    // `examples/` ships sample CSVs; if this finds none, the walk is looking in the wrong place and the next test proves nothing.
    expect(files.length).toBeGreaterThan(0);
  });

  it("hold no campus email address", () => {
    const offenders = files
      .map((f) => ({ file: relative(ROOT, f), count: campusAddresses(readFileSync(f, "utf8")).length }))
      .filter((o) => o.count > 0)
      .map((o) => `${o.file} (${o.count})`);
    expect(offenders, "Real people do not belong in a public data file. Replace them with invented ones, or keep the file outside the repository.").toEqual([]);
  });
});
