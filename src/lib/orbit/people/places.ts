/**
 * Where a theme's papers are about (owner's request, 2026-12-30). Pure.
 *
 * Atlas names a theme for what its papers study, and names it for a place only
 * as a last resort. So the places are listed under each theme instead: "Places:
 * Nigeria (9 papers), Kenya (5), Uganda (4)". A person who works in Uganda,
 * Tanzania and Zambia then shows all three, however their papers are grouped.
 *
 * A paper is about a place when PubMed has given it that place as a subject
 * heading. A paper PubMed has not indexed yet has no headings, so a place is
 * read from its title when the title names one.
 *
 * The list is the National Library of Medicine's 415 geographical headings
 * (MeSH, https://id.nlm.nih.gov/mesh/, read 2026-12-30), written the way
 * Atlas writes a subject: "Eastern Africa", not "Africa, Eastern". Atlas
 * keeps the same list for its own naming rule (`atlas_v2/places.py`). Read
 * both again when a new year of MeSH comes out.
 *
 * Nothing here measures fit.
 */

const NAMES = [
  "Afghanistan|Africa|Africa South of the Sahara|Alabama|Alaska|Albania|Alberta|Algeria|Amazonia|American Samoa|Americas|Ancient Egypt|Ancient Greece|",
  "Ancient Lands|Andorra|Angola|Antarctic Regions|Antigua and Barbuda|Appalachian Region|Arabia|Arctic Regions|Argentina|Arizona|Arkansas|Armenia|Aruba|",
  "Asia|Atlantic Islands|Atlantic Ocean|Australasia|Australia|Australian Capital Territory|Austria|Austria-Hungary|Azerbaijan|Azores|Bahamas|Bahrain|",
  "Balkan Peninsula|Baltic States|Baltimore|Bangladesh|Barbados|Bashkiria|Beijing|Belgium|Belize|Benin|Berlin|Bermuda|Bhutan|Black Sea|Bolivia|Borneo|",
  "Bosnia and Herzegovina|Bosnia-Herzegovina|Boston|Botswana|Brazil|British Columbia|British Virgin Islands|Brunei|Bulgaria|Burkina Faso|Burundi|",
  "Byzantium|Cabo Verde|California|Cambodia|Cameroon|Canada|Cape Verde|Caribbean Netherlands|Caribbean Region|Central Africa|Central African Republic|",
  "Central America|Central Asia|Chad|Channel Islands|Chicago|Chile|China|Colombia|Colorado|Commonwealth of Independent States|Comoros|",
  "Confederate States of America|Congo|Connecticut|Costa Rica|Cote d'Ivoire|Croatia|Cuba|Curacao|Cyprus|Czech Republic|Czechoslovakia|Dagestan|Delaware|",
  "Democratic People's Republic of Korea|Democratic Republic of the Congo|Denmark|District of Columbia|Djibouti|Dominica|Dominican Republic|East Germany|",
  "East Timor|Eastern Africa|Eastern Asia|Eastern Europe|Ecuador|Egypt|El Salvador|England|Equatorial Guinea|Eritrea|Estonia|Eswatini|Ethiopia|Europe|",
  "European Alpine Region|Falkland Islands|Far East|Fiji|Finland|Florida|France|French Guiana|Gabon|Gambia|Geographic Locations|Georgia|",
  "Georgia (Republic)|Germany|Ghana|Gibraltar|Great Britain|Great Lakes Region|Greece|Greenland|Grenada|Guadeloupe|Guam|Guatemala|Guernsey|Guinea|",
  "Guinea-Bissau|Gulf of America|Gulf of Mexico|Guyana|Haiti|Hawaii|Hebrides|Himalayas|Historical Geographic Locations|Holy Roman Empire|Honduras|",
  "Hong Kong|Hungary|Iceland|Idaho|Illinois|Independent State of Samoa|India|Indian Ocean|Indian Ocean Islands|Indiana|Indochina|Indonesia|Iowa|Iran|",
  "Iraq|Ireland|Israel|Italy|Jamaica|Japan|Jordan|Kansas|Kazakhstan|Kentucky|Kenya|Kiribati|Korea|Kosovo|Kuwait|Kyrgyzstan|Laos|Latin America|Latvia|",
  "Lebanon|Lesotho|Liberia|Libya|Liechtenstein|Lithuania|London|Los Angeles|Louisiana|Luxembourg|Macau|Macedonia (Republic)|Madagascar|Maine|Malawi|",
  "Malaysia|Maldives|Mali|Malta|Manitoba|Martinique|Maryland|Massachusetts|Mauritania|Mauritius|Mediterranean Islands|Mediterranean Region|",
  "Mediterranean Sea|Mekong Valley|Melanesia|Mesopotamia|Mexico|Michigan|Micronesia|Mid-Atlantic Region|Middle East|Midwestern United States|Minnesota|",
  "Mississippi|Mississippi River Valley|Missouri|Moldova|Monaco|Mongolia|Montana|Montenegro|Morocco|Moscow|Mountainous Regions|Mozambique|Myanmar|",
  "Namibia|Nebraska|Nepal|Netherlands|Netherlands Antilles|Nevada|New Brunswick|New Caledonia|New England|New Guinea|New Hampshire|New Jersey|New Mexico|",
  "New Orleans|New South Wales|New York|New York City|New Zealand|Newfoundland and Labrador|Nicaragua|Niger|Nigeria|North America|North Carolina|",
  "North Dakota|North Sea|Northern Africa|Northern Asia|Northern Ireland|Northern Territory|Northwest Territories|Northwestern United States|Norway|",
  "Nova Scotia|Nunavut|Oceania|Ohio|Oklahoma|Oman|Ontario|Oregon|Ottoman Empire|Pacific Islands|Pacific Ocean|Pacific States|Pakistan|Palau|Panama|",
  "Panama Canal Zone|Papua New Guinea|Paraguay|Paris|Patagonia|Pennsylvania|Persia|Peru|Philadelphia|Philippines|Pitcairn Island|Poland|Polynesia|",
  "Portugal|Prince Edward Island|Prussia|Puerto Rico|Qatar|Quebec|Queensland|Republic of Belarus|Republic of Korea|Republic of North Macedonia|Reunion|",
  "Rhode Island|Romania|Rome|Russia|Russia (Pre-1917)|Rwanda|Saint Kitts and Nevis|Saint Lucia|Saint Vincent and the Grenadines|Samoa|San Francisco|",
  "San Marino|Sao Tome and Principe|Saskatchewan|Saudi Arabia|Scandinavian and Nordic Countries|Scotland|Senegal|Seoul|Serbia|Seychelles|Siberia|Sicily|",
  "Sierra Leone|Sikkim|Singapore|Sint Maarten|Slovakia|Slovenia|Somalia|South Africa|South America|South Australia|South Carolina|South Dakota|",
  "South Sudan|Southeastern Asia|Southeastern United States|Southern Africa|Southern Asia|Southwestern United States|Spain|Sri Lanka|Sudan|Suriname|",
  "Svalbard|Swaziland|Sweden|Switzerland|Syria|Taiwan|Tajikistan|Tanzania|Tasmania|Tatarstan|Tennessee|Texas|Thailand|Tibet|Timor-Leste|Togo|Tokyo|Tonga|",
  "Transcaucasia|Trinidad and Tobago|Tunisia|Turkey|Turkmenistan|USSR|Uganda|Ukraine|United Arab Emirates|United Kingdom|United States|",
  "United States Virgin Islands|Uruguay|Utah|Uzbekistan|Vanuatu|Vatican City|Venezuela|Vermont|Victoria|Vietnam|Virginia|Wales|Washington|West Germany|",
  "West Indies|West Virginia|Western Africa|Western Asia|Western Australia|Wisconsin|Wyoming|Yemen|Yugoslavia|Yukon Territory|Zambia|Zimbabwe",
].join("").split("|");

export const PLACE_HEADINGS: ReadonlySet<string> = new Set(NAMES);

/** Atlas leaves these out of every paper's subjects: at UCSF they say nothing. A title that names one is not counted either. */
const TOO_COMMON: ReadonlySet<string> = new Set(["United States", "California", "San Francisco"]);

/** A place is listed under a theme when at least this many of the theme's papers are about it. */
export const PLACE_FLOOR = 2;
/** At most this many places are listed; the rest are counted ("and 3 more"). */
export const PLACE_MOST = 4;

export type ThemePlace = { name: string; papers: number };

export const isPlace = (subject: string): boolean => PLACE_HEADINGS.has(subject);

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Longest first, so "South Africa" is found before "Africa". Names in brackets ("Georgia (Republic)") never appear in a title. */
const IN_TITLE = NAMES.filter((n) => !TOO_COMMON.has(n) && !n.includes("(")).sort((a, b) => b.length - a.length || a.localeCompare(b));
/** A whole name, and not the animal: "Guinea pig models" is not about Guinea. */
const TITLE_RE = new RegExp(`(?<![A-Za-z])(?:${IN_TITLE.map(escaped).join("|")})(?![A-Za-z])(?! pigs?\\b)`, "g");

/**
 * The places one paper is about. `subjects` is the paper's subject headings as
 * the copy holds them, or undefined where PubMed has given it none yet.
 */
export function placesOfPaper(subjects: readonly string[] | undefined, title: string | null): string[] {
  if (subjects?.length) return Array.from(new Set(subjects.filter((s) => isPlace(s) && !TOO_COMMON.has(s))));
  return Array.from(new Set((title ?? "").match(TITLE_RE) ?? []));
}

/**
 * The places of each theme, the most papers first and equal counts by name.
 * `papers`: each counted paper's theme (its place in `themes`, -1 for none)
 * and the places it is about. Places under `PLACE_FLOOR` papers are left out.
 */
export function placesByTheme(themes: number, papers: ReadonlyArray<{ k: number; places: readonly string[] }>): ThemePlace[][] {
  const tally = Array.from({ length: themes }, () => new Map<string, number>());
  for (const p of papers) {
    const mine = tally[p.k];
    if (!mine) continue;
    for (const place of p.places) mine.set(place, (mine.get(place) ?? 0) + 1);
  }
  return tally.map((t) =>
    Array.from(t, ([name, n]) => ({ name, papers: n }))
      .filter((p) => p.papers >= PLACE_FLOOR)
      .sort((a, b) => b.papers - a.papers || a.name.localeCompare(b.name)),
  );
}

/**
 * "Places: Nigeria (9 papers), Kenya (5), Uganda (4)". Null when there is
 * nothing to say: no place, or only the place the theme is itself named for.
 */
export function placeLine(themeName: string, places: readonly ThemePlace[] | undefined): string | null {
  const rest = (places ?? []).filter((p) => p.name !== themeName);
  if (!rest.length) return null;
  const shown = rest.slice(0, PLACE_MOST);
  const more = rest.length - shown.length;
  const words = shown.map((p, i) => `${p.name} (${p.papers}${i === 0 ? (p.papers === 1 ? " paper" : " papers") : ""})`);
  return `Places: ${words.join(", ")}${more > 0 ? `, and ${more} more` : ""}`;
}
