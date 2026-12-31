/**
 * Invented grant acknowledgements for fixtures mode: the same for the same
 * papers every time. Papers in the first theme mostly name the invented
 * R01, a few in the second do too, every third paper names the shared
 * center, and some papers are left unread. Pure.
 */
export function fixturePaperGrants(pmids: readonly string[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const pmid of pmids) {
    const m = pmid.match(/-(\d+)-(\d+)$/);
    if (!m) continue;
    const theme = Number(m[1]);
    const n = Number(m[2]);
    if (n % 11 === 10) continue; // not read yet
    const grants: string[] = [];
    if ((theme === 0 && n % 2 === 0) || (theme === 1 && n % 5 === 0)) grants.push("R01 XX923001");
    if (n % 3 === 0) grants.push("P30 XX922101");
    out.set(pmid, grants);
  }
  return out;
}
