/**
 * The particle drawing, as Atlas draws it (ported from Atlas v2,
 * `assets/fingerprint.js`): "print", a person's fingerprint, and "net", the
 * co-author map around them. Browser only: it owns one canvas inside the
 * stage it is given, and nothing else on the page.
 *
 * Fingerprint: the angle is the theme, the ring is the year (the oldest at
 * the centre), a dash is a paper, and the brightest dashes are papers the
 * person led.
 *
 * Map: a point for each investigator, a thread where accepted papers are
 * shared, a dotted line where subjects are shared with no joint paper. The
 * chosen person is drawn as their own small fingerprint.
 *
 * Under reduced motion nothing moves: the picture is drawn once for each
 * change. It is decoration for the words and lists beside it, which say
 * everything it does. It never writes anything.
 */
import { ATLAS_PALETTE, DUST, FLOW, geo, probe, ringOf, TW, type FingerprintPerson, type Geo, type Rgb } from "@/lib/orbit/atlas/geometry";
import { surnameOf, type Net, type NetLine, type NetModel } from "@/lib/orbit/atlas/network";
import { hash32 } from "@/lib/orbit/ring";

const N = Math.round(4200 * 1.6);
const SZ = [1.1, 1.4, 1.8, 2.6] as const;
const ALPHA = [0.16, 0.44, 0.8, 1] as const;
const TURN = 6.2832;

export type EngineInput =
  | { mode: "print"; person: FingerprintPerson; /** A theme drawn alone, the rest dimmed. */ theme: number | null; /** 0 every paper, 1 only those the person led, 2 only the others. */ who: 0 | 1 | 2 }
  | { mode: "net"; person: FingerprintPerson | null; net: Net; model: NetModel; /** A person pointed at from the list beside the map. */ focus: number | null };

export type EngineEvents = {
  /** The theme and year, or the person, under the pointer. Null when the pointer is on nothing. */
  onHover?: (at: { kind: "theme"; k: number; y: number } | { kind: "person"; index: number } | null) => void;
  onPick?: (at: { kind: "theme"; k: number } | { kind: "person"; index: number }) => void;
};

export type Engine = { set: (input: EngineInput) => void; destroy: () => void };

type Line = NetLine & { len: number; x0: number; y0: number; x1: number; y1: number; nx: number; ny: number; cx: number; cy: number; bridge: boolean; lit: boolean };

const rng = (seed: number) => {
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

  const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N), nx = new Float32Array(N), ny = new Float32Array(N), sd = new Float32Array(N), dl = new Float32Array(N);
  const lv = new Uint8Array(N), col = new Uint32Array(N), sr = new Uint8Array(N), grp = new Int16Array(N), pap = new Int16Array(N);
  for (let i = 0; i < N; i++) sd[i] = Math.random() * 6.283;

  const still = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const style = getComputedStyle(stage);
  const SANS = style.fontFamily || "system-ui, sans-serif";
  const MONO = 'ui-monospace, "SF Mono", Menlo, monospace';

  let input: EngineInput | null = null;
  let P: FingerprintPerson | null = null;
  let G: Geo | null = null;
  let LD = new Uint8Array(0);
  /** Colour strings: for each colour, its four strengths. Themes first, then the dust and the flow. */
  let ST: string[] = [];
  let dustAt = 0;
  let flowAt = 1;
  let W = 0, H = 0, dpr = 1;
  let raf = 0, vis = true, placed = false, formed = "", dead = false;
  let mx: number | null = null, my: number | null = null;
  let hov: { k: number; y: number } | null = null;
  let hn = -1;
  // the map
  const NX: number[] = [], NY: number[] = [], NR: number[] = [];
  let mxp = 1;

  function colours(themes: ReadonlyArray<{ rgb: Rgb }>) {
    const list: Rgb[] = [...themes.map((t) => t.rgb), ATLAS_PALETTE[DUST]!, ATLAS_PALETTE[FLOW]!];
    dustAt = themes.length;
    flowAt = themes.length + 1;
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
  // The map: one particle in five keeps the chosen person's fingerprint, drawn small at their place. The rest become star dust,
  // and a share of the dust is held ready to flow along whichever line is in focus.
  function formNet() {
    const R = rng(733);
    for (let i = 0; i < N; i++) {
      if (P && i % 5 === 0 && grp[i]! >= 0) { sr[i] = 0; continue; }
      sr[i] = i % 5 === 1 ? 2 : 1; nx[i] = (R() - 0.5) * 2.5; ny[i] = (R() - 0.5) * 2.5; grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; dl[i] = R();
    }
  }
  function form() {
    if (P && G) formPrint();
    else for (let i = 0; i < N; i++) { grp[i] = -1; pap[i] = -1; lv[i] = 0; col[i] = dustAt; nx[i] = 0; ny[i] = 0; }
    if (input?.mode === "net") formNet(); else sr.fill(0);
    if (!placed) { for (let j = 0; j < N; j++) { x[j] = Math.random() * (W || 1200); y[j] = Math.random() * (H || 700); } placed = true; }
  }

  // where each person sits on the map, and how large their point is
  function netGeo(net: Net, ei: number) {
    const cx = W / 2, cy = H / 2;
    const hy = Math.max(70, H / 2 - 44), hx = Math.max(70, Math.min(W / 2 - 66, hy * 1.6));
    net.people.forEach((p, k) => {
      NX[k] = cx + net.pos[k]![0] * hx;
      NY[k] = cy + net.pos[k]![1] * hy;
      NR[k] = k === ei ? Math.max(22, Math.min(38, W * 0.068)) : 3.5 + 5.5 * Math.sqrt(p.accepted / mxp);
    });
  }
  function probeNet(): number | null {
    let h: number | null = null, best = 18;
    if (mx != null && my != null) {
      const px0 = mx, py0 = my;
      NX.forEach((px, k) => { const d = Math.hypot(px0 - px, py0 - NY[k]!) - NR[k]!; if (d < best) { best = d; h = k; } });
    }
    return h;
  }

  function draw(now: number) {
    if (!input || !W) return;
    const t = still ? 0 : now / 1000, cx = W / 2, cy = H / 2, R = (Math.min(W, H) / 2) * 0.84;
    const net = input.mode === "net" ? input : null;
    const sel = input.mode === "print" && input.theme != null ? input.theme : -1;
    const who = input.mode === "print" ? input.who : 0;
    const dc = Math.cos(t * 0.03), ds = Math.sin(t * 0.03), push = net ? 0.18 : 0.5, hk = hov ? hov.k : -1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // what is in focus on the map
    let LN: Line[] = [], FL: Line | null = null, ON: boolean[] = [], foc = -1, g0 = -1;
    const ei = net ? net.model.e : -1;
    if (net) {
      netGeo(net.net, ei);
      LN = net.model.lines as Line[];
      const ends = (l: NetLine, k: number) => l.a === k || l.b === k;
      foc = net.focus != null && net.focus >= 0 ? net.focus : hn;
      for (const l of LN) {
        const ax = NX[l.a]!, ay = NY[l.a]!, dx = NX[l.b]! - ax, dy = NY[l.b]! - ay, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, pa = NR[l.a]! + 9, pb = NR[l.b]! + 9;
        l.len = Math.max(1, d - pa - pb); l.x0 = ax + ux * pa; l.y0 = ay + uy * pa; l.x1 = NX[l.b]! - ux * pb; l.y1 = NY[l.b]! - uy * pb; l.nx = -uy; l.ny = ux;
        const bend = l.len * 0.1 * ((l.a + l.b) % 2 ? 1 : -1);
        l.cx = (l.x0 + l.x1) / 2 + l.nx * bend; l.cy = (l.y0 + l.y1) / 2 + l.ny * bend;
        if (foc >= 0 && l.hot && ends(l, foc)) FL = l; // the one line that comes alive
      }
      // what stays lit: everything when nothing is in focus; otherwise the line in focus and the path through a shared co-author
      const focusLine = FL as Line | null;
      const via = focusLine && focusLine.miss ? net.model.via(focusLine.a, focusLine.b) : [];
      if (via.length) g0 = via[0]!;
      for (const l of LN) {
        l.bridge = !!focusLine && g0 >= 0 && !l.miss && ends(l, g0) && (ends(l, focusLine.a) || ends(l, focusLine.b));
        l.lit = focusLine ? l === focusLine || l.bridge : foc < 0;
      }
      ON = net.net.people.map((_, k) => (focusLine ? k === focusLine.a || k === focusLine.b || k === g0 || k === ei : foc < 0 || k === ei || k === foc));
    }
    const focusLine = FL as Line | null;

    let last = "";
    for (let i = 0; i < N; i++) {
      let tx: number, ty: number, L: number = lv[i]!, pc: number = col[i]!;
      if (!net) {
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
      } else {
        const q = sr[i]!;
        if (q === 0 && ei >= 0) { tx = NX[ei]! + nx[i]! * NR[ei]!; ty = NY[ei]! + ny[i]! * NR[ei]!; }
        else if (q === 2 && focusLine) {
          // the line in focus flows: a drawn line end to end; shared subjects without a joint paper carry nothing
          const l = focusLine, p = (dl[i]! + t * (0.2 + 0.016 * sd[i]!)) % 1, vsb = 0.8;
          let u = 0, amp = 0;
          if (l.miss || p >= vsb || sd[i]! > 6.283 * Math.min(1, l.len / 230)) L = -1; // out of sight while it returns to the start; a short line carries fewer
          else { u = p / vsb; amp = 3.5 * Math.sin(Math.PI * u); L = i % 3 ? 1 : 2; pc = flowAt; }
          const uu = i % 2 ? 1 - u : u, w = 1 - uu, wob = amp * Math.sin(u * 9 + sd[i]! + t * 0.6);
          tx = w * w * l.x0 + 2 * w * uu * l.cx + uu * uu * l.x1 + l.nx * wob; ty = w * w * l.y0 + 2 * w * uu * l.cy + uu * uu * l.y1 + l.ny * wob;
        } else {
          // a quiet field: some dust stays out of sight
          tx = cx + (nx[i]! * W) / 2 + 14 * Math.sin(t * 0.2 + sd[i]!); ty = cy + (ny[i]! * H) / 2 + 10 * Math.cos(t * 0.17 + sd[i]! * 1.7);
          L = i % 5 >= 3 ? -1 : (i & 15) === 0 ? 1 : 0;
        }
      }
      if (still) { x[i] = tx; y[i] = ty; }
      else {
        vx[i] = (vx[i]! + (tx - x[i]!) * 0.055) * 0.83; vy[i] = (vy[i]! + (ty - y[i]!) * 0.055) * 0.83;
        if (mx != null && my != null) { const dx = x[i]! - mx, dy = y[i]! - my, d2 = dx * dx + dy * dy; if (d2 < 6400 && d2 > 1) { const f = ((1 - d2 / 6400) * push) / Math.sqrt(d2); vx[i] = vx[i]! + dx * f; vy[i] = vy[i]! + dy * f; } }
        x[i] = x[i]! + vx[i]!; y[i] = y[i]! + vy[i]!;
      }
      if (L < 0) continue;
      if (L > 3) L = 3;
      const s = ST[pc * 4 + L]!, z = SZ[L]!;
      if (s !== last) { ctx.fillStyle = s; last = s; }
      ctx.fillRect(x[i]! - z / 2, y[i]! - z / 2, z, z);
    }
    if (net) return drawNet(net.net, net.model, t, LN, focusLine, ON, foc, g0);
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

  // Constellation: fine threads where papers are shared, a dotted line where subjects are shared without a joint paper, a point per person, and names.
  function drawNet(net: Net, model: NetModel, t: number, LN: Line[], FL: Line | null, ON: boolean[], foc: number, g0: number) {
    const D = net.people, NT = model.tone, ei = model.e;
    const TONE = ["169,180,204", "172,202,242", "172,202,242"] as const;
    const hi = (k: number) => (FL ? (k === FL.a || k === FL.b) && k !== ei : k === foc);
    const bez = (l: Line, u: number): [number, number] => { const w = 1 - u; return [w * w * l.x0 + 2 * w * u * l.cx + u * u * l.x1, w * w * l.y0 + 2 * w * u * l.cy + u * u * l.y1]; };
    const dot = (px: number, py: number, r: number) => { ctx.beginPath(); ctx.arc(px, py, Math.max(0.1, r), 0, TURN); };
    ctx.lineCap = "round"; ctx.lineWidth = 1;
    for (const l of LN) {
      const mine = l === FL, bridge = l.bridge, dim = !l.lit;
      if (!l.miss) {
        ctx.strokeStyle = `rgba(${bridge ? "238,241,248" : "172,202,242"},${l.hot || bridge ? (dim ? 0.22 : 0.62) : dim ? 0.1 : 0.17})`;
        ctx.lineWidth = l.hot || bridge ? 1 : 0.75;
        ctx.beginPath();
        for (let k = 0; k <= 20; k++) { const p = bez(l, k / 20); if (k) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
        ctx.stroke();
        if (!l.hot || dim || mine || still) continue;
        const cnt = Math.min(l.co, 6) + 1; // more papers together, more light on the thread
        for (let k = 0; k < cnt; k++) {
          const dir = k % 2 ? -1 : 1, u0 = ((((t * 0.11 * dir + k / cnt) % 1) + 1) % 1);
          for (let q = 0; q < 8; q++) { const u = u0 - (dir * q * 3.5) / l.len; if (u < 0 || u > 1) continue; const p = bez(l, u); ctx.fillStyle = `rgba(238,241,248,${(0.95 * (1 - q / 8)).toFixed(2)})`; dot(p[0], p[1], 1.9 - q * 0.17); ctx.fill(); }
        }
      } else {
        // shared subjects without a joint paper: a still dotted line, end to end
        const cnt = Math.max(8, Math.round(l.len / 7)), al = dim ? 0.2 : mine ? 1 : 0.45;
        for (let q = 0; q <= cnt; q++) { const p = bez(l, q / cnt); ctx.fillStyle = `rgba(172,202,242,${al.toFixed(2)})`; dot(p[0], p[1], mine ? 1.7 : 1.2); ctx.fill(); }
      }
    }
    ctx.lineWidth = 1;
    D.forEach((_, k) => {
      if (k === ei) return; // the chosen person is the ring of ridges, made of the particles themselves
      const px = NX[k]!, py = NY[k]!, r = NR[k]!, rel = NT[k]!, c = TONE[rel === 3 ? 1 : rel]!, a = ON[k] ? 1 : 0.45;
      const gr = ctx.createRadialGradient(px, py, 0, px, py, r * 4);
      gr.addColorStop(0, `rgba(${c},${((rel ? 0.28 : 0.12) * a).toFixed(2)})`); gr.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = gr; dot(px, py, r * 4); ctx.fill();
      ctx.fillStyle = rel === 2 ? "rgba(7,11,22,.82)" : `rgba(${c},${((rel ? 1 : 0.6) * a).toFixed(2)})`; dot(px, py, r); ctx.fill();
      if (rel === 2) { ctx.strokeStyle = `rgba(${c},${(0.9 * a).toFixed(2)})`; ctx.lineWidth = 1.25; dot(px, py, r); ctx.stroke(); ctx.setLineDash([2, 3]); } // no joint paper: an open point with a dotted ring
      ctx.strokeStyle = `rgba(${c},${((rel ? 0.8 : 0.35) * a).toFixed(2)})`; ctx.lineWidth = 1; dot(px, py, r + 4.5); ctx.stroke(); ctx.setLineDash([]);
      if (hi(k)) { ctx.setLineDash([2, 5]); ctx.lineDashOffset = still ? 0 : -t * 7; ctx.strokeStyle = "rgba(255,255,255,.8)"; dot(px, py, r + 10); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0; }
    });
    // Prefer the side away from the person's lines; try the other sides before leaving an overlapping name out until it is pointed at.
    const labels: Array<{ x: number; y: number; w: number; h: number }> = [];
    ctx.textBaseline = "middle";
    D.forEach((p, k) => {
      const rel = NT[k]!, px = NX[k]!, py = NY[k]!, r = NR[k]!, me = k === ei, on = ON[k];
      const l = rel === 1 || rel === 2 ? model.incident[k]!.find((q) => q.hot) : null;
      const sub = k === g0 ? "published with both" : !l || l.miss ? "" : `${l.co} ${l.co === 1 ? "paper" : "papers"}`;
      if (rel === 0 && k !== foc && k !== g0) return; // unrelated points stay unnamed until pointed at
      if (!on) return;
      const text = surnameOf(p.name), gap = r + (me ? 14 : 10);
      ctx.textAlign = "center"; ctx.font = `${me ? "600 14px " : rel ? "500 13px " : "400 13px "}${SANS}`;
      const w = Math.min(W, Math.max(ctx.measureText(text).width, sub ? ctx.measureText(sub).width : 0) + 10);
      const h = (me ? 22 : 18) + (sub ? 14 : 0);
      const sides: Array<[number, number]> = [[px - w / 2, py + gap], [px - w / 2, py - gap - h], [px + gap, py - h / 2], [px - gap - w, py - h / 2]];
      const fits = ([sx, sy]: [number, number]) => sx >= 0 && sy >= 0 && sx + w <= W && sy + h <= H && !labels.some((q) => sx < q.x + q.w && sx + w > q.x && sy < q.y + q.h && sy + h > q.y);
      const here = sides[model.lab[k] ?? 0]!, chosen = fits(here) ? here : sides.find(fits);
      if (!chosen && !me && !hi(k) && k !== g0) return;
      const [lx0, ly0] = chosen || [Math.max(0, Math.min(W - w, here[0])), Math.max(0, Math.min(H - h, here[1]))];
      labels.push({ x: lx0, y: ly0, w, h });
      const lx = lx0 + w / 2, ly = ly0 + (me ? 11 : 9);
      ctx.fillStyle = "rgba(7,11,22,.82)"; ctx.fillRect(lx0, ly0, w, h);
      ctx.fillStyle = me || hi(k) ? "#FFFFFF" : rel ? "#EEF1F8" : "rgba(169,180,204,.9)";
      ctx.fillText(text, lx, ly, w - 8);
      if (sub) { ctx.font = `12px ${SANS}`; ctx.fillStyle = "rgba(201,209,227,.92)"; ctx.fillText(sub, lx, ly + 14, w - 8); }
    });
  }

  function frame(now: number) {
    raf = 0;
    if (dead || !stage.isConnected || !vis) return;
    draw(now);
    if (!still) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !dead && stage.isConnected) raf = requestAnimationFrame(frame); }

  function onMove(e: PointerEvent): { kind: "theme"; k: number; y: number } | { kind: "person"; index: number } | null {
    if (!input) return null;
    const r = stage.getBoundingClientRect();
    mx = e.clientX - r.left; my = e.clientY - r.top;
    if (input.mode === "net") {
      const h = probeNet(), k = h == null ? -1 : h;
      if (k !== hn) { hn = k; events.onHover?.(k < 0 ? null : { kind: "person", index: k }); if (still) kick(); }
      return k < 0 ? null : { kind: "person", index: k };
    }
    if (!G) return null;
    const R = (Math.min(W, H) / 2) * 0.84, h = probe(G, mx - W / 2, my - H / 2, R);
    const key = h ? `${h.k}|${h.y}` : "";
    if (key !== (hov ? `${hov.k}|${hov.y}` : "")) { hov = h; events.onHover?.(h ? { kind: "theme", ...h } : null); if (still) kick(); }
    return h ? { kind: "theme", ...h } : null;
  }
  function onLeave() { mx = null; my = null; if (hov || hn >= 0) { hov = null; hn = -1; events.onHover?.(null); } if (still) kick(); }
  function onTap(e: MouseEvent) {
    const target = e.target as Element | null;
    if (target?.closest?.("button,a,input,select,table,details,label")) return;
    const h = onMove(e as PointerEvent);
    if (!h || !events.onPick) return;
    if (h.kind === "person") { if (input?.mode === "net" && h.index !== input.model.e) events.onPick({ kind: "person", index: h.index }); }
    else events.onPick({ kind: "theme", k: h.k });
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
      if (P !== person) { P = person; G = person ? geo(person) : null; hov = null; formed = ""; }
      colours(person?.themes ?? []);
      if (next.mode === "net") mxp = Math.max(1, ...next.net.people.map((p) => p.accepted));
      resize();
      const key = `${next.mode}|${person ? person.id : ""}`;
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
