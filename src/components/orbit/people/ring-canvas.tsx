"use client";

import { useEffect, useRef } from "react";
import { ringAngle, ringRadius, seeded, yearShare, type Ring } from "@/lib/orbit/ring";

/** The ring's colors when the page's own cannot be read: the same values the Orbit theme sets. */
const FALLBACK = ["97 237 197", "118 171 255", "183 153 255", "255 172 120", "163 177 202"] as const;
const VARIABLES = ["--orbit-theme-1", "--orbit-theme-2", "--orbit-theme-3", "--orbit-theme-4", "--orbit-muted"] as const;

const TURN = Math.PI * 2;

/**
 * Draws the ring. Every position comes from the layout (`buildRing`), and the
 * faint texture behind the dashes comes from the layout's own seed, so the
 * same person gets the same picture on every visit and at every size.
 *
 * Returns false where there is nothing to draw on: no size yet, or no canvas
 * support. The page does not depend on it. The words beside the ring say
 * everything the picture does.
 */
export function drawRing(canvas: HTMLCanvasElement, ring: Ring, opts: { /** A small ring among many: no year labels, a lighter rim and less dust, so it stays legible and quick to draw. */ small?: boolean } = {}): boolean {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!ring.drawable || !width || !height || ring.firstYear == null || ring.lastYear == null) return false;
  let c: CanvasRenderingContext2D | null = null;
  try {
    c = canvas.getContext("2d");
  } catch {
    c = null;
  }
  if (!c) return false;

  const scale = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  c.setTransform(scale, 0, 0, scale, (width * scale) / 2, (height * scale) / 2);
  c.clearRect(-width / 2, -height / 2, width, height);

  const style = getComputedStyle(canvas);
  const color = (tone: number, alpha: number): string => `rgb(${style.getPropertyValue(VARIABLES[tone] ?? VARIABLES[4]).trim() || (FALLBACK[tone] ?? FALLBACK[4])} / ${alpha})`;
  const ink = style.getPropertyValue("--orbit-ink").trim() || "241 244 250";
  const radius = Math.min(width, height) * 0.4;
  const first = ring.firstYear;
  const last = ring.lastYear;
  const years = last - first + 1;
  const count = ring.sectors.length;
  const random = seeded(ring.seed);
  const small = opts.small === true;

  // The rim: a dotted circle and its ticks.
  c.strokeStyle = `rgb(${FALLBACK[4]} / 0.34)`;
  c.lineWidth = 0.65;
  c.setLineDash([1, 4]);
  c.beginPath();
  c.arc(0, 0, radius * 1.13, 0, TURN);
  c.stroke();
  c.setLineDash([]);
  for (let i = 0; i < (small ? 0 : 120); i++) {
    const a = (i * TURN) / 120;
    const from = radius * 1.09;
    const to = from + (i % 5 ? 1.9 : 5);
    c.beginPath();
    c.moveTo(Math.cos(a) * from, Math.sin(a) * from);
    c.lineTo(Math.cos(a) * to, Math.sin(a) * to);
    c.stroke();
  }

  // One faint arc for each year in each part, brighter in a year that holds a paper, with a little dust along it.
  const busy = new Set(ring.dashes.map((d) => `${d.sector}:${d.year}`));
  ring.sectors.forEach((sector, k) => {
    for (let j = 0; j < years; j++) {
      const f = yearShare(first + j, first, last);
      const r = ringRadius(f);
      const has = busy.has(`${k}:${first + j}`);
      c.strokeStyle = color(sector.tone, has ? 0.26 : 0.08);
      c.lineWidth = 0.57;
      c.beginPath();
      c.arc(0, 0, radius * r, ringAngle(k, count, f, 0.02), ringAngle(k, count, f, 0.98));
      c.stroke();
      const specks = small ? (has ? 8 : 0) : (has ? 46 : 10) + Math.floor(40 * r);
      for (let i = 0; i < specks; i++) {
        const u = random();
        const a = ringAngle(k, count, f, u);
        const d = (r + (random() - 0.5) * 0.017) * radius;
        const size = random() ** 2 * 0.9 + 0.3;
        c.fillStyle = color(sector.tone, (0.14 + 0.3 * random()) * (has ? 1 : 0.3));
        c.fillRect(Math.cos(a) * d, Math.sin(a) * d, size, size);
      }
    }
  });

  // The papers. A paper the person led is brighter and thicker, so the difference does not rest on color alone.
  c.lineCap = "round";
  for (const d of ring.dashes) {
    const sector = ring.sectors[d.sector];
    if (!sector) continue;
    c.strokeStyle = color(sector.tone, d.led ? 1 : 0.7);
    c.lineWidth = small ? (d.led ? 1.9 : 1.1) : d.led ? 2.8 : 1.5;
    c.beginPath();
    c.arc(0, 0, d.radius * radius, d.angle - d.half, d.angle + d.half);
    c.stroke();
  }

  // The first year at the center and the last at the rim.
  if (small) return true;
  c.fillStyle = `rgb(${ink} / 0.72)`;
  c.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
  c.textAlign = "center";
  c.fillText(String(first), 0, 3);
  c.fillText(String(last), 0, -radius * 1.17);
  return true;
}

/**
 * The ring's picture. It is drawn in the browser after the page has loaded,
 * and again when its size changes. Its label says the picture in one
 * sentence, and the list beside it holds the same facts as text.
 */
export function RingCanvas({ ring, label, describedBy }: { ring: Ring; label: string; /** The id of the list that holds the same facts as text. */ describedBy?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const draw = () => {
      if (drawRing(canvas, ring)) canvas.dataset.drawn = "";
    };
    draw();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [ring]);

  return <canvas ref={ref} role="img" aria-label={label} aria-describedby={describedBy} data-ring="" className="block aspect-square w-full" />;
}
