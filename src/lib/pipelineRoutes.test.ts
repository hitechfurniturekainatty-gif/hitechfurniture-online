import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NODES, ROUTES } from "./pipelineRoutes";

// The Pipeline map must match the app: every arrow the page draws has its switch row in the
// database seed, with the same locked flag, and every arrow joins two stages the map knows.
const seed = readdirSync("supabase/migrations").map((f) => readFileSync(`supabase/migrations/${f}`, "utf8")).filter((t) => t.includes("insert into public.pipeline_routes")).join("\n");
const rows = [...seed.matchAll(/\('([a-z_]+)',\s+(true|false),\s+(true|false)\)/g)].map((m) => ({ key: m[1], enabled: m[2] === "true", locked: m[3] === "true" }));

describe("pipeline map", () => {
  it("has a database switch for every arrow, and no extra switches", () => {
    expect(rows.map((r) => r.key).sort()).toEqual([...ROUTES.map((r) => r.key as string), "sources_lead", "social_chat_lead"].sort());
  });
  it("uses the same locked flag and default as the database", () => {
    for (const r of ROUTES) {
      const row = rows.find((x) => x.key === r.key)!;
      expect({ key: r.key, locked: !!r.locked, on: r.defaultOn }).toEqual({ key: r.key, locked: row.locked, on: row.enabled });
    }
  });
  it("only joins stages that exist", () => {
    const ids = new Set(NODES.map((n) => n.id));
    for (const r of ROUTES) { expect(ids.has(r.from)).toBe(true); expect(ids.has(r.to)).toBe(true); }
  });
});
