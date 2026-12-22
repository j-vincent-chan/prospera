import { z } from "zod";
import { dossier, protocol, shapes, validate, type Dossier, type Draft, type Stage } from "./evidence";

const findingsSchema = z.strictObject(shapes).partial();
const revision = z.strictObject({
  source: z.enum(["Opus import", "Strategist", "Claude API"]),
  note: z.string().trim().min(1).max(1000),
  at: z.iso.datetime(),
  findings: findingsSchema,
});
export const revisionLimit = 250;
const review = z.strictObject({
  version: z.literal(protocol),
  dossier,
  history: z.array(revision).max(revisionLimit),
});
export type Review = z.infer<typeof review>;
export const latest = (r: Review): Draft => r.history.at(-1)?.findings ?? {};
export const start = (d: Dossier): Review => ({ version: protocol, dossier: dossier.parse(d), history: [] });
export function openReview(value: unknown): Review {
  const r = review.parse(value);
  for (const item of r.history) validate(r.dossier, item.findings);
  return r;
}
export function append(r: Review, findings: Draft, source: Review["history"][number]["source"], note: string): Review {
  if (r.history.length >= revisionLimit) throw Error("Revision limit reached. Export this review.");
  const item = revision.parse({ findings, source, note, at: new Date().toISOString() });
  validate(r.dossier, item.findings);
  return { ...r, history: [...r.history, item] };
}

// Text or evidence changes invalidate the dependent inference. Pure classifications
// (strength or force) can be recomputed directly without inventing new science.
export function correct(r: Review, stage: Stage, id: string, replacement: unknown, note: string) {
  const old = latest(r);
  const f = { ...old };
  const reset = new Set<string>();
  if (stage === "capabilities") {
    const before = old.capabilities?.find((c) => c.id === id);
    const c = shapes.capabilities.parse([replacement])[0];
    if (!before || c.id !== id) throw Error("Capability ID mismatch.");
    f.capabilities = old.capabilities!.map((x) => (x.id === id ? c : x));
    if (c.finding !== before.finding || c.records.join() !== before.records.join()) {
      for (const a of old.alignment ?? []) if (a.capabilities.includes(id)) reset.add(a.criterion);
      // A new interpretation may fill any prior absence of evidence.
      for (const a of old.alignment ?? []) if (a.support === "gap" || a.support === "unknown") reset.add(a.criterion);
    }
  } else if (stage === "requirements") {
    const before = old.requirements?.find((q) => q.id === id);
    const q = shapes.requirements.parse([replacement])[0];
    if (!before || q.id !== id) throw Error("Criterion ID mismatch.");
    f.requirements = old.requirements!.map((x) => (x.id === id ? q : x));
    if (before.finding !== q.finding || before.quote !== q.quote || before.scope !== q.scope) reset.add(id);
  } else {
    const a = shapes.alignment.parse([replacement])[0];
    if (a.criterion !== id || !old.alignment?.some((x) => x.criterion === id)) throw Error("Alignment ID mismatch.");
    f.alignment = old.alignment.map((x) => (x.criterion === id ? a : x));
  }
  if (reset.size && f.alignment)
    f.alignment = f.alignment.map((a) =>
      reset.has(a.criterion)
        ? {
            criterion: a.criterion,
            capabilities: [],
            support: "unknown",
            reason: "Evidence changed. Review this alignment before relying on it.",
          }
        : a,
    );
  if (!note.trim()) throw Error("Explain the correction before saving.");
  return append(r, f, "Strategist", id + " · " + note.trim());
}
