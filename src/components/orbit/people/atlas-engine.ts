/**
 * A person's fingerprint, drawn in particles as Atlas draws it (ported from
 * Atlas v2, `assets/fingerprint.js`). Browser only: it owns one canvas
 * inside the stage it is given, and nothing else on the page.
 *
 * The angle is the theme, the ring is the year (the oldest at the centre),
 * a dash is a paper, and the brightest dashes are papers the person led.
 *
 * The Connections maps are drawn by `connections/map-engine.ts`, which
 * shares the particle sizes and the seeded random numbers kept here.
 *
 * Under reduced motion nothing moves: the picture is drawn once for each
 * change. It is decoration for the words and lists beside it, which say
 * everything it does. It never writes anything.
 */
import { ATLAS_PALETTE, DUST, geo, probe, ringOf, TW, type FingerprintPerson, type Geo, type Rgb } from "@/lib/orbit/atlas/geometry";
import { hash32 } from "@/lib/orbit/ring";

/** How many particles a drawing has, their sizes and strengths by brightness, and the seeded random numbers that lay them out. The Connections map (`connections/map-engine.ts`) draws with the same ones. */
export const N = Math.round(4200 * 1.6);
export const SZ = [1.1, 1.4, 1.8, 2.6] as const;
export const ALPHA = [0.16, 0.44, 0.8, 1] as const;

export type EngineInput = { mode: "print"; person: FingerprintPerson; /** A theme drawn alone, the rest dimmed. */ theme: number | null; /** 0 every paper, 1 only those the person led, 2 only the others. */ who: 0 | 1 | 2 };

export type EngineEvents = {
  /** The theme and year under the pointer. Null when the pointer is on nothing. */
  onHover?: (at: { kind: "theme"; k: number; y: number } | null) => void;
  onPick?: (at: { kind: "theme"; k: number }) => void;
};

export type Engine = { set: (input: EngineInput) => void; destroy: () => void };

export const rng = (seed: number) => {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Null where there is no canvas to draw on. The page does not depend on it. */
export function createAtlasEngine(stage: HTMLElement, events: EngineEvents = {}): Engine | null {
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

  const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N);
  const lv = new Uint8Array(N), col = new Uint32Array(N), grp = new Int16Array(N), pap = new Int16Array(N);

  const still = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

  let input: EngineInput | null = null;
  let P: FingerprintPerson | null = null;
  let G: Geo | null = null;
  let LD = new Uint8Array(0);
  /** Colour strings: for each colour, its four strengths. Themes first, then the dust. */
  let ST: string[] = [];
  let dustAt = 0;
  let W = 0, H = 0, dpr = 1;
  let raf = 0, vis = true, placed = false, formed = "", dead = false;
  let mx: number | null = null, my: number | null = null;
  let hov: { k: number; y: number } | null = null;

  function colours(themes: ReadonlyArray<{ rgb: Rgb }>) {
    const list: Rgb[] = [...themes.map((t) => t.rgb), ATLAS_PALETTE[DUST]!];
    dustAt = themes.length;
    ST = [];
    for (const c of list) for (const a of ALPHA) ST.push(`rgba(${c.join(",")},${a})`);
  }

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, Math.sqrt(3e6 / (w * h))));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    W = w;
    H = h;
  }

  // Lay the particles out for this person: angle = theme, ring = year, dashes = papers.
  function formPrint() {
    if (!P || !G) return;
    const geom = G;
    const R = rng(7 + (P.seed ?? hash32(P.id) % 100000) * 131), span = Math.max(1, geom.last - geom.first);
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
      if (!seen.has(id)) { seen.add(id); ws += (arcs[p.k]![1] - arcs[p.k]![0]) * ringOf(geom, p.year); cells.push([p.k, p.year, ws]); }
    }
    // few papers: fewer, solid ridges; many papers: many fine ridges
    const per = Math.max(4, Math.min(22, Math.floor((N * 0.46) / Math.max(1, live.length)))), nP = Math.min(N, live.length * per);
    const nR = cells.length ? Math.max(0, Math.min(Math.floor(N * 0.62), N - nP - Math.floor(N * 0.08))) : 0;
    let i = 0;
    for (; i < nR; i++) {
      const w = R() * ws;
      let c = cells[0]!;
      for (const q of cells) { c = q; if (q[2] >= w) break; }
      const a = arcs[c[0]]!;
      put(i, c[0], a[0] + R() * (a[1] - a[0]), ringOf(geom, c[1]), c[1] - geom.first);
      lv[i] = 1; pap[i] = -1;
    }
    live.forEach((p, pi) => {
      const a = arcs[p.k]!, rr = ringOf(geom, p.year), sp = a[1] - a[0], hlf = Math.min(sp / 2, 0.09 / (0.35 + rr)), ac = a[0] + hlf + R() * (sp - 2 * hlf);
      for (let m = 0; m < per && i < N; m++, i++) { put(i, p.k, ac + (R() * 2 - 1) * hlf, rr, p.year - geom.first); lv[i] = 2; pap[i] = pi; }
    });
    for (; i < N; i++) { const a = R() * 6.283, r = 1.08 + Math.sqrt(R()) * 0.2; nx[i] = Math.cos(a) * r; ny[i] = Math.sin(a) * r; grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; }
    LD = new Uint8Array(live.length);
    live.forEach((p, pi) => { if (p.led) LD[pi] = 1; });
  }
  function form() {
    if (P && G) formPrint();
    else for (let i = 0; i < N; i++) { grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; nx[i] = 0; ny[i] = 0; }
    if (!placed) { for (let j = 0; j < N; j++) { x[j] = Math.random() * (W || 1200); y[j] = Math.random() * (H || 700); } placed = true; }
  }

  function draw(now: number) {
    if (!input || !W) return;
    const t = still ? 0 : now / 1000, cx = W / 2, cy = H / 2, R = (Math.min(W, H) / 2) * 0.84;
    const sel = input.theme != null ? input.theme : -1;
    const who = input.who;
    const dc = Math.cos(t * 0.03), ds = Math.sin(t * 0.03), push = 0.5, hk = hov ? hov.k : -1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    let last = "";
    for (let i = 0; i < N; i++) {
      let tx: number, ty: number, L: number = lv[i]!;
      const pc: number = col[i]!;
      const k = grp[i]!;
      if (k < 0) { tx = cx + (nx[i]! * dc - ny[i]! * ds) * R; ty = cy + (nx[i]! * ds + ny[i]! * dc) * R; }
      else {
        const s = k === sel ? 1.04 : 1;
        tx = cx + nx[i]! * R * s; ty = cy + ny[i]! * R * s;
        if (sel < 0) { if (k === hk) L = L + 1; }
        else if (k !== sel) L = 0;
        else L = L + 1;
        // led papers shine; co-authored ones when only those are asked for
        if (pap[i]! >= 0 && L > 0) { const ld = LD[pap[i]!]; if (who && (who === 1) !== !!ld) L = 0; else if (ld || who === 2) L++; }
      }
      if (still) { x[i] = tx; y[i] = ty; }
      else {
        vx[i] = (vx[i]! + (tx - x[i]!) * 0.055) * 0.83; vy[i] = (vy[i]! + (ty - y[i]!) * 0.055) * 0.83;
        if (mx != null && my != null) { const dx = x[i]! - mx, dy = y[i]! - my, d2 = dx * dx + dy * dy; if (d2 < 6400 && d2 > 1) { const f = ((1 - d2 / 6400) * push) / Math.sqrt(d2); vx[i] = vx[i]! + dx * f; vy[i] = vy[i]! + dy * f; } }
        x[i] = x[i]! + vx[i]!; y[i] = y[i]! + vy[i]!;
      }
      if (L > 3) L = 3;
      const s = ST[pc * 4 + L]!, z = SZ[L]!;
      if (s !== last) { ctx.fillStyle = s; last = s; }
      ctx.fillRect(x[i]! - z / 2, y[i]! - z / 2, z, z);
    }
    if (!G || !G.live.length) return;
    // the year axis (a curl in the empty wedge) and its two labels, then the ring under the pointer
    const ax = Math.PI * 2 - 0.15 - Math.PI / 2;
    ctx.font = `12px ${MONO}`; ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(169,180,204,.35)"; ctx.beginPath();
    for (let j = 0; j <= 24; j++) { const r = 0.14 + (0.9 * j) / 24, a = ax + TW * r, px = cx + Math.cos(a) * r * R, py = cy + Math.sin(a) * r * R; if (j) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.stroke();
    ctx.fillStyle = "rgba(201,209,227,.95)"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const yy of G.first === G.last ? [G.first] : [G.first, G.last]) { const r = yy === G.first ? 0.05 : 1.1, a = ax + TW * r; ctx.fillText(String(yy), cx + Math.cos(a) * r * R, cy + Math.sin(a) * r * R); }
    if (hov && sel < 0 && G.arcs[hov.k]) {
      const r = ringOf(G, hov.y), a = G.arcs[hov.k]!;
      ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.beginPath(); ctx.arc(cx, cy, r * R, a[0] - Math.PI / 2 + TW * r, a[1] - Math.PI / 2 + TW * r); ctx.stroke();
    }
  }

  function frame(now: number) {
    raf = 0;
    if (dead || !stage.isConnected || !vis) return;
    draw(now);
    if (!still) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !dead && stage.isConnected) raf = requestAnimationFrame(frame); }

  function onMove(e: PointerEvent): { kind: "theme"; k: number; y: number } | null {
    if (!input || !G) return null;
    const r = stage.getBoundingClientRect();
    mx = e.clientX - r.left; my = e.clientY - r.top;
    const R = (Math.min(W, H) / 2) * 0.84, h = probe(G, mx - W / 2, my - H / 2, R);
    const key = h ? `${h.k}|${h.y}` : "";
    if (key !== (hov ? `${hov.k}|${hov.y}` : "")) { hov = h; events.onHover?.(h ? { kind: "theme", ...h } : null); if (still) kick(); }
    return h ? { kind: "theme", ...h } : null;
  }
  function onLeave() { mx = null; my = null; if (hov) { hov = null; events.onHover?.(null); } if (still) kick(); }
  function onTap(e: MouseEvent) {
    const target = e.target as Element | null;
    if (target?.closest?.("button,a,input,select,table,details,label")) return;
    const h = onMove(e as PointerEvent);
    if (h) events.onPick?.({ kind: "theme", k: h.k });
  }

  stage.addEventListener("pointermove", onMove);
  stage.addEventListener("pointerleave", onLeave);
  stage.addEventListener("click", onTap);
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { resize(); kick(); }) : null;
  ro?.observe(stage);
  const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((es) => { vis = es[0]?.isIntersecting ?? true; if (vis) kick(); }) : null;
  io?.observe(stage);

  return {
    set(next) {
      input = next;
      const person = next.person;
      if (P !== person) { P = person; G = geo(person); hov = null; formed = ""; }
      colours(person.themes);
      resize();
      const key = `print|${person.id}`;
      if (formed !== key) { form(); formed = key; }
      if (still) { vx.fill(0); vy.fill(0); }
      kick();
    },
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      io?.disconnect();
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
      stage.removeEventListener("click", onTap);
      canvas.remove();
    },
  };
}
