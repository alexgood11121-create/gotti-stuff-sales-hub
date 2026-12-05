import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export interface SalesWindow { cashierId: string; from: string; to: string }
export interface WindowSale {
  id: string;
  cashier_id: string;
  created_at: string;
  total: number;
  cash_amount: number;
  card_amount: number;
}

// One paginated read for all windows, rather than a network request per shift.
export async function loadWindowSales(client: SupabaseClient<Database>, windows: SalesWindow[]) {
  const byCashier = new Map<string, WindowSale[]>();
  if (!windows.length) return byCashier;
  const from = windows.reduce((min, window) => window.from < min ? window.from : min, windows[0]?.from ?? "");
  const to = windows.reduce((max, window) => window.to > max ? window.to : max, windows[0]?.to ?? "");
  const cashierIds = [...new Set(windows.map((window) => window.cashierId))];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.from("sales")
      .select("id,cashier_id,created_at,total,cash_amount,card_amount")
      .in("cashier_id", cashierIds).gte("created_at", from).lte("created_at", to)
      .order("created_at").order("id").range(offset, offset + 999);
    if (error) throw new Error("Не удалось загрузить продажи смен");
    for (const sale of data ?? []) {
      if (!sale.cashier_id) continue;
      const rows = byCashier.get(sale.cashier_id) ?? [];
      rows.push({ ...sale, cashier_id: sale.cashier_id });
      byCashier.set(sale.cashier_id, rows);
    }
    if (!data || data.length < 1000) break;
  }
  return byCashier;
}

export function salesInWindow(sales: WindowSale[], window: SalesWindow) {
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  return sales.filter((sale) => {
    const time = Date.parse(sale.created_at);
    return sale.cashier_id === window.cashierId && time >= from && time <= to;
  });
}