/**
 * A small in-memory stand-in for the Supabase client, for tests that follow a
 * write through several tables (the sender, Orbit's send actions). It holds
 * rows per table and understands the calls those paths make: select, insert,
 * update, upsert, delete, and the filters eq / neq / in / is / not / gte / contains. A filter on a column of a
 * joined table ("outreach_items.team_id") applies where a row carries that
 * table as an object, and is skipped where it does not.
 *
 * Every row here is invented by the test that uses it.
 */
type Row = Record<string, unknown>;

export type MemoryDb = {
  tables: Record<string, Row[]>;
  /** Every insert and update, in order, for tests that assert on what was written. */
  writes: Array<{ table: string; op: "insert" | "update" | "upsert" | "delete"; rows: Row[] }>;
  from: (table: string) => unknown;
};

export function memoryDb(seed: Record<string, Row[]> = {}): MemoryDb {
  const tables: Record<string, Row[]> = Object.fromEntries(Object.entries(seed).map(([t, rows]) => [t, rows.map((r) => ({ ...r }))]));
  const writes: MemoryDb["writes"] = [];
  let seq = 0;

  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let op: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let payload: Row | Row[] | null = null;
    let conflict: string[] = [];

    const run = (): Row[] => {
      if (op === "insert") {
        const added = (Array.isArray(payload) ? payload : [payload!]).map((r) => ({ id: `${table}-${++seq}`, ...r }));
        rows.push(...added);
        writes.push({ table, op, rows: added.map((r) => ({ ...r })) });
        return added.map((r) => ({ ...r }));
      }
      if (op === "upsert") {
        // One row for each set of key columns: written over where it exists, added where it does not.
        const all = Array.isArray(payload) ? payload : [payload!];
        for (const given of all) {
          const found = rows.find((r) => conflict.every((c) => r[c] === given[c]));
          if (found) Object.assign(found, given);
          else rows.push({ ...given });
        }
        writes.push({ table, op, rows: all.map((r) => ({ ...r })) });
        return all.map((r) => ({ ...r }));
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") {
        for (const r of hit) Object.assign(r, payload);
        writes.push({ table, op, rows: hit.map((r) => ({ ...r })) });
      }
      if (op === "delete") {
        for (const r of hit) rows.splice(rows.indexOf(r), 1);
        writes.push({ table, op, rows: hit.map((r) => ({ ...r })) });
      }
      // What a caller holds is a copy, as it is from the real client: a later write does not change it.
      return hit.map((r) => ({ ...r }));
    };

    // "outreach_items.team_id": a filter on a joined table. It applies where the test's row carries that table as an object, and is skipped where it does not.
    const embedded = (col: string, v: unknown) => (r: Row) => {
      const [joined, field] = col.split(".") as [string, string];
      const other = r[joined];
      return other && typeof other === "object" ? (other as Row)[field] === v : true;
    };

    const q: Record<string, unknown> = {
      select: () => q,
      insert: (r: Row | Row[]) => ((op = "insert"), (payload = r), q),
      update: (r: Row) => ((op = "update"), (payload = r), q),
      delete: () => ((op = "delete"), q),
      upsert: (r: Row | Row[], opts?: { onConflict?: string }) => ((op = "upsert"), (payload = r), (conflict = (opts?.onConflict ?? "id").split(",").map((c) => c.trim())), q),
      eq: (col: string, v: unknown) => (filters.push(col.includes(".") ? embedded(col, v) : (r) => r[col] === v), q),
      neq: (col: string, v: unknown) => (filters.push((r) => r[col] !== v), q),
      in: (col: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[col])), q),
      is: (col: string, v: unknown) => (filters.push((r) => (r[col] ?? null) === v), q),
      not: (col: string, _op: string, v: unknown) => (filters.push((r) => (r[col] ?? null) !== v), q),
      gte: (col: string, v: string) => (filters.push((r) => String(r[col] ?? "") >= v), q),
      /** A JSON column that holds at least these keys with these values. */
      contains: (col: string, v: Row) => (filters.push((r) => typeof r[col] === "object" && r[col] !== null && Object.entries(v).every(([k, want]) => (r[col] as Row)[k] === want)), q),
      order: () => q,
      limit: () => q,
      /** Every row at once, as `limit`: a seed is smaller than any page. */
      range: () => q,
      single: async () => {
        const out = run();
        return out.length ? { data: out[0], error: null } : { data: null, error: { message: "no rows" } };
      },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => Promise.resolve({ data: run(), error: null }).then(resolve, reject),
    };
    return q;
  };

  return { tables, writes, from };
}
