/**
 * Invented author lists for fixtures mode: the same for the same papers
 * every time. Some names are the invented colleagues on the fixtures map,
 * most are from nowhere, and a few papers are left unread or made very
 * large so that both notes can be looked at. Most have a first name, as
 * most papers since 2002 give one; a few have initials only, and one is two
 * people under one family name and initial, so each way a name can be
 * written is there to look at. Pure.
 */
import type { PaperAuthors } from "@/lib/orbit/coauthors/model";

const NEAR = ["Duarte I", "Ellis S", "Lindqvist A", "Navarro E", "Sato A", "Vance N"];
const FAR = ["Okafor C", "Brandt L", "Tamura K", "Ríos P", "Haddad R", "Mbeki T", "Novak J", "Castellanos M", "Yilmaz D", "Fontaine G", "Ahn SY", "Petrov V", "Okonkwo B", "Lund H", "Varga Z", "Mercer JT", "Quint O", "Ibarra F", "Solberg K", "Adeyemi F", "Rahman N", "Keller W", "Osei B", "Park J"];

/** The first names the invented papers give. Left out: initials only. */
const GIVEN: Record<string, string | string[]> = {
  "Duarte I": "Inês", "Ellis S": "Simone", "Lindqvist A": "Astrid", "Navarro E": "Elena", "Sato A": "Akira", "Vance N": ["Nora", "Neil"],
  "Okafor C": "Chidi", "Brandt L": "Lena", "Tamura K": "Kenji", "Ríos P": "Pilar", "Haddad R": "Rania", "Mbeki T": "Thabo", "Novak J": "Jana", "Castellanos M": "Marta", "Yilmaz D": "Deniz", "Fontaine G": "Gabrielle",
  "Ahn SY": "Seo-Yeon", "Petrov V": "Viktor", "Okonkwo B": "Blessing", "Varga Z": "Zsófia", "Mercer JT": "J Thomas", "Ibarra F": "Felipe", "Adeyemi F": "Folake", "Rahman N": "Nadia", "Osei B": "Baffour", "Park J": "Jae",
};
const fullOf = (printed: string, i: number): string => {
  const given = GIVEN[printed];
  const one = Array.isArray(given) ? given[i % given.length] : given;
  return one ? `${one} ${printed.replace(/ [A-Z]{1,4}$/, "")}` : "";
};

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
    // An older paper gives initials only.
    out.set(pmid, { authors, count: authors.length, full: i % 9 === 4 ? authors.map(() => "") : authors.map((a) => (a === self ? name.trim() : fullOf(a, i))) });
  });
  return out;
}
