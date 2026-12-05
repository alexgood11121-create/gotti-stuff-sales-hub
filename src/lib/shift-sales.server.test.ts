import { test } from "node:test";
import { strictEqual, deepStrictEqual } from "node:assert";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { loadWindowSales, salesInWindow, type WindowSale } from "./shift-sales.server";

const window = { cashierId: "cashier", from: "2026-12-03T09:00:00Z", to: "2026-12-03T10:00:00Z" };
const sale: WindowSale = { id: "one", cashier_id: "cashier", created_at: "2026-12-03T09:30:00Z", total: 45_000, cash_amount: 15_000, card_amount: 0 };

test("batch reader preserves cashier and inclusive shift boundaries", () => {
  const rows = [sale, { ...sale, id: "before", created_at: "2026-12-03T08:59:59Z" }, { ...sale, id: "start", created_at: window.from }, { ...sale, id: "end", created_at: window.to }, { ...sale, id: "after", created_at: "2026-12-03T10:00:01Z" }, { ...sale, id: "other", cashier_id: "other" }];
  deepStrictEqual(salesInWindow(rows, window).map((row) => row.id), ["one", "start", "end"]);
});

function mockClient(pages: WindowSale[][]) {
  const ranges: number[][] = [];
  const query = {
    select: () => query, in: () => query, gte: () => query, lte: () => query, order: () => query,
    range: async (from: number, to: number) => {
      ranges.push([from, to]);
      return { data: pages[Math.floor(from / 1000)] ?? [], error: null };
    },
  };
  return { client: { from: () => query } as unknown as SupabaseClient<Database>, ranges };
}

test("multiple shifts share one sales request", async () => {
  const { client, ranges } = mockClient([[sale]]);
  const result = await loadWindowSales(client, [window, { ...window, cashierId: "other" }]);
  strictEqual(ranges.length, 1);
  deepStrictEqual(result.get("cashier"), [sale]);
});

test("batch reader includes sales after the first 1000 rows", async () => {
  const first = Array.from({ length: 1000 }, (_, i) => ({ ...sale, id: String(i) }));
  const { client, ranges } = mockClient([first, [{ ...sale, id: "last" }]]);
  const result = await loadWindowSales(client, [window]);
  strictEqual(result.get("cashier")?.length, 1001);
  deepStrictEqual(ranges, [[0, 999], [1000, 1999]]);
});