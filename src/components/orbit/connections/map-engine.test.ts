/**
 * @vitest-environment jsdom
 *
 * The Connections map's drawing engine, on a canvas that only records what
 * it is asked to draw. The test browser has no canvas, so nothing here
 * looks at pixels. These tests say that a picture can be handed over and
 * drawn without a fault, that the pointer finds the person under it, that
 * the map grows and shrinks only when asked, and that the engine leaves
 * nothing behind. How the picture looks was compared with Atlas's own
 * drawing code outside this repository. Everyone here is invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMapEngine, type MapEngine, type MapEngineEvents } from "@/components/orbit/connections/map-engine";
import type { Hit, MapScope, Scene } from "@/lib/orbit/connections/model";
import { buildPack, hydrate } from "@/lib/orbit/connections/pack";
import { initialState, sceneOf } from "@/lib/orbit/connections/view";
import { fixtureAtlasId, fixtureNetInput } from "@/lib/orbit/fixtures/connections";
import { FIXTURE_PEOPLE, FIXTURE_TODAY } from "@/lib/orbit/fixtures/data";
import { fixtureResearch } from "@/lib/orbit/fixtures/research";
import { buildResearch } from "@/lib/orbit/people/research";

const NET = hydrate(buildPack(fixtureNetInput(), { generation: null, resultsDate: "2026-12-18" }));
const SCOPE: MapScope = { communities: [], chosen: null, ownOnly: false, hrefs: NET.people.map(() => null) };
const web = (): Scene => sceneOf("web", NET, SCOPE, initialState("web", NET, SCOPE), 1.6)!;
const maya = FIXTURE_PEOPLE.find((p) => p.key === "maya")!;
const MAYA = fixtureAtlasId(maya.id)!;
const ego = (): Scene => sceneOf("ego", NET, SCOPE, initialState("ego", NET, SCOPE, MAYA), 1)!;
const PRINT = buildResearch({ id: maya.id, name: maya.name, today: FIXTURE_TODAY, record: fixtureResearch(maya.id)! }).fingerprint;

const WIDE = 960;
const HIGH = 600;

/** A place for a map, of a size the test browser would otherwise report as nothing. */
function stageOf(): HTMLDivElement {
  const stage = document.createElement("div");
  Object.defineProperty(stage, "clientWidth", { value: WIDE });
  Object.defineProperty(stage, "clientHeight", { value: HIGH });
  stage.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: WIDE, bottom: HIGH, width: WIDE, height: HIGH, toJSON: () => ({}) });
  document.body.appendChild(stage);
  return stage;
}

/** A canvas that draws nothing and keeps count of what it was asked for. */
function recorder() {
  const calls = new Map<string, number>();
  const texts: string[] = [];
  const held: Record<string, unknown> = { globalAlpha: 1, lineWidth: 1, font: "12px sans-serif" };
  const gradient = { addColorStop: () => undefined };
  const context = new Proxy(held, {
    get(target, prop) {
      if (typeof prop !== "string") return undefined;
      if (prop in target) return target[prop];
      if (prop === "measureText") return (text: string) => ({ width: text.length * 7 });
      if (prop === "createLinearGradient" || prop === "createRadialGradient") return () => gradient;
      return (...args: unknown[]) => {
        calls.set(prop, (calls.get(prop) ?? 0) + 1);
        if (prop === "fillText") texts.push(String(args[0]));
        return undefined;
      };
    },
    set(target, prop, value) {
      if (typeof prop === "string") target[prop] = value;
      return true;
    },
  });
  return { context, calls, texts, count: (what: string) => calls.get(what) ?? 0 };
}

let asked: FrameRequestCallback[] = [];
let clock = 1000;
let rec = recorder();
let stage: HTMLDivElement;
let engine: MapEngine | null = null;
const said = { hover: [] as Array<Hit | null>, pick: [] as Array<Hit | null>, shape: [] as number[] };
const events: MapEngineEvents = { onHover: (hit) => void said.hover.push(hit), onPick: (hit) => void said.pick.push(hit), onShape: (wide) => void said.shape.push(wide) };

/** Lets the map draw `n` more frames, a sixtieth of a second apart. */
function frames(n: number) {
  for (let i = 0; i < n; i++) {
    const run = asked;
    asked = [];
    clock += 1000 / 60;
    for (const frame of run) frame(clock);
  }
}

const make = () => {
  engine = createMapEngine(stage, events);
  return engine!;
};
const at = (k: number) => engine!.spot(k)!;
const apart = (a: number, b: number) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y);
const pointer = (type: string, x: number, y: number, more: PointerEventInit = {}) => stage.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType: "mouse", bubbles: true, ...more }));
const press = (x: number, y: number, detail = 1) => stage.dispatchEvent(new MouseEvent("click", { clientX: x, clientY: y, detail, bubbles: true }));
/** The person drawn largest: at their own centre the pointer can be on nobody else. */
const largest = (scene: Scene) => scene.nodes.filter((n) => !n.ego).reduce((a, b) => (b.r > a.r ? b : a));

beforeEach(() => {
  asked = [];
  clock = 1000;
  rec = recorder();
  said.hover = [];
  said.pick = [];
  said.shape = [];
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => asked.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => {
    asked = [];
  });
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => rec.context as never);
  stage = stageOf();
});

afterEach(() => {
  engine?.destroy();
  engine = null;
  stage.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("where there is no canvas", () => {
  it("is nothing, and adds nothing to the page", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    expect(createMapEngine(stage, events)).toBeNull();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => {
      throw new Error("no canvas here");
    });
    expect(createMapEngine(stage, events)).toBeNull();
    expect(stage.querySelector("canvas")).toBeNull();
    expect(asked).toHaveLength(0);
  });
});

describe("the map of everyone", () => {
  it("is one canvas behind the page's own words, hidden from a screen reader", () => {
    make();
    const canvas = stage.querySelector("canvas")!;
    expect(stage.firstChild).toBe(canvas);
    expect(canvas.getAttribute("aria-hidden")).toBe("true");
    expect(canvas.style.pointerEvents).toBe("none");
    // The page is told the map's shape once, so the picture can be laid out for it.
    expect(said.shape).toEqual([WIDE / HIGH]);
  });

  it("gives every person a place inside the map, and writes names on it", () => {
    const scene = web();
    make().set(scene);
    // Nobody has a place until a frame has been drawn.
    expect(engine!.spot(scene.nodes[0]!.k)).toBeNull();
    frames(120);
    for (const n of scene.nodes) {
      const p = at(n.k);
      expect(Number.isFinite(p.x) && Number.isFinite(p.y) && p.r > 0).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(WIDE);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(HIGH);
    }
    expect(engine!.spot(NET.people.length + 5)).toBeNull();
    expect(rec.count("fillRect")).toBeGreaterThan(1000);
    expect(rec.texts.length).toBeGreaterThan(0);
    // It keeps drawing: the dust never settles.
    expect(asked).toHaveLength(1);
  });

  it("finds the person under the pointer, and says when the pointer has left", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const who = largest(scene);
    pointer("pointermove", at(who.k).x, at(who.k).y);
    expect(said.hover).toEqual([{ kind: "node", k: who.k }]);
    expect(stage.style.cursor).toBe("pointer");
    // Still on the same person: nothing new to say.
    pointer("pointermove", at(who.k).x + 1, at(who.k).y);
    expect(said.hover).toHaveLength(1);
    pointer("pointerleave", -5, -5);
    expect(said.hover).toEqual([{ kind: "node", k: who.k }, null]);
    expect(stage.style.cursor).toBe("default");
  });

  it("selects the person pressed, and twice in a row asks for their own map", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const who = largest(scene);
    press(at(who.k).x, at(who.k).y);
    expect(said.pick).toEqual([{ kind: "node", k: who.k }]);
    press(at(who.k).x, at(who.k).y, 2);
    expect(said.pick).toEqual([{ kind: "node", k: who.k }, { kind: "node", k: who.k, dbl: true }]);
  });

  it("does not take the end of a drag for a choice", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const who = largest(scene);
    const { x, y } = at(who.k);
    pointer("pointerdown", x, y);
    pointer("pointermove", x + 60, y + 20);
    pointer("pointerup", x + 60, y + 20);
    press(x + 60, y + 20);
    expect(said.pick).toEqual([]);
    // The map went with the pointer.
    frames(60);
    expect(at(who.k).x).toBeCloseTo(x + 60, 0);
    expect(at(who.k).y).toBeCloseTo(y + 20, 0);
  });

  it("lets go of what the pointer was on for a new picture, and keeps it for the same picture handed over again", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const who = largest(scene);
    pointer("pointermove", at(who.k).x, at(who.k).y);
    engine!.set(scene);
    expect(said.hover).toEqual([{ kind: "node", k: who.k }]);
    engine!.set(web());
    expect(said.hover).toEqual([{ kind: "node", k: who.k }, null]);
  });
});

describe("growing and shrinking the map", () => {
  it("comes closer and goes back when asked, about the middle of the map", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const [a, b] = [scene.nodes[0]!.k, scene.nodes[scene.nodes.length - 1]!.k];
    const before = apart(a, b);
    expect(stage.style.touchAction).toBe("pan-y");
    engine!.zoom("in");
    frames(120);
    expect(apart(a, b) / before).toBeCloseTo(1.5, 1);
    // A map that has been moved takes a finger's drag for itself.
    expect(stage.style.touchAction).toBe("none");
    engine!.zoom("out");
    frames(120);
    expect(apart(a, b) / before).toBeCloseTo(1, 1);
    engine!.zoom("in");
    engine!.zoom("fit");
    frames(120);
    expect(apart(a, b) / before).toBeCloseTo(1, 1);
    expect(stage.style.touchAction).toBe("pan-y");
  });

  it("leaves a plain turn of the wheel to the page, and grows with Ctrl or Cmd held", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const [a, b] = [scene.nodes[0]!.k, scene.nodes[scene.nodes.length - 1]!.k];
    const before = apart(a, b);
    const turn = (more: WheelEventInit) => {
      const wheel = new WheelEvent("wheel", { deltaY: -30, clientX: WIDE / 2, clientY: HIGH / 2, bubbles: true, cancelable: true, ...more });
      stage.dispatchEvent(wheel);
      frames(120);
      return wheel.defaultPrevented;
    };
    expect(turn({})).toBe(false);
    // (People are still easing into place by a fraction of a pixel, so the two are compared as a ratio.)
    expect(apart(a, b) / before).toBeCloseTo(1, 2);
    expect(turn({ ctrlKey: true })).toBe(true);
    expect(apart(a, b)).toBeGreaterThan(before * 1.2);
    engine!.zoom("fit");
    expect(turn({ metaKey: true })).toBe(true);
    expect(apart(a, b)).toBeGreaterThan(before * 1.2);
  });
});

describe("one person's own map", () => {
  it("draws the person, the people round them and the names of the rings", () => {
    const scene = ego();
    expect(scene.ego).toBe(NET.people.findIndex((p) => p.id === MAYA));
    make().set(scene, PRINT);
    frames(120);
    for (const n of scene.nodes) {
      const p = at(n.k);
      expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(WIDE);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(HIGH);
    }
    // Everyone else is farther from the middle than the person the map is about.
    const centre = at(scene.ego);
    const off = (k: number) => Math.hypot(at(k).x - WIDE / 2, at(k).y - HIGH / 2);
    for (const n of scene.nodes) if (n.k !== scene.ego) expect(off(n.k)).toBeGreaterThan(off(scene.ego));
    expect(Math.abs(centre.x - WIDE / 2)).toBeLessThan(WIDE * 0.1);
    for (const ring of scene.rings) expect(rec.texts).toContain(ring.label);
    // With no fingerprint to draw the person as, the map is still drawn.
    engine!.set(ego(), null);
    frames(30);
    expect(at(scene.ego).r).toBeGreaterThan(0);
  });

  it("moves from the map of everyone to a person's and back without a fault", () => {
    make().set(web());
    frames(30);
    engine!.set(ego(), PRINT);
    frames(30);
    engine!.set(null);
    frames(5);
    expect(engine!.spot(0)).toBeNull();
    engine!.set(web());
    frames(30);
    expect(engine!.spot(web().nodes[0]!.k)).not.toBeNull();
  });

  it("lights what a row of a list points at, without the pointer", () => {
    const scene = ego();
    make().set(scene, PRINT);
    frames(60);
    const other = scene.nodes.find((n) => !n.ego)!;
    const drawn = rec.count("stroke") + rec.count("fill");
    engine!.point({ kind: "pair", a: scene.ego, b: other.k });
    engine!.point({ kind: "node", k: other.k });
    engine!.point(null);
    frames(10);
    expect(rec.count("stroke") + rec.count("fill")).toBeGreaterThan(drawn);
    expect(said.hover).toEqual([]);
  });
});

describe("for a reader who has asked for less motion", () => {
  it("draws once for each change, and then stops", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const scene = web();
    make().set(scene);
    expect(asked).toHaveLength(1);
    frames(1);
    expect(asked).toHaveLength(0);
    // Everyone is in their place at once: nothing glides.
    const first = at(scene.nodes[0]!.k);
    engine!.zoom("in");
    expect(asked).toHaveLength(1);
    frames(1);
    expect(asked).toHaveLength(0);
    expect(at(scene.nodes[0]!.k)).not.toEqual(first);
    engine!.zoom("fit");
    frames(1);
    expect(at(scene.nodes[0]!.k).x).toBeCloseTo(first.x, 3);
    expect(at(scene.nodes[0]!.k).y).toBeCloseTo(first.y, 3);
  });
});

describe("when the map is taken away", () => {
  it("leaves nothing behind: no canvas, no frames asked for, and no ear for the pointer", () => {
    const scene = web();
    make().set(scene);
    frames(120);
    const who = largest(scene);
    const { x, y } = at(who.k);
    engine!.destroy();
    expect(stage.querySelector("canvas")).toBeNull();
    expect(asked).toHaveLength(0);
    expect(stage.style.cursor).toBe("");
    expect(stage.style.touchAction).toBe("");
    pointer("pointermove", x, y);
    press(x, y);
    engine!.set(scene);
    engine!.zoom("in");
    engine!.point({ kind: "node", k: who.k });
    frames(5);
    expect(said.hover).toEqual([]);
    expect(said.pick).toEqual([]);
    expect(asked).toHaveLength(0);
    expect(engine!.spot(who.k)).toBeNull();
  });
});
