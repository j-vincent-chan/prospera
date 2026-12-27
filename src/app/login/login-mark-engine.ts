/**
 * Draws the sign-in page's picture in particles, the way an investigator's
 * ring is drawn (`orbit/people/atlas-engine.ts`): the same particle sizes
 * and strengths, the same pull toward a resting place, the same push away
 * from the pointer. Browser only. It owns one canvas inside the stage it is
 * given and nothing else on the page.
 *
 * The particles start scattered and gather into the logo's first letter
 * (`login-mark-layout.ts`). After that the dust turns slowly, each ridge
 * sways a little on its own, and every so often a light runs once round the
 * ring from the stem.
 *
 * Under reduced motion nothing moves: the finished picture is drawn once,
 * and again when its size changes. It is decoration: the page says
 * everything in words, and works the same where there is no canvas.
 */
import { ALPHA, SZ } from "@/components/orbit/people/atlas-engine";
import { INK, RING_COLORS } from "@/lib/brand/complement";
import { ATLAS_PALETTE, DUST } from "@/lib/orbit/atlas/geometry";
import { DUST_SLOT, GROUP_DUST, GROUP_RIDGE, INK_SLOT, MARK_REACH, RIDGES, layoutLoginMark } from "./login-mark-layout";

/** The ring's radius as a part of the stage's side: the dust's outer edge just fits. */
export const MARK_RADIUS = 0.5 / (MARK_REACH + 0.07);

const hexRgb = (hex: string): string => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(",");

export type LoginMarkEngine = { destroy: () => void };

/** Null where there is no canvas to draw on. */
export function createLoginMarkEngine(stage: HTMLElement): LoginMarkEngine | null {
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
  stage.appendChild(canvas);

  const L = layoutLoginMark();
  const N = L.n;
  const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
  const still = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // Colour strings: for each slot, its four strengths.
  const rgb: string[] = [];
  RING_COLORS.night.forEach((hex, k) => (rgb[k] = hexRgb(hex)));
  rgb[INK_SLOT] = hexRgb(INK.night);
  rgb[DUST_SLOT] = ATLAS_PALETTE[DUST]!.join(",");
  const ST: string[] = [];
  for (const c of rgb) for (const a of ALPHA) ST.push(`rgba(${c},${a})`);

  let W = 0, H = 0, dpr = 1;
  let raf = 0, dead = false, placed = false, began = 0;
  let mx: number | null = null, my: number | null = null;
  const gc = new Float32Array(GROUP_RIDGE + RIDGES.length), gs = new Float32Array(GROUP_RIDGE + RIDGES.length);

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    W = w;
    H = h;
    if (!w || !h) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (!placed) {
      for (let i = 0; i < N; i++) { x[i] = Math.random() * w; y[i] = Math.random() * h; }
      placed = true;
    }
  }

  function draw(now: number) {
    if (!W || !H) return;
    if (!began) began = now;
    const t = still ? 0 : (now - began) / 1000, cx = W / 2, cy = H / 2, R = Math.min(W, H) * MARK_RADIUS;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // The glow under the logo's line: it comes up as the particles arrive.
    const lit = still ? 1 : Math.max(0, Math.min(1, (t - 0.7) / 1.6));
    if (lit > 0) {
      ctx.lineCap = "round";
      for (const [width, alpha] of [[18, 0.045], [8, 0.07]] as const) {
        ctx.lineWidth = width;
        L.arcs.forEach(([a0, a1], k) => {
          ctx.strokeStyle = `rgba(${rgb[k]},${alpha * lit})`;
          ctx.beginPath();
          ctx.arc(cx, cy, R, a0, a1);
          ctx.stroke();
        });
      }
    }

    // How far each group has turned: the dust drifts round, each faint ridge sways a degree or two, the line holds.
    gc.fill(1); gs.fill(0);
    if (!still) {
      gc[GROUP_DUST] = Math.cos(t * 0.03); gs[GROUP_DUST] = Math.sin(t * 0.03);
      RIDGES.forEach((ridge, j) => {
        if (ridge.line) return;
        const a = 0.028 * Math.sin(t * 0.22 + j * 1.3);
        gc[GROUP_RIDGE + j] = Math.cos(a); gs[GROUP_RIDGE + j] = Math.sin(a);
      });
    }
    // The light: once the picture has gathered it runs round the ring from the stem, then rests for half a turn's time.
    const head = still || t < 2.4 ? -9 : ((t - 2.4) * 0.075) % 1.5;

    let last = "";
    for (let i = 0; i < N; i++) {
      const gr = L.group[i]!, px = L.x[i]!, py = L.y[i]!;
      const tx = cx + (px * gc[gr]! - py * gs[gr]!) * R, ty = cy + (px * gs[gr]! + py * gc[gr]!) * R;
      let lv: number = L.level[i]!;
      const behind = head - L.turn[i]!;
      if (L.turn[i]! >= 0 && behind > -0.006 && behind < 0.07 && lv < 3) lv++;
      if (still) { x[i] = tx; y[i] = ty; }
      else {
        vx[i] = (vx[i]! + (tx - x[i]!) * 0.055) * 0.83; vy[i] = (vy[i]! + (ty - y[i]!) * 0.055) * 0.83;
        if (mx != null && my != null) { const dx = x[i]! - mx, dy = y[i]! - my, d2 = dx * dx + dy * dy; if (d2 < 6400 && d2 > 1) { const f = ((1 - d2 / 6400) * 0.5) / Math.sqrt(d2); vx[i] = vx[i]! + dx * f; vy[i] = vy[i]! + dy * f; } }
        x[i] = x[i]! + vx[i]!; y[i] = y[i]! + vy[i]!;
      }
      const s = ST[L.slot[i]! * 4 + lv]!, z = SZ[lv]!;
      if (s !== last) { ctx.fillStyle = s; last = s; }
      ctx.fillRect(x[i]! - z / 2, y[i]! - z / 2, z, z);
    }
  }

  function frame(now: number) {
    raf = 0;
    if (dead || !stage.isConnected) return;
    draw(now);
    // Hidden (a phone, where the stage has no size) or still: nothing to animate until a resize says otherwise.
    if (!still && W && H) raf = requestAnimationFrame(frame);
  }
  function kick() { if (!raf && !dead && stage.isConnected) raf = requestAnimationFrame(frame); }

  // The pointer is followed across the whole page: the words sit on top of the picture, and it should still part around the pointer there.
  function onMove(e: PointerEvent) {
    if (!W || !H) return;
    const r = stage.getBoundingClientRect();
    mx = e.clientX - r.left; my = e.clientY - r.top;
  }
  function onLeave() { mx = null; my = null; }
  if (!still) {
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
  }
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { resize(); kick(); }) : null;
  ro?.observe(stage);
  resize();
  kick();

  return {
    destroy() {
      dead = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ro?.disconnect();
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      canvas.remove();
    },
  };
}
