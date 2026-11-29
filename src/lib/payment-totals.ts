export const VOUCHER_LIMIT = 30_000;

export function voucherPayment(total: number, extra: number, method: "cash" | "card", limit = VOUCHER_LIMIT) {
  const amount = Math.max(0, total);
  const cap = Math.min(VOUCHER_LIMIT, Math.max(0, limit));
  const personal = Math.min(amount, Math.max(amount - cap, Number(extra) || 0));
  return { company: amount - personal, personal, cash: method === "cash" ? personal : 0, card: method === "card" ? personal : 0 };
}

export type SummarySale = {
  client_uuid?: string | null;
  id?: string;
  cashier_id: string | null;
  created_at: string;
  total: number;
  cash_amount?: number;
  card_amount?: number;
  payment_method: string;
  company_id?: string | null;
  company_employee_id?: string | null;
  status?: string;
};
export type ShiftCompanyLine = { company: string; employee: string; companyAmount: number; extra: number; cash: number; card: number; at: string };
export type ShiftSummary = { cash: number; card: number; company: number; debt: number; total: number; count: number; companies: ShiftCompanyLine[] };

export function companyPart(s: Pick<SummarySale, "payment_method" | "total" | "cash_amount" | "card_amount">): number {
  return s.payment_method === "company" ? Math.max(0, Number(s.total) - Number(s.cash_amount ?? 0) - Number(s.card_amount ?? 0)) : 0;
}

// Remote rows precede local rows: cancellation and edited totals win; each receipt counts once.
export function summarizeShift(sales: SummarySale[], userId: string, startedAt: string, names = new Map<string, string>()): ShiftSummary {
  const out: ShiftSummary = { cash: 0, card: 0, company: 0, debt: 0, total: 0, count: 0, companies: [] };
  const seen = new Set<string>();
  for (const sale of sales) {
    if (sale.cashier_id !== userId || sale.created_at < startedAt) continue;
    const key = sale.client_uuid ?? sale.id;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    if (sale.status === "cancelled") continue;
    const cash = Number(sale.cash_amount ?? 0), card = Number(sale.card_amount ?? 0);
    const company = companyPart(sale);
    out.cash += cash;
    out.card += card;
    out.company += company;
    out.debt += sale.payment_method === "debt" ? Math.max(0, Number(sale.total) - cash - card) : 0;
    out.total += Number(sale.total);
    out.count++;
    if (sale.payment_method === "company") out.companies.push({
      company: names.get(sale.company_id ?? "") ?? "Компания",
      employee: names.get(sale.company_employee_id ?? "") ?? "Сотрудник",
      companyAmount: company, extra: cash + card, cash, card, at: sale.created_at,
    });
  }
  return out;
}