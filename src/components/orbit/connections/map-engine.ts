/**
 * The Connections map, as Atlas draws it (ported from Atlas v2,
 * `assets/netmap.js` and the map half of `assets/fingerprint.js`). Browser
 * only: it owns one canvas inside the stage it is given, and nothing else
 * on the page.
 *
 * `lib/orbit/connections/view.ts` describes a picture (a `Scene`: points,
 * lines, the discs of the groups, the bands between them, the rings round
 * one person). This draws it and answers what is under the pointer. It
 * holds no page state: what is chosen lives in the screen. Only three
 * things live here: the easing from one picture to the next, the reader's
 * own zoom and shift, and what the pointer or a row of a list points at.
 *
 * The particles stay the map's ground. On the map of everyone they gather
 * as a soft cloud in each group's colour. On one person's map they run
 * round the rings, that person is their own small fingerprint, and the
 * line in focus flows with them.
 *
 * Units: a scene is in map units (two neighbours of a group sit about 1
 * apart); the camera turns them into pixels.
 *
 * The map fills the stage. A stage that is larger than its map (a map that
 * stays in view while lists scroll beside it) marks the map's box with
 * `data-map-anchor` on a child: the canvas still covers the whole stage and
 * the dust drifts behind the rest of it, as on Atlas's own page.
 *
 * Under reduced motion nothing moves: the picture is drawn once for each
 * change. It is decoration for the words and lists beside it, which say
 * everything it does. It never writes anything.
 */
import { ALPHA, N, rng, SZ } from "@/components/orbit/people/atlas-engine";
import { ATLAS_PALETTE, DUST, FLOW, geo, ringOf, TW, type FingerprintPerson, type Geo, type Rgb } from "@/lib/orbit/atlas/geometry";
import type { Hit, Pointed, Scene, SceneDisc, SceneEdge, SceneNode } from "@/lib/orbit/connections/model";
import { hash32 } from "@/lib/orbit/ring";

export type MapEngineEvents = {
  /** What the pointer is on; null when on nothing or when it leaves. */
  onHover?: (hit: Hit | null) => void;
  /** Something was selected (dbl: selected twice); null: the open map was selected. */
  onPick?: (hit: Hit | null) => void;
  /** The map's width over its height, when first measured and whenever it changes enough to matter (wide, square or tall). */
  onShape?: (wide: number) => void;
};

export type MapEngine = {
  /**
   * A new picture. `person`: whose fingerprint is drawn at the centre of a person's own map (ignored for "web"). Null clears the map.
   * A new picture lets go of whatever was pointed at, as Atlas's does: `point` again after it if a row still holds the pointer.
   * The very same `scene` handed over again is not a new picture, and lets go of nothing.
   */
  set: (scene: Scene | null, person?: FingerprintPerson | null) => void;
  /** A row of a list beside the map points at something; null lets go. */
  point: (at: Pointed | null) => void;
  zoom: (what: "in" | "out" | "fit") => void;
  /** Where a person is drawn now, in the stage's own pixels, or null (tests and keyboard focus rings use it). */
  spot: (k: number) => { x: number; y: number; r: number } | null;
  destroy: () => void;
};

// ---------------------------------------------------------------------------
// The map itself (Atlas: netmap.js)
// ---------------------------------------------------------------------------

const BG = "7,11,22", INK = "238,241,248", PALE = "172,202,242", MUTE = "169,180,204", MID = "201,209,227";
const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rgba = (c: string | Rgb, a: number) => `rgba(${typeof c === "string" ? c : c.join(",")},${clamp(a, 0, 1).toFixed(3)})`;
const circle = (g: CanvasRenderingContext2D, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, Math.max(0.1, r), 0, TAU);
};

type Box = { x: number; y: number; w: number; h: number };
/** A point: where it is drawn now, easing to where the scene puts it. sx, sy, sr: on the screen. lr: where its name is written. */
type Point = { n: SceneNode; x: number; y: number; a: number; side: number; sx: number; sy: number; sr: number; lit: boolean; lr: Box | null };
type DiscAt = { d: SceneDisc; x: number; y: number; r: number; a: number; sx: number; sy: number; sr: number; lit: boolean; spot: number };
/** A line as it is on the screen: both ends, the point it bends toward, its length, and the unit normal. */
type Curve = [x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, len: number, nx: number, ny: number];
/** v: how visible the line is now. */
type Line = { e: SceneEdge; id: string; v: number; g: Curve | null };
type Focus = { kind: "ego" | "node" | "edge" | "disc"; hot: number; pair: [number, number] | null; node: (n: SceneNode) => boolean; edge: (e: SceneEdge) => number; disc: ((d: SceneDisc) => boolean) | null };
type Camera = { x: number; y: number; s: number; cx: number; cy: number };
/** What the particles need: where the discs, the rings and the line that flows are on the screen now. */
type Geometry = {
  kind: "" | Scene["kind"];
  seat: string;
  discs: Array<{ x: number; y: number; r: number; tone: Rgb; lit: boolean; w: number }>;
  rings: Array<{ r: number; w: number }>;
  ego: { x: number; y: number; r: number } | null;
  flow: Line | null;
};

function createNetMap(SANS: string) {
  let S: Scene | null = null;
  let box: Box = { x: 0, y: 0, w: 1, h: 1 };
  let snap = false;
  const P = new Map<number, Point>(), DC = new Map<number, DiscAt>(); // each point and each disc: where it is drawn now, easing to where the scene puts it
  let E: Line[] = [], adj = new Map<number, Line[]>(), order: Point[] = []; // the scene's lines with how visible each is now; lines by point; points, least important first
  let cam: Camera | null = null, zoom = 1, ox = 0, oy = 0, fitKey = "";
  let hov: Hit | null = null, ext: Pointed | null = null, F: Focus | null = null, lastNow = 0, alive = 0;
  let ringAt = Math.PI / 4; // where the rings' names go
  let bandGeo: Array<[x0: number, y0: number, x1: number, y1: number, w: number] | null> = []; // each band as drawn, for the pointer
  let plain = false; // the person at the centre has no fingerprint to be drawn as
  const G: Geometry = { kind: "", seat: "", discs: [], rings: [], ego: null, flow: null };
  const widths = new Map<string, number>();

  // ----- a new scene. Points that stay glide to their new places; new ones open out from their group; lines fade.
  function set(scene: Scene | null, still: boolean) {
    const old = S, jump = !old || !scene || old.kind !== scene.kind || (scene.kind === "ego" && old.key !== scene.key);
    S = scene; hov = null; ext = null; F = null;
    if (!scene) {
      P.clear(); DC.clear(); E = []; adj = new Map(); order = []; cam = null; fitKey = ""; bandGeo = [];
      G.kind = ""; G.seat = ""; G.discs.length = 0; G.rings.length = 0; G.ego = null; G.flow = null;
      return;
    }
    const fk = `${scene.key}|${scene.fit.map((v) => v.toFixed(2)).join(",")}`;
    if (fk !== fitKey) { zoom = 1; ox = 0; oy = 0; fitKey = fk; }
    if (jump) { P.clear(); DC.clear(); E = []; cam = null; }
    const discOf = new Map(scene.discs.map((d) => [d.id, d] as const)), seen = new Set<number>();
    for (const n of scene.nodes) {
      seen.add(n.k);
      let p = P.get(n.k);
      if (!p) {
        const d = discOf.get(n.g), fx = d ? d.x : 0, fy = d ? d.y : 0;
        p = { n, x: still ? n.x : fx + (n.x - fx) * 0.3, y: still ? n.y : fy + (n.y - fy) * 0.3, a: still ? 1 : 0, side: -1, sx: 0, sy: 0, sr: 1, lit: true, lr: null };
        P.set(n.k, p);
      }
      p.n = n;
    }
    P.forEach((_, k) => { if (!seen.has(k)) P.delete(k); });
    const seenD = new Set<number>();
    for (const d of scene.discs) {
      seenD.add(d.id);
      let c = DC.get(d.id);
      if (!c) { c = { d, x: d.x, y: d.y, r: still ? d.r : d.r * 0.6, a: still ? 1 : 0, sx: 0, sy: 0, sr: 1, lit: true, spot: -1 }; DC.set(d.id, c); }
      c.d = d;
    }
    DC.forEach((_, id) => { if (!seenD.has(id)) DC.delete(id); });
    const before = new Map(E.map((x) => [x.id, x.v] as const)), count = new Map<string, number>();
    E = scene.edges.map((e) => {
      const base = `${e.a}|${e.b}|${e.focus ? "f" : e.bridge ? "b" : e.among ? "m" : e.second ? "s" : ""}`, nth = count.get(base) ?? 0;
      count.set(base, nth + 1);
      const id = `${base}|${nth}`, was = before.get(id);
      return { e, id, v: was != null ? was : still && e.on ? (e.lit ? 1 : 0.2) : 0, g: null };
    });
    adj = new Map();
    for (const x of E) for (const k of [x.e.a, x.e.b]) { const l = adj.get(k); if (l) l.push(x); else adj.set(k, [x]); }
    order = scene.nodes.slice().sort((a, b) => a.pri - b.pri || a.k - b.k).map((n) => P.get(n.k)!);
    bandGeo = scene.bands.map(() => null);
    ringSpots();
    G.kind = scene.kind;
    G.seat = `${scene.kind}|${scene.discs.map((d) => `${d.id}:${d.n}`).join(",")}|${scene.rings.map((r) => r.r.toFixed(2)).join(",")}`;
  }
  // where each ring's name goes: the stretch of the ring farthest from any person on it
  function ringSpots() {
    if (!S || !S.rings.length) return;
    const pts = S.nodes.filter((n) => !n.ego).map((n) => [Math.atan2(n.y, n.x), Math.hypot(n.x, n.y)] as const);
    let best = Math.PI / 4, score = -1;
    for (let q = 0; q < 48; q++) {
      const a = -Math.PI / 2 + (TAU * (q + 0.5)) / 48;
      let s = 9;
      for (const ring of S.rings) for (const [pa, pr] of pts) { if (Math.abs(pr - ring.r) > 0.7) continue; let d = Math.abs(pa - a) % TAU; if (d > Math.PI) d = TAU - d; s = Math.min(s, d * ring.r); }
      s = Math.min(s, 1.2) + (Math.sin(a) > 0.25 && Math.abs(Math.cos(a)) > 0.3 ? 0.2 : 0); // once there is room, prefer the lower corners
      if (s > score) { score = s; best = a; }
    }
    ringAt = best;
  }

  // ----- the camera: the scene's own framing, then the reader's zoom and shift
  function view(scene: Scene): Camera {
    const web = scene.kind === "web", padT = web ? 42 : 26, padB = web ? 20 : 26, padS = web ? 24 : 26;
    const f = scene.fit, w = Math.max(0.5, f[2] - f[0] + 2 * scene.pad), h = Math.max(0.5, f[3] - f[1] + 2 * scene.pad);
    const fit = clamp(Math.min((box.w - 2 * padS) / w, (box.h - padT - padB) / h), 2.5, web ? 76 : 112);
    return { x: (f[0] + f[2]) / 2 + ox, y: (f[1] + f[3]) / 2 + oy, s: fit * zoom, cx: box.x + box.w / 2, cy: box.y + padT + (box.h - padT - padB) / 2 };
  }
  function zoomBy(f: number, px?: number | null, py?: number | null) {
    if (!S || !cam) return;
    const next = clamp(zoom * f, 0.5, 9), k = next / zoom;
    if (k === 1) return;
    const V = view(S), x = px == null ? V.cx : px, y = py == null ? V.cy : py;
    ox += (x - V.cx) * (1 / V.s - 1 / (V.s * k)); oy += (y - V.cy) * (1 / V.s - 1 / (V.s * k)); // the place under the pointer stays under it
    zoom = next;
  }
  function panBy(dx: number, dy: number) {
    if (!S || !cam) return;
    ox -= dx / cam.s; oy -= dy / cam.s; cam.x -= dx / cam.s; cam.y -= dy / cam.s;
  }
  function reset() { zoom = 1; ox = 0; oy = 0; }
  const moved = () => zoom !== 1 || ox !== 0 || oy !== 0;

  // ----- what is singled out while the pointer, or a row of a list, points at something
  function focusNow(): Focus | null {
    const h = hov || ext, scene = S;
    if (!h || !scene) return null;
    if (h.kind === "node") {
      const p = P.get(h.k);
      if (!p) return null;
      if (p.n.ego) return { kind: "ego", hot: h.k, pair: null, node: (n) => n.lit, edge: (e) => (e.on ? (e.lit ? 1 : 0.2) : 0), disc: null }; // the person the map is about: nothing to single out
      const near = new Set<number>([h.k]), k = h.k;
      (adj.get(k) || []).forEach((x) => { near.add(x.e.a); near.add(x.e.b); });
      return { kind: "node", hot: k, pair: null, node: (n) => near.has(n.k) || !!n.ego, edge: (e) => (e.a === k || e.b === k ? 1 : e.on ? 0.13 : 0), disc: null };
    }
    if (h.kind === "edge" || h.kind === "pair") {
      const a = h.a, b = h.b, same = (e: SceneEdge) => (e.a === a && e.b === b) || (e.a === b && e.b === a);
      return { kind: "edge", hot: -1, pair: [a, b], node: (n) => n.k === a || n.k === b || !!n.ego, edge: (e) => (same(e) ? 1 : e.on ? 0.13 : 0), disc: null };
    }
    if (h.kind === "disc" && h === ext) {
      const id = h.id, ego = scene.ego, of = (k: number) => { const p = P.get(k); return p ? p.n.g : -2; };
      // one person's map: the people of that group, and what joins each of them to the centre
      if (ego >= 0) return { kind: "disc", hot: -1, pair: null, node: (n) => n.g === id || !!n.ego, edge: (e) => (!e.on ? 0 : of(e.a === ego ? e.b : e.a) === id && (e.a === ego || e.b === ego || of(e.b) === id) ? 1 : 0.13), disc: null };
      return { kind: "disc", hot: -1, pair: null, node: (n) => n.g === id, edge: (e) => (!e.on ? 0 : of(e.a) === id && of(e.b) === id ? 1 : 0.13), disc: (d) => d.id === id };
    }
    return null;
  }

  // ----- one frame: ease everything toward the scene, and work out where it all is on the screen
  function step(now: number, b: Box, still: boolean) {
    box = b; snap = still;
    const scene = S;
    if (!scene) return;
    const dt = lastNow ? clamp(now - lastNow, 0, 250) : 16; // a slow machine still gets there in the same time: each step covers the time that passed
    lastNow = now;
    const V = view(scene), kc = snap ? 1 : 1 - Math.exp(-dt / 170), kp = snap ? 1 : 1 - Math.exp(-dt / 230), ka = snap ? 1 : 1 - Math.exp(-dt / 140);
    const c0: Camera = cam ?? { x: V.x, y: V.y, s: snap ? V.s : V.s * 0.88, cx: V.cx, cy: V.cy };
    cam = c0;
    c0.x += (V.x - c0.x) * kc; c0.y += (V.y - c0.y) * kc; c0.s += (V.s - c0.s) * kc; c0.cx = V.cx; c0.cy = V.cy;
    const focus = focusNow();
    F = focus;
    const web = scene.kind === "web", rs = Math.pow(clamp(c0.s / 26, 0.5, 1.8), 0.8), es = clamp(c0.s / 70, 0.7, 1.3), er = clamp(Math.min(box.w, box.h) * 0.068, 20, 38);
    P.forEach((p) => {
      const n = p.n;
      p.x += (n.x - p.x) * kp; p.y += (n.y - p.y) * kp;
      p.lit = focus ? focus.node(n) : n.lit;
      p.a += ((p.lit ? 1 : 0.24) - p.a) * ka;
      p.sx = c0.cx + (p.x - c0.x) * c0.s; p.sy = c0.cy + (p.y - c0.y) * c0.s;
      p.sr = n.ego ? er : web ? n.r * rs : n.r * es;
    });
    DC.forEach((c) => {
      const d = c.d;
      c.x += (d.x - c.x) * kp; c.y += (d.y - c.y) * kp; c.r += (d.r - c.r) * kp;
      c.lit = focus && focus.disc ? focus.disc(d) : focus && focus.kind !== "ego" ? false : d.lit;
      c.a += ((c.lit ? 1 : 0.42) - c.a) * ka;
      c.sx = c0.cx + (c.x - c0.x) * c0.s; c.sy = c0.cy + (c.y - c0.y) * c0.s; c.sr = c.r * c0.s;
    });
    alive = 0;
    for (const x of E) {
      const e = x.e, want = focus ? focus.edge(e) : e.on ? (e.lit ? 1 : 0.2) : 0;
      x.v += (want - x.v) * ka;
      if (x.v < 0.004 && !want) x.v = 0;
      if (x.v > 0.9) alive++;
      const A = P.get(e.a), B = P.get(e.b);
      x.g = null;
      if (!A || !B || !x.v) continue;
      const dx = B.sx - A.sx, dy = B.sy - A.sy, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const pa = A.sr + (A.n.ego ? 6 : 2.5), pb = B.sr + (B.n.ego ? 6 : 2.5), len = d - pa - pb;
      if (len < 2) continue;
      const x0 = A.sx + ux * pa, y0 = A.sy + uy * pa, x1 = B.sx - ux * pb, y1 = B.sy - uy * pb;
      const bend = len * (web || e.among ? 0.09 : 0.045) * ((e.a + e.b) % 2 ? 1 : -1);
      x.g = [x0, y0, (x0 + x1) / 2 - uy * bend, (y0 + y1) / 2 + ux * bend, x1, y1, len, -uy, ux];
    }
    // for the particles
    G.discs.length = 0;
    for (const d of scene.discs) { const c = DC.get(d.id)!; G.discs.push({ x: c.sx, y: c.sy, r: c.sr, tone: d.tone, lit: c.lit, w: d.ghost ? 0 : d.r * d.r }); }
    G.rings.length = 0;
    const ego = scene.ego >= 0 ? P.get(scene.ego) : null;
    G.ego = ego ? { x: ego.sx, y: ego.sy, r: ego.sr } : null;
    for (const r of scene.rings) G.rings.push({ r: r.r * c0.s, w: r.r });
    let fl: Line | undefined;
    if (focus && focus.kind === "edge") fl = E.find((x) => !x.e.second && focus.edge(x.e) === 1);
    else if (focus && focus.kind === "node" && scene.ego >= 0) fl = E.find((x) => !x.e.among && !x.e.second && (x.e.a === scene.ego || x.e.b === scene.ego) && (x.e.a === focus.hot || x.e.b === focus.hot));
    else if (!focus || focus.kind === "ego") fl = E.find((x) => x.e.focus);
    G.flow = fl && fl.g && fl.e.kind === "papers" ? fl : null;
  }
  // where the discs, the rings and the line that flows are on the screen now (read for the particles)
  const geometry = () => G;

  // ----- what the pointer is on
  function curveDist(q: Curve, mx: number, my: number) {
    let best = Infinity, px = q[0], py = q[1];
    for (let k = 1; k <= 10; k++) {
      const u = k / 10, w = 1 - u, x = w * w * q[0] + 2 * w * u * q[2] + u * u * q[4], y = w * w * q[1] + 2 * w * u * q[3] + u * u * q[5];
      const dx = x - px, dy = y - py, l2 = dx * dx + dy * dy || 1, tt = clamp(((mx - px) * dx + (my - py) * dy) / l2, 0, 1), d = Math.hypot(mx - px - dx * tt, my - py - dy * tt);
      if (d < best) best = d;
      px = x; py = y;
    }
    return best;
  }
  function hit(mx: number, my: number): Hit | null {
    if (!S || !cam || mx < box.x || my < box.y || mx > box.x + box.w || my > box.y + box.h) return null;
    let best: Point | null = null, bd = 8;
    for (const p of Array.from(P.values())) { const d = Math.hypot(mx - p.sx, my - p.sy) - p.sr - (p.lit ? 2 : 0); if (d < bd) { bd = d; best = p; } }
    if (best) return { kind: "node", k: best.n.k };
    // a name written on the map stands for its person: pointing at the name is pointing at them
    let named: Point | null = null;
    for (const p of Array.from(P.values())) { const r = p.lr; if (r && p.a > 0.5 && mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) named = p; }
    if (named) return { kind: "node", k: named.n.k };
    let line: Line | null = null;
    bd = 5.5;
    for (const x of E) { if (x.v < 0.5 || !x.g) continue; const d = curveDist(x.g, mx, my); if (d < bd) { bd = d; line = x; } }
    if (line) return { kind: "edge", a: line.e.a, b: line.e.b };
    if (S.kind !== "web") return null;
    let disc: DiscAt | null = null;
    for (const c of Array.from(DC.values())) if (!c.d.ghost && Math.hypot(mx - c.sx, my - c.sy) <= c.sr) disc = c;
    if (disc) return { kind: "disc", id: disc.d.id };
    for (let i = 0; i < S.bands.length; i++) {
      const q = bandGeo[i], b = S.bands[i];
      if (!q) continue;
      const dx = q[2] - q[0], dy = q[3] - q[1], l2 = dx * dx + dy * dy || 1, tt = clamp(((mx - q[0]) * dx + (my - q[1]) * dy) / l2, 0, 1);
      if (Math.hypot(mx - q[0] - dx * tt, my - q[1] - dy * tt) < q[4] / 2 + 4) return { kind: "band", a: b.a, b: b.b };
    }
    return null;
  }
  const sameAs = (a: Pointed | null, b: Pointed | null) => {
    if (!a || !b) return !a && !b;
    if (a.kind !== b.kind) return false;
    if (a.kind === "node") return b.kind === "node" && a.k === b.k;
    if (a.kind === "disc") return b.kind === "disc" && a.id === b.id;
    return b.kind !== "node" && b.kind !== "disc" && a.a === b.a && a.b === b.b;
  };
  function hover(h: Hit | null) { if (sameAs(h, hov)) return false; hov = h; return true; }
  function point(h: Pointed | null) { if (sameAs(h, ext)) return false; ext = h; return true; }

  // ----- drawing
  function draw(g: CanvasRenderingContext2D, t: number) {
    const scene = S, c0 = cam;
    if (!scene || !c0) return;
    const web = scene.kind === "web", focus = F;
    g.save();
    g.beginPath(); g.rect(box.x, box.y, box.w, box.h); g.clip();
    g.lineCap = "round"; g.lineJoin = "round";
    // the bands between groups, under everything
    for (let i = 0; i < scene.bands.length; i++) {
      const b = scene.bands[i], A = DC.get(b.a), B = DC.get(b.b);
      bandGeo[i] = null;
      if (!A || !B) continue;
      const dx = B.sx - A.sx, dy = B.sy - A.sy, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const x0 = A.sx + ux * A.sr, y0 = A.sy + uy * A.sr, x1 = B.sx - ux * B.sr, y1 = B.sy - uy * B.sr;
      if ((x1 - x0) * ux + (y1 - y0) * uy <= 1) continue;
      const hot = !!hov && hov.kind === "band" && hov.a === b.a && hov.b === b.b, lit = (!focus || focus.kind === "ego") && b.lit;
      const w = (2.5 + 13 * b.w) * clamp(c0.s / 22, 0.6, 1.2);
      bandGeo[i] = [x0, y0, x1, y1, w];
      if (b.dotted) g.setLineDash([0.01, w * 1.5]); // no papers yet between these two groups: a row of dots, not a solid band
      g.strokeStyle = rgba(PALE, b.dotted ? (hot ? 0.5 : lit ? 0.2 : 0.06) : hot ? 0.36 : lit ? 0.12 : 0.045); g.lineWidth = w;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      g.setLineDash([]);
    }
    // each group's ground: a soft disc in its colour
    DC.forEach((c) => {
      if (c.sr < 2 || c.d.ghost) return;
      const d = c.d, hot = !!hov && hov.kind === "disc" && hov.id === d.id, a = c.a;
      const gr = g.createRadialGradient(c.sx, c.sy, 0, c.sx, c.sy, c.sr);
      gr.addColorStop(0, rgba(d.tone, 0.105 * a)); gr.addColorStop(0.72, rgba(d.tone, 0.062 * a)); gr.addColorStop(1, rgba(d.tone, 0.018 * a));
      g.fillStyle = gr; circle(g, c.sx, c.sy, c.sr); g.fill();
      g.strokeStyle = rgba(d.tone, (hot ? 0.8 : 0.3) * a); g.lineWidth = hot ? 1.5 : 1; circle(g, c.sx, c.sy, c.sr); g.stroke();
    });
    // one person's rings
    const ego = G.ego;
    if (ego && scene.rings.length) {
      g.setLineDash([2, 5]);
      scene.rings.forEach((r) => { g.strokeStyle = rgba(PALE, r.n ? 0.34 : 0.16); g.lineWidth = 1; circle(g, ego.x, ego.y, r.r * c0.s); g.stroke(); });
      g.setLineDash([]);
    }
    // lines: the quiet ones first, so the ones that matter lie on top
    for (const pass of [0, 1]) for (const x of E) {
      if (!x.g || (x.v >= 0.5) !== !!pass) continue;
      const e = x.e, q = x.g, lv = clamp(Math.round(e.level || 1), 1, 3);
      let col: string | Rgb = e.tone || PALE, al = (web && !e.tone && !focus ? [0, 0.3, 0.44, 0.64] : [0, 0.36, 0.56, 0.82])[lv], w = [0, 0.9, 1.4, 2.2][lv];
      if (e.focus) { col = INK; al = 0.96; w = 2.4; }
      else if (e.bridge) { col = INK; al = 0.82; w = 1.4; }
      else if (e.second) { al = 0.36; w = 0.9; }
      else if (e.among) { al *= 0.72; w *= 0.8; }
      if (e.kind === "subjects") { g.setLineDash([0.01, 5.5]); w = e.focus ? 2.6 : [0, 1.5, 1.9, 2.3][lv]; al = e.focus ? 1 : [0, 0.55, 0.72, 0.9][lv]; if (scene.quiet && !focus) { al *= 0.42; w *= 0.8; } } // on the whole map the bands carry this; the lines come up when something is chosen
      else if (e.kind === "award") g.setLineDash([5, 4]);
      g.strokeStyle = rgba(col, al * x.v); g.lineWidth = w;
      g.beginPath(); g.moveTo(q[0], q[1]); g.quadraticCurveTo(q[2], q[3], q[4], q[5]); g.stroke();
      g.setLineDash([]);
    }
    // light travelling along the lines in play: all of one person's own, or whatever is singled out on the map of everyone
    const choice = (!!focus && focus.kind !== "ego") || E.some((x) => x.e.on && !x.e.lit);
    if (!snap && alive && alive <= 70 && (!web || choice)) for (const x of E) {
      const e = x.e, q = x.g;
      if (!q || x.v < 0.9 || e.kind !== "papers" || x === G.flow || e.second) continue;
      const cnt = Math.min(e.level || 1, 3);
      for (let k = 0; k < cnt; k++) {
        const dir = (k + e.a + e.b) % 2 ? -1 : 1, u0 = ((((t * 0.1 * dir + k / cnt + (((e.a * 7 + e.b * 13) % 10) / 10)) % 1) + 1) % 1);
        for (let j = 0; j < 6; j++) {
          const u = u0 - (dir * j * 3.4) / q[6];
          if (u < 0 || u > 1) continue;
          const w = 1 - u;
          g.fillStyle = rgba(INK, 0.9 * (1 - j / 6)); circle(g, w * w * q[0] + 2 * w * u * q[2] + u * u * q[4], w * w * q[1] + 2 * w * u * q[3] + u * u * q[5], 1.7 - j * 0.2); g.fill();
        }
      }
    }
    // points
    const hotA = focus && focus.kind === "node" ? focus.hot : -1, pair = focus && focus.kind === "edge" ? focus.pair : null;
    for (const p of order) {
      const n = p.n, r = p.sr, a = p.a, hot = n.k === hotA || (!!pair && (n.k === pair[0] || n.k === pair[1])) || (!focus && !!n.chosen);
      if (n.ego) {
        // drawn by the particles, as that person's own fingerprint; someone with nothing to draw one from is a plain ring, so the centre is never empty
        if (plain) { g.fillStyle = rgba(n.tone, 0.16 * a); circle(g, p.sx, p.sy, r * 0.56); g.fill(); g.strokeStyle = rgba(n.tone, 0.9 * a); g.lineWidth = 1.5; circle(g, p.sx, p.sy, r * 0.56); g.stroke(); }
        continue;
      }
      if (a > 0.6) { const gr = g.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r * 3.2); gr.addColorStop(0, rgba(n.tone, 0.24 * a)); gr.addColorStop(1, rgba(n.tone, 0)); g.fillStyle = gr; circle(g, p.sx, p.sy, r * 3.2); g.fill(); }
      g.fillStyle = rgba(BG, 1); circle(g, p.sx, p.sy, r + 1.5); g.fill(); // a ring of the background keeps neighbours apart
      if (n.hollow) {
        if (n.dotted) g.setLineDash([2, 2.6]);
        g.strokeStyle = rgba(n.tone, 0.95 * a); g.lineWidth = 1.5; circle(g, p.sx, p.sy, Math.max(1.5, r - 0.75)); g.stroke();
        g.setLineDash([]);
      } else {
        g.fillStyle = rgba(n.tone, a); circle(g, p.sx, p.sy, r); g.fill();
        if (n.tone2) { g.fillStyle = rgba(n.tone2, a); g.beginPath(); g.arc(p.sx, p.sy, r, -Math.PI / 2, Math.PI / 2); g.closePath(); g.fill(); }
      }
      if (n.ring) { g.strokeStyle = rgba(INK, 0.9 * a); g.lineWidth = 1.2; circle(g, p.sx, p.sy, r + 3.6); g.stroke(); }
      if (n.open) { g.strokeStyle = rgba(n.tone, 0.7 * a); g.lineWidth = 1; g.setLineDash([1.5, 3]); circle(g, p.sx, p.sy, r + 4.5); g.stroke(); g.setLineDash([]); }
      if (hot) { g.setLineDash([2, 5]); g.lineDashOffset = snap ? 0 : -t * 7; g.strokeStyle = "rgba(255,255,255,.85)"; g.lineWidth = 1.2; circle(g, p.sx, p.sy, r + 8.5); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0; }
    }
    g.restore();
    names(g, scene);
  }

  // ----- names. Group titles first, then people, the most important first; a name that would sit on another waits
  // until there is room (zoom in, or point at it).
  const width = (g: CanvasRenderingContext2D, font: string, text: string) => {
    const k = `${font}|${text}`;
    let w = widths.get(k);
    if (w == null) { g.font = font; w = g.measureText(text).width; if (widths.size > 4000) widths.clear(); widths.set(k, w); }
    return w;
  };
  function write(g: CanvasRenderingContext2D, font: string, text: string, x: number, y: number, fill: string, align?: CanvasTextAlign) {
    g.font = font; g.textAlign = align || "left"; g.textBaseline = "middle";
    g.lineWidth = 3.5; g.strokeStyle = rgba(BG, 0.92); g.strokeText(text, x, y);
    g.fillStyle = fill; g.fillText(text, x, y);
  }
  function names(g: CanvasRenderingContext2D, scene: Scene) {
    const web = scene.kind === "web", small = box.w < 440, focus = F, ego = G.ego; // a phone: short titles, one name a group
    const taken: Box[] = [{ x: box.x + box.w - 46, y: box.y + box.h - 134, w: 46, h: 134 }]; // the zoom buttons sit on this corner of the map
    const inBox = (r: Box) => r.x >= box.x + 1 && r.y >= box.y + 1 && r.x + r.w <= box.x + box.w - 1 && r.y + r.h <= box.y + box.h - 1;
    const free = (r: Box) => !taken.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
    const pull = <T extends Box>(r: T): T => { r.x = clamp(r.x, box.x + 2, Math.max(box.x + 2, box.x + box.w - r.w - 2)); r.y = clamp(r.y, box.y + 2, Math.max(box.y + 2, box.y + box.h - r.h - 2)); return r; };
    // group titles: above the disc when there is room, else wherever round it no other group is in the way
    const TF = `600 13px ${SANS}`, SF = `12px ${SANS}`;
    if (web) {
      const discs = Array.from(DC.values()).filter((c) => !c.d.ghost);
      const onDisc = (r: Box, self: DiscAt) => { let pen = 0; for (const o of discs) { if (o === self) continue; const d = Math.hypot(o.sx - clamp(o.sx, r.x, r.x + r.w), o.sy - clamp(o.sy, r.y, r.y + r.h)); if (d < o.sr + 3) pen += o.sr + 3 - d; } return pen; };
      const outside = (r: Box) => Math.max(0, box.x + 2 - r.x) + Math.max(0, r.x + r.w - box.x - box.w + 2) + Math.max(0, box.y + 2 - r.y) + Math.max(0, r.y + r.h - box.y - box.h + 2);
      for (const c of discs) {
        const d = c.d;
        if (!d.title || c.sr < 18 || c.sx < box.x - c.sr || c.sx > box.x + box.w + c.sr || c.sy < box.y - c.sr || c.sy > box.y + box.h + c.sr) continue;
        const room = small ? clamp(c.sr * 3.2, 130, 190) : clamp(c.sr * 3.2, 190, 320), fits = (x: string) => width(g, TF, x) <= room, under = small ? "" : d.sub;
        let brief = d.short || d.title;
        while (brief.length > 6 && !fits(brief)) brief = `${brief.slice(0, -2).trimEnd().replace(/[·,]$/, "").trimEnd()}…`; // only a single very long subject is ever cut
        const texts = small ? [brief] : (fits(d.title) ? [d.title] : []).concat(brief === d.title ? [] : [brief]);
        let best: { r: Box; pen: number; text: string; tw: number; al: number; at: number; clear: boolean } | null = null;
        for (let ti = 0; ti < texts.length; ti++) {
          const text = texts[ti], tw = width(g, TF, text) + 14, w = Math.max(tw, under ? width(g, SF, under) : 0) + 8, h = under ? 34 : 20, k = 0.7071 * c.sr;
          const tries: Array<[x: number, y: number, al: number]> = [[c.sx - w / 2, c.sy - c.sr - h - 4, 0], [c.sx - w / 2, c.sy + c.sr + 5, 0], [c.sx + k + 2, c.sy - k - h, -1], [c.sx - k - 2 - w, c.sy - k - h, 1],
            [c.sx + k + 2, c.sy + k, -1], [c.sx - k - 2 - w, c.sy + k, 1], [c.sx + c.sr + 6, c.sy - h / 2, -1], [c.sx - c.sr - 6 - w, c.sy - h / 2, 1]];
          for (let i = 0; i < tries.length; i++) {
            const q = tries[i], r = { x: q[0], y: q[1], w, h }, over = onDisc(r, c), off = outside(r);
            if (!free(r)) continue;
            const pen = over * 3 + off * 6 + i * 2 + ti * 7 - (c.spot === i + ti * 8 ? 10 : 0); // a title stays where it was unless somewhere else is clearly better
            if (!best || pen < best.pen) best = { r, pen, text, tw, al: q[2], at: i + ti * 8, clear: !over };
          }
        }
        if (!best) continue;
        c.spot = best.at;
        const r = pull(best.r), a = clamp(c.a, 0.45, 1), x0 = best.al < 0 ? r.x + 4 : best.al > 0 ? r.x + r.w - 4 - best.tw : r.x + (r.w - best.tw) / 2;
        taken.push(r);
        if (!best.clear) { g.fillStyle = rgba(BG, 0.8); g.fillRect(r.x, r.y, r.w, r.h); }
        g.fillStyle = rgba(d.tone, a); circle(g, x0 + 4, r.y + 9, 4); g.fill();
        write(g, TF, best.text, x0 + 14, r.y + 9.5, rgba(INK, a));
        if (under) write(g, SF, under, best.al < 0 ? r.x + 4 : best.al > 0 ? r.x + r.w - 4 : r.x + r.w / 2, r.y + 25, rgba(MUTE, a), best.al < 0 ? "left" : best.al > 0 ? "right" : "center");
      }
    }
    // the names of one person's rings, each where its ring is emptiest
    if (ego && scene.rings.length && cam) {
      const s = cam.s;
      scene.rings.forEach((ring) => {
        const font = `500 12px ${SANS}`, w = width(g, font, ring.label) + 12, x = ego.x + Math.cos(ringAt) * ring.r * s, y = ego.y + Math.sin(ringAt) * ring.r * s;
        const r = { x: x - w / 2, y: y - 9, w, h: 18 };
        if (!inBox(r) || !free(r)) return;
        taken.push(r);
        g.fillStyle = rgba(BG, 0.9); g.fillRect(r.x, r.y, r.w, r.h);
        g.font = font; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = rgba(MUTE, ring.n ? 0.95 : 0.6); g.fillText(ring.label, x, y + 0.5);
      });
    }
    // people
    const hotA = focus && focus.kind === "node" ? focus.hot : -1, pair = focus && focus.kind === "edge" ? focus.pair : null, busy = !!focus && focus.kind !== "ego";
    const cand: Array<{ p: Point; n: SceneNode; must: boolean; pri: number }> = [];
    P.forEach((p) => {
      const n = p.n;
      p.lr = null; // where this person's name is written, once it is: see hit()
      if (!n.label || !p.lit || p.a < 0.5) return;
      if (p.sx < box.x - 20 || p.sx > box.x + box.w + 20 || p.sy < box.y - 20 || p.sy > box.y + box.h + 20) return;
      const must = n.k === hotA || !!(pair && (n.k === pair[0] || n.k === pair[1])) || !!n.ego || (!busy && !!n.chosen);
      cand.push({ p, n, must, pri: must ? 20 : busy ? 6 + Math.min(0.99, n.pri / 12) : n.pri });
    });
    cand.sort((a, b) => b.pri - a.pri || a.n.k - b.n.k);
    const used = new Map<number, number>(), lit: Point[] = [];
    P.forEach((p) => { if (p.a > 0.5 && !p.n.ego) lit.push(p); });
    const cover = (r: Box, self: Point) => { let c = 0; for (const q of lit) if (q !== self && q.sx + q.sr > r.x && q.sx - q.sr < r.x + r.w && q.sy + q.sr > r.y && q.sy - q.sr < r.y + r.h) c++; return c; };
    for (const { p, n, must, pri } of cand) {
      // on the map of everyone a group shows as many names as it has room for: more as you zoom in
      const c = web ? DC.get(n.g) ?? null : null;
      if (web && !must && pri < 5 && c) { const cap = Math.max(1, Math.floor((Math.PI * c.sr * c.sr) / 5400)); if ((used.get(n.g) || 0) >= cap) continue; }
      const NF = `${must ? "600 13px " : "500 12.5px "}${SANS}`, sub = n.sub && (!web || must || pri >= 5) ? n.sub : "";
      const nw = width(g, NF, n.label), sw = sub ? width(g, SF, sub) : 0, w = Math.max(nw, sw) + 6, h = sub ? 30 : 17;
      const gap = p.sr + (n.ego ? 9 : n.ring || n.open || must ? 9 : 4.5);
      const rx = c ? c.sx : ego ? ego.x : box.x + box.w / 2, ry = c ? c.sy : ego ? ego.y : box.y + box.h / 2, ang = Math.atan2(p.sy - ry, p.sx - rx), ca = Math.cos(ang), sa = Math.sin(ang);
      const spots: Array<Box & { al: CanvasTextAlign }> = [{ x: p.sx + gap, y: p.sy - h / 2, w, h, al: "left" }, { x: p.sx - gap - w, y: p.sy - h / 2, w, h, al: "right" }, { x: p.sx - w / 2, y: p.sy + gap, w, h, al: "center" }, { x: p.sx - w / 2, y: p.sy - gap - h, w, h, al: "center" }];
      const hz = ca >= 0 ? [0, 1] : [1, 0], vt = sa >= 0 ? [2, 3] : [3, 2];
      const tryIn = n.ego ? [2, 3, 0, 1] : Math.abs(ca) > 0.55 ? [hz[0], vt[0], vt[1], hz[1]] : [vt[0], hz[0], hz[1], vt[1]];
      if (p.side >= 0) { tryIn.splice(tryIn.indexOf(p.side), 1); tryIn.unshift(p.side); }
      const lead = web && !!c && !busy && (used.get(n.g) || 0) < (small ? 1 : 2); // a group's two most connected people are named even where it is crowded
      let best = -1, least = must || lead ? 99 : web ? 2 : 3;
      for (const k of tryIn) { const r = spots[k]; if (!inBox(r) || !free(r)) continue; const cv = cover(r, p); if (cv < least) { least = cv; best = k; if (!cv) break; } }
      let r = best >= 0 ? spots[best] : null;
      if (!r && must) r = pull(spots[tryIn[0]]);
      if (!r) { p.side = -1; continue; }
      p.side = best >= 0 ? best : p.side;
      taken.push(r);
      if (!n.ego) p.lr = r;
      if (web && c) used.set(n.g, (used.get(n.g) || 0) + 1);
      const tx = r.al === "left" ? r.x + 3 : r.al === "right" ? r.x + r.w - 3 : r.x + r.w / 2;
      if (must && !n.ego) { g.fillStyle = rgba(BG, 0.86); g.fillRect(r.x, r.y, r.w, r.h); }
      write(g, NF, n.label, tx, r.y + 8.5, must ? "#FFFFFF" : rgba(INK, clamp(p.a, 0, 1)), r.al);
      if (sub) write(g, SF, sub, tx, r.y + 22.5, rgba(MID, 0.95), r.al);
    }
  }

  // where a person is drawn now, in the stage's own pixels, or null when they are not on the map
  const spot = (k: number) => { const p = P.get(k); return p && cam ? { x: p.sx, y: p.sy, r: p.sr } : null; };
  return {
    set, step, draw, hit, hover, point, geometry, spot, zoomBy, panBy, reset, moved,
    /** The person at the centre has no fingerprint: a plain ring stands in for it. */
    plainEgo: (on: boolean) => { plain = on; },
    /** The font arrived after names were measured: measure them again. */
    forget: () => widths.clear(),
  };
}

// ---------------------------------------------------------------------------
// The particles, the pointer and the frame (Atlas: the map half of fingerprint.js)
// ---------------------------------------------------------------------------

const reduce = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

/** Null where there is no canvas to draw on. The page does not depend on it. */
export function createMapEngine(stage: HTMLElement, events: MapEngineEvents = {}): MapEngine | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none";
  let g: CanvasRenderingContext2D | null = null;
  try {
    g = canvas.getContext("2d");
  } catch {
    g = null;
  }
  if (!g) return null;
  const ctx = g;
  stage.insertBefore(canvas, stage.firstChild);
  /** The map's own box, where the stage is larger than its map. */
  const anchor = stage.querySelector<HTMLElement>("[data-map-anchor]");
  const face = anchor ?? stage;

  const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N), sd = new Float32Array(N), dl = new Float32Array(N);
  const lv = new Uint8Array(N), col = new Uint32Array(N), sr = new Uint8Array(N), grp = new Int16Array(N), pap = new Int16Array(N);
  // where each speck of dust belongs on the map: hd is the disc or ring it gathers in (-1: the open field), hx and hy its place there
  const hd = new Int16Array(N), hx = new Float32Array(N), hy = new Float32Array(N);
  for (let i = 0; i < N; i++) sd[i] = Math.random() * 6.283;

  const NM = createNetMap(getComputedStyle(stage).fontFamily || "system-ui, sans-serif");

  let still = reduce();
  let P: FingerprintPerson | null = null;
  let G: Geo | null = null;
  let web = false;
  /** Colour strings: for each colour, its four strengths. The person's themes first, then the dust and the flow, then each group colour as a map first asks for it. */
  let ST: string[] = [];
  let dustAt = 0, flowAt = 1;
  const tones = new Map<string, number>();
  let W = 0, H = 0, dpr = 1;
  let box: Box = { x: 0, y: 0, w: 1, h: 1 };
  let was: Box | null = null; // where the map's box was on the last frame
  let raf = 0, vis = true, fc = 0, placed = false, dead = false, formed: string | null = null;
  let mx: number | null = null, my: number | null = null;
  let shape = 0, seated = "", needSeat = false;
  let over: Hit | null = null, dragged = false;
  let shown: Scene | null = null; // the picture last handed over
  let down: { id: number; x: number; y: number; moved: boolean } | null = null;
  let tapped: { h: Hit | null; t: number } | null = null;
  const touch = new Map<number, [number, number]>();

  function colours(themes: ReadonlyArray<{ rgb: Rgb }>) {
    const list: Rgb[] = [...themes.map((t) => t.rgb), ATLAS_PALETTE[DUST]!, ATLAS_PALETTE[FLOW]!];
    dustAt = themes.length;
    flowAt = themes.length + 1;
    ST = [];
    tones.clear();
    for (const c of list) for (const a of ALPHA) ST.push(`rgba(${c.join(",")},${a})`);
  }
  /** A group's colour among the particle colours, added the first time a map asks for it. */
  function toneAt(c: Rgb): number {
    const key = c.join(",");
    let at = tones.get(key);
    if (at == null) { at = ST.length / 4; for (const a of ALPHA) ST.push(`rgba(${key},${a})`); tones.set(key, at); }
    return at;
  }
  colours([]);

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(3e6 / (w * h))));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    W = w;
    H = h;
  }
  function measure() {
    if (stage.clientWidth !== W || stage.clientHeight !== H) resize();
    if (anchor && anchor.isConnected) {
      const a = anchor.getBoundingClientRect(), s = stage.getBoundingClientRect();
      box = { x: a.left - s.left, y: a.top - s.top, w: a.width, h: a.height };
    } else box = { x: 0, y: 0, w: W || 1, h: H || 1 };
  }
  // wide, square or tall: the layout of the map of everyone follows it
  const wide = () => { const w = box.w / Math.max(1, box.h); return w > 1.25 ? 1.5 : w < 0.85 ? 0.7 : 1; };
  function shapeCheck() {
    if (!W) return;
    const now = wide();
    if (now === shape) return;
    shape = now;
    events.onShape?.(box.w / Math.max(1, box.h));
  }

  // Lay the particles out for this person: angle = theme, ring = year, dashes = papers (as `atlas-engine.ts` does for the fingerprint itself).
  function formPrint(person: FingerprintPerson, geom: Geo) {
    const R = rng(7 + (person.seed ?? hash32(person.id) % 100000) * 131), span = Math.max(1, geom.last - geom.first);
    const wob = Math.min(0.011, 0.26 / span), jit = Math.min(0.012, 0.24 / span), live = geom.live, arcs = geom.arcs;
    const put = (i: number, k: number, ang: number, rr: number, yi: number) => {
      const r = rr + wob * Math.sin(ang * 6 + yi * 1.7) + (R() - 0.5) * jit, a = ang - Math.PI / 2 + TW * r;
      nx[i] = Math.cos(a) * r; ny[i] = Math.sin(a) * r; grp[i] = k; col[i] = k;
    };
    const cells: Array<[number, number, number]> = [];
    const seen = new Set<number>();
    let ws = 0;
    for (const p of live) {
      const id = p.k * 10000 + p.year;
      if (!seen.has(id)) { seen.add(id); ws += (arcs[p.k][1] - arcs[p.k][0]) * ringOf(geom, p.year); cells.push([p.k, p.year, ws]); }
    }
    // few papers: fewer, solid ridges; many papers: many fine ridges
    const per = Math.max(4, Math.min(22, Math.floor((N * 0.46) / Math.max(1, live.length)))), nP = Math.min(N, live.length * per);
    const nR = cells.length ? Math.max(0, Math.min(Math.floor(N * 0.62), N - nP - Math.floor(N * 0.08))) : 0;
    let i = 0;
    for (; i < nR; i++) {
      const w = R() * ws;
      let c = cells[0];
      for (const q of cells) { c = q; if (q[2] >= w) break; }
      const a = arcs[c[0]];
      put(i, c[0], a[0] + R() * (a[1] - a[0]), ringOf(geom, c[1]), c[1] - geom.first);
      lv[i] = 1; pap[i] = -1;
    }
    live.forEach((p, pi) => {
      const a = arcs[p.k], rr = ringOf(geom, p.year), sp = a[1] - a[0], hlf = Math.min(sp / 2, 0.09 / (0.35 + rr)), ac = a[0] + hlf + R() * (sp - 2 * hlf);
      for (let m = 0; m < per && i < N; m++, i++) { put(i, p.k, ac + (R() * 2 - 1) * hlf, rr, p.year - geom.first); lv[i] = 2; pap[i] = pi; }
    });
    for (; i < N; i++) { const a = R() * 6.283, r = 1.08 + Math.sqrt(R()) * 0.2; nx[i] = Math.cos(a) * r; ny[i] = Math.sin(a) * r; grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; }
  }
  // The map: one particle in five keeps the person's fingerprint, drawn small at their place. The rest become star dust,
  // and a share of the dust is held ready to flow along whichever line is in focus.
  function formNet() {
    const R = rng(733);
    let kept = 0;
    for (let i = 0; i < N; i++) {
      if (!web && P && i % 5 === 0 && grp[i] >= 0) { sr[i] = 0; kept++; continue; }
      sr[i] = i % 5 === 1 ? 2 : 1; nx[i] = (R() - 0.5) * 2.5; ny[i] = (R() - 0.5) * 2.5; grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; dl[i] = R(); hd[i] = -1;
    }
    NM.plainEgo(!kept);
    needSeat = true;
  }
  // Give the dust its places for this map: most of it gathers in the groups' discs (more in the larger ones) or along
  // the rings round one person; the rest stays a quiet field. Decided once for each set of discs or rings, so the
  // same map always looks the same.
  function seat() {
    const Gm = NM.geometry(), R = rng(911), bins = Gm.kind === "web" ? Gm.discs.map((d) => d.w) : Gm.rings.map((r) => r.w), sum = bins.reduce((a, c) => a + c, 0);
    const share = !sum ? 0 : Gm.kind === "web" ? 0.84 : 0.5;
    for (let i = 0; i < N; i++) {
      const u = R(), a = R() * 6.2832, q = R();
      if (sr[i] === 0) continue;
      if (u >= share) { hd[i] = -1; continue; }
      let w = (u / share) * sum, k = 0;
      while (k < bins.length - 1 && w > bins[k]) { w -= bins[k]; k++; }
      hd[i] = k;
      if (Gm.kind === "web") { const rad = Math.sqrt(q) * 0.97; hx[i] = Math.cos(a) * rad; hy[i] = Math.sin(a) * rad; }
      else { hx[i] = a; hy[i] = (q - 0.5) * 2; }
    }
    needSeat = false;
  }
  function form() {
    if (!web && P && G) formPrint(P, G);
    else for (let i = 0; i < N; i++) { grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; nx[i] = 0; ny[i] = 0; }
    formNet();
    if (!placed) { for (let j = 0; j < N; j++) { x[j] = Math.random() * (W || 1200); y[j] = Math.random() * (H || 700); } placed = true; }
  }

  function draw(now: number) {
    if (!W) return;
    fc++;
    measure(); // a map can stay in view while its page scrolls, so where it is drawn is read every frame
    const t = still ? 0 : now / 1000, b = box, cx = b.x + b.w / 2, cy = b.y + b.h / 2, push = 0.18;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    // a map that stays in view while its page scrolls moves down its stage: the particles move with it, not after it
    if (was && b.w === was.w && b.h === was.h && (b.x !== was.x || b.y !== was.y)) { const sx = b.x - was.x, sy = b.y - was.y; for (let i = 0; i < N; i++) { x[i] += sx; y[i] += sy; } }
    was = { x: b.x, y: b.y, w: b.w, h: b.h };
    if (fc % 15 === 1) shapeCheck();
    // the map moves everything one step and says where the discs, the rings and the flowing line are now
    NM.step(now, b, still);
    const Gm = NM.geometry(), EG = Gm.ego, FL = Gm.flow ? Gm.flow.g : null, discs = Gm.discs, rings = Gm.rings;
    if (Gm.seat !== seated) { seated = Gm.seat; needSeat = true; }
    if (needSeat) seat();
    const discPc = discs.map((d) => toneAt(d.tone));
    const bx0 = b.x, by0 = b.y, bx1 = b.x + b.w, by1 = b.y + b.h;
    let last = "";
    for (let i = 0; i < N; i++) {
      let tx: number, ty: number, L: number = lv[i], pc: number = col[i];
      const q = sr[i], home = hd[i];
      if (q === 0 && EG) { tx = EG.x + nx[i] * EG.r; ty = EG.y + ny[i] * EG.r; }
      else if (q === 2 && FL) {
        // the line in focus flows: a drawn line end to end (shared subjects without a joint paper carry nothing, so they never get here)
        const l = FL, p = (dl[i] + t * (0.2 + 0.016 * sd[i])) % 1, vsb = 0.8;
        let u = 0, amp = 0;
        if (p >= vsb || sd[i] > 6.283 * Math.min(1, l[6] / 230)) L = -1; // out of sight while it returns to the start; a short line carries fewer
        else { u = p / vsb; amp = 3.5 * Math.sin(Math.PI * u); L = i % 3 ? 1 : 2; pc = flowAt; }
        const uu = i % 2 ? 1 - u : u, w = 1 - uu, wob = amp * Math.sin(u * 9 + sd[i] + t * 0.6);
        tx = w * w * l[0] + 2 * w * uu * l[2] + uu * uu * l[4] + l[7] * wob; ty = w * w * l[1] + 2 * w * uu * l[3] + uu * uu * l[5] + l[8] * wob;
      } else if (home >= 0 && web && discs[home]) {
        // a group's cloud: the dust that belongs to it, in its colour, dimmer when the group is not the one being looked at
        const c = discs[home];
        tx = c.x + hx[i] * c.r + 5 * Math.sin(t * 0.21 + sd[i]); ty = c.y + hy[i] * c.r + 5 * Math.cos(t * 0.17 + sd[i] * 1.7);
        pc = discPc[home]; L = !c.lit ? ((i & 3) === 0 ? 0 : -1) : (i & 7) === 0 ? 1 : 0;
      } else if (home >= 0 && !web && EG && rings[home]) {
        // one person's rings: dust runs slowly round each, alternate rings in opposite directions
        const a = hx[i] + t * 0.018 * (home % 2 ? -1 : 1), rad = rings[home].r + hy[i] * 5;
        tx = EG.x + Math.cos(a) * rad; ty = EG.y + Math.sin(a) * rad; L = (i & 7) === 0 ? 1 : 0;
      } else {
        // a quiet field: some dust stays out of sight
        tx = cx + (nx[i] * b.w) / 2 + 14 * Math.sin(t * 0.2 + sd[i]); ty = cy + (ny[i] * b.h) / 2 + 10 * Math.cos(t * 0.17 + sd[i] * 1.7);
        L = i % 5 >= 3 ? -1 : (i & 15) === 0 ? 1 : 0;
      }
      if (still) { x[i] = tx; y[i] = ty; }
      else {
        vx[i] = (vx[i] + (tx - x[i]) * 0.055) * 0.83; vy[i] = (vy[i] + (ty - y[i]) * 0.055) * 0.83;
        if (mx != null && my != null) { const dx = x[i] - mx, dy = y[i] - my, d2 = dx * dx + dy * dy; if (d2 < 6400 && d2 > 1) { const f = ((1 - d2 / 6400) * push) / Math.sqrt(d2); vx[i] += dx * f; vy[i] += dy * f; } }
        x[i] += vx[i]; y[i] += vy[i];
      }
      if (L < 0) continue;
      // a zoomed map stays inside its frame: the dust that has a place on it, and the fingerprint at its centre
      if ((q === 0 || hd[i] >= 0) && (x[i] < bx0 || x[i] > bx1 || y[i] < by0 || y[i] > by1)) continue;
      if (L > 3) L = 3;
      const s = ST[pc * 4 + L], z = SZ[L];
      if (s !== last) { ctx.fillStyle = s; last = s; }
      ctx.fillRect(x[i] - z / 2, y[i] - z / 2, z, z);
    }
    NM.draw(ctx, t);
  }

  function frame(now: number) {
    raf = 0;
    if (dead || !stage.isConnected || !vis) return;
    draw(now);
    // (a listener may have asked for the next frame already, by handing over a new picture while this one was drawn)
    if (!still && !raf && !dead) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !dead && stage.isConnected) raf = requestAnimationFrame(frame); }

  const inMap = () => mx != null && my != null && mx >= box.x && mx <= box.x + box.w && my >= box.y && my <= box.y + box.h;
  const onControl = (e: Event) => { const el = e.target as Element | null; return !!(el && el.closest && el.closest("button,a,input,select,table,details,label")); };
  function look() {
    face.style.cursor = down && down.moved ? "grabbing" : over ? "pointer" : "default";
    face.style.touchAction = NM.moved() ? "none" : "pan-y";
  }
  function onMove(e: PointerEvent | MouseEvent): Hit | null {
    const r = stage.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    const id = "pointerId" in e ? e.pointerId : -1, kind = "pointerType" in e ? e.pointerType : "";
    const at = touch.get(id);
    if (at) {
      if (touch.size === 2) {
        // two fingers: the map grows or shrinks about the point between them
        const other = Array.from(touch.entries()).find((q) => q[0] !== id)![1], d0 = Math.hypot(at[0] - other[0], at[1] - other[1]) || 1, d1 = Math.hypot(px - other[0], py - other[1]) || 1;
        NM.zoomBy(d1 / d0, (px + other[0]) / 2, (py + other[1]) / 2);
        if (down) down.moved = true;
      }
      touch.set(id, [px, py]);
    }
    if (down && id === down.id && touch.size < 2) {
      if (!down.moved && Math.hypot(px - down.x, py - down.y) > 5 && (kind !== "touch" || NM.moved())) {
        down.moved = true;
        try { stage.setPointerCapture(id); } catch { /* not every browser lets an element take the pointer */ }
      }
      if (down.moved) { NM.panBy(px - (mx ?? px), py - (my ?? py)); mx = px; my = py; look(); if (still) kick(); return null; }
    }
    mx = px; my = py;
    const h = onControl(e) ? null : NM.hit(px, py);
    if (NM.hover(h)) { over = h; events.onHover?.(h); look(); if (still) kick(); }
    return h;
  }
  function onLeave() {
    mx = null; my = null;
    if (over) { over = null; NM.hover(null); events.onHover?.(null); look(); }
    if (still) kick();
  }
  function onDown(e: PointerEvent) {
    if (onControl(e) || (e.button != null && e.button > 0)) return;
    const r = stage.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    if (px < box.x || px > box.x + box.w || py < box.y || py > box.y + box.h) return;
    if (e.pointerType === "touch") touch.set(e.pointerId, [px, py]);
    down = { id: e.pointerId, x: px, y: py, moved: false };
    mx = px; my = py; dragged = false;
  }
  function onUp(e: PointerEvent) {
    touch.delete(e.pointerId);
    if (down && e.pointerId === down.id) { dragged = down.moved; down = null; look(); }
  }
  // twice on a person selects them twice (the screen opens their own map); twice on open ground comes closer. The
  // first click may already have moved the map, so the second acts on what the first one landed on, not on what is
  // under the pointer by then.
  function onTap(e: MouseEvent) {
    if (onControl(e)) return;
    if (dragged) { dragged = false; return; } // the end of a drag is not a choice
    if (e.detail > 1 && tapped && performance.now() - tapped.t < 700) {
      const first = tapped.h;
      tapped = null;
      onMove(e);
      if (first && first.kind === "node") events.onPick?.({ kind: "node", k: first.k, dbl: true });
      else if (!first && inMap()) { NM.zoomBy(1.6, mx, my); look(); if (still) kick(); }
      return;
    }
    const h = onMove(e);
    if (!inMap()) return;
    tapped = { h, t: performance.now() };
    events.onPick?.(h); // a point, a line, a group, or the open map (which lets go of what was chosen)
  }
  // the map grows and shrinks with a pinch, or with Ctrl or Cmd and the wheel: a plain wheel still scrolls the page
  function onWheel(e: WheelEvent) {
    if (!(e.ctrlKey || e.metaKey)) return;
    const r = stage.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
    if (px < box.x || px > box.x + box.w || py < box.y || py > box.y + box.h) return;
    e.preventDefault();
    NM.zoomBy(Math.exp(-Math.max(-30, Math.min(30, e.deltaY)) * 0.012), px, py);
    look();
    if (still) kick();
  }

  stage.addEventListener("pointermove", onMove);
  stage.addEventListener("pointerleave", onLeave);
  stage.addEventListener("click", onTap);
  stage.addEventListener("pointerdown", onDown);
  stage.addEventListener("pointerup", onUp);
  stage.addEventListener("pointercancel", onUp);
  stage.addEventListener("wheel", onWheel, { passive: false });
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { resize(); measure(); shapeCheck(); if (still) kick(); }) : null;
  ro?.observe(stage);
  const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((es) => { vis = es[0]?.isIntersecting ?? true; if (vis) kick(); }) : null;
  io?.observe(face);
  // names are measured to keep them off one another: once the page's font has arrived, measure again
  const fonts = "fonts" in document && document.fonts && typeof document.fonts.addEventListener === "function" ? document.fonts : null;
  const onFonts = () => { if (dead) return; NM.forget(); if (still) kick(); };
  fonts?.addEventListener("loadingdone", onFonts);

  resize();
  measure();
  // a quiet field of dust until the first picture arrives
  form();
  formed = "";
  shapeCheck();
  look();

  return {
    set(scene, person = null) {
      if (dead) return;
      still = reduce();
      const nowWeb = !!scene && scene.kind === "web", who = scene && !nowWeb ? person : null;
      web = nowWeb;
      if (P !== who) { P = who; G = who ? geo(who) : null; formed = null; colours(who?.themes ?? []); }
      resize();
      measure();
      const key = web ? "web" : P ? P.id : "";
      if (formed !== key) { form(); formed = key; }
      // (the same picture handed over again is not a new one: the pointer and the lists keep what they are on)
      if (scene !== shown) {
        shown = scene;
        NM.set(scene, still);
        if (over) { over = null; events.onHover?.(null); }
      }
      look();
      if (still) { vx.fill(0); vy.fill(0); }
      kick();
    },
    point(at) {
      if (dead) return;
      if (NM.point(at ?? null) && still) kick();
    },
    zoom(what) {
      if (dead) return;
      if (what === "fit") NM.reset();
      else NM.zoomBy(what === "in" ? 1.5 : 1 / 1.5);
      look();
      if (still) kick();
    },
    spot: (k) => NM.spot(k),
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      io?.disconnect();
      fonts?.removeEventListener("loadingdone", onFonts);
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
      stage.removeEventListener("click", onTap);
      stage.removeEventListener("pointerdown", onDown);
      stage.removeEventListener("pointerup", onUp);
      stage.removeEventListener("pointercancel", onUp);
      stage.removeEventListener("wheel", onWheel);
      face.style.cursor = "";
      face.style.touchAction = "";
      touch.clear();
      down = null;
      over = null;
      shown = null;
      NM.set(null, true);
      canvas.remove();
    },
  };
}
