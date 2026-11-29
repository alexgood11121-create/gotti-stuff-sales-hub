import { supabase } from "@/integrations/supabase/client";
import { db } from "@/lib/db";
import { summarizeShift, type SummarySale } from "@/lib/payment-totals";
export { companyPart, type ShiftSummary, type ShiftCompanyLine } from "@/lib/payment-totals";

export async function getShiftSummary(userId: string, startedAt: string, localOnly = false) {
  const names = new Map<string, string>();
  try {
    const companies = JSON.parse(localStorage.getItem("gotti_companies") ?? "[]") as { id: string; name: string; employees: { id: string; name: string }[] }[];
    for (const company of companies) {
      names.set(company.id, company.name);
      for (const employee of company.employees) names.set(employee.id, employee.name);
    }
  } catch { /* Use receipt labels when the company directory isn't cached. */ }
  const [pending, cached] = await Promise.all([
    db.pendingSales.where("created_at").aboveOrEqual(startedAt).toArray(),
    db.sales.where("created_at").aboveOrEqual(startedAt).toArray(),
  ]);
  let remote: SummarySale[] = [];
  if (!localOnly && navigator.onLine) {
    const [sales, companies] = await Promise.all([
      supabase.from("sales").select("id,client_uuid,total,cash_amount,card_amount,payment_method,created_at,company_id,company_employee_id,status,cashier_id").eq("cashier_id", userId).gte("created_at", startedAt),
      supabase.from("companies").select("id,name,company_employees(id,name)"),
    ]);
    if (sales.error) throw new Error("Не удалось обновить итоги смены");
    remote = (sales.data ?? []) as SummarySale[];
    for (const company of companies.data ?? []) {
      names.set(company.id, company.name);
      for (const employee of company.company_employees) names.set(employee.id, employee.name);
    }
  }
  return summarizeShift([...remote, ...pending, ...cached], userId, startedAt, names);
}