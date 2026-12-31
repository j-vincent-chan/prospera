/**
 * The invented person's saved searches, for fixtures mode and for tests.
 * Fixtures mode refuses every write, so `?searches=0` is how the page of
 * someone who has saved none is looked at there.
 */
import type { SavedSearch } from "@/lib/orbit/investigator/saved-searches";

export const fixtureSavedSearches = (look?: string | string[]): SavedSearch[] =>
  look === "0"
    ? []
    : [
        { id: "00000000-0000-4000-8000-000000000971", query: "islet", email: true },
        { id: "00000000-0000-4000-8000-000000000972", query: "R01 due before March", email: false },
      ];
