/**
 * Invented author lists for fixtures mode: the same for the same papers
 * every time. Some names are the invented colleagues on the fixtures map,
 * most are from nowhere, and a few papers are left unread or made very
 * large so that both notes can be looked at. Pure.
 */
import type { PaperAuthors } from "@/lib/orbit/coauthors/model";

const NEAR = ["Duarte I", "Ellis S", "Lindqvist A", "Navarro E", "Sato A", "Vance N"];
const FAR = ["Okafor C", "Brandt L", "Tamura K", "Ríos P", "Haddad R", "Mbeki T", "Novak J", "Castellanos M", "Yilmaz D", "Fontaine G", "Ahn SY", "Petrov V", "Okonkwo B", "Lund H", "Varga Z", "Mercer JT", "Quint O", "Ibarra F", "Solberg K", "Adeyemi F", "Rahman N", "Keller W", "Osei B", "Park J"];

export function fixturePaperAuthors(name: string, pmids: readonly string[]): Map<string, PaperAuthors> {
  const words = name.trim().split(/\s+/);
  const self = `${words[words.length - 1] ?? "Chen"} ${(words[0] ?? "M").charAt(0).toUpperCase()}`;
  const out = new Map<string, PaperAuthors>();
  pmids.forEach((pmid, i) => {
    if (i % 17 === 11) return; // not read yet
    if (i % 29 === 7) return void out.set(pmid, { authors: [], count: 412 }); // a study group's paper
    const near = NEAR.filter((_, k) => (i + k) % (k + 2) === 0);
    const far = FAR.filter((_, k) => (i * 7 + k * 3) % 11 < 2 + (k % 3 === 0 ? 1 : 0)).slice(0, 5);
    const others = [...near, ...far];
    const at = i % 3 === 0 ? 0 : i % 3 === 1 ? others.length : Math.min(1, others.length);
    const authors = [...others.slice(0, at), self, ...others.slice(at)];
    out.set(pmid, { authors, count: authors.length });
  });
  return out;
}
