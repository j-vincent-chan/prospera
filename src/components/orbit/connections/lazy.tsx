"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import type { EveryoneMap } from "@/components/orbit/connections/everyone-map";
import type { PersonMap } from "@/components/orbit/connections/person-map";

/**
 * The two Connections maps, fetched only where one is opened.
 *
 * They are the only screens that draw with Atlas's map engine, and that
 * code is of no use to a page that shows no map: a person's Summary tab, or
 * Landscape's other views. So each map is a piece of its own that the
 * browser asks for when the map is first shown.
 *
 * A map is drawn in the browser and never on the server. The server sends
 * the facts; until the browser has the code, one line says what is coming.
 */

/** What stands where a map will be while the browser fetches the code that draws it. */
export const MAP_LOADING = "Drawing the map…";

const Everyone = lazy(() => import("@/components/orbit/connections/everyone-map").then((m) => ({ default: m.EveryoneMap })));
const Person = lazy(() => import("@/components/orbit/connections/person-map").then((m) => ({ default: m.PersonMap })));

function Waiting() {
  return (
    <p role="status" data-map="loading" className="text-[15px] leading-[1.55] text-orbit-text">
      {MAP_LOADING}
    </p>
  );
}

/** True once the page is running in the browser. */
function useBrowser(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => setOn(true), []);
  return on;
}

/**
 * The map of everyone. `fresh` names what the map starts from (the copy of
 * Atlas, and the community chosen in the page header): when it changes, the
 * map starts again from its opening view.
 */
export function LazyEveryoneMap({ fresh, ...props }: Parameters<typeof EveryoneMap>[0] & { fresh: string }) {
  const on = useBrowser();
  if (!on) return <Waiting />;
  return (
    <Suspense fallback={<Waiting />}>
      <Everyone key={fresh} {...props} />
    </Suspense>
  );
}

/** One person's own map. It starts again for another person, and for a newer copy of Atlas: what was chosen on the old one may not be on the new. */
export function LazyPersonMap(props: Parameters<typeof PersonMap>[0]) {
  const on = useBrowser();
  if (!on) return <Waiting />;
  return (
    <Suspense fallback={<Waiting />}>
      <Person key={`${props.ego}|${props.pack.generation ?? ""}`} {...props} />
    </Suspense>
  );
}
