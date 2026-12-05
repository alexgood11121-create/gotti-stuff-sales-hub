import { pageHead } from "@/lib/page-head";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card } from "@/components/ui/card";
import { formatUZS, today } from "@/lib/format";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { useAuth } from "@/lib/auth-hooks";

export const Route = createFileRoute("/_authenticated/reports")({
  head: () => pageHead("Отчёты", "Отчёты о продажах и расходах Gotti Stuff."),
  ssr: false,
  component: ReportsPage,
});

function ReportsPage() {
  const { role, user } = useAuth();
  const queryClient = useQueryClient();
  const [stats, setStats] = useState({ revenue: 0, profit: 0, expense: 0, count: 0 });
  const [byDay, setByDay] = useState<any[]>([]);

  useEffect(() => {
    if (!user || !role) return;
    let active = true;
    const { from, to } = today();
    const queryKey = ["reports", user.id, role, from];
    type ReportData = { stats: typeof stats; byDay: any[] };
    const apply = (data: ReportData) => { if (active) { setStats(data.stats); setByDay(data.byDay); } };
    const cached = queryClient.getQueryData<ReportData>(queryKey);
    if (cached) apply(cached);
    void queryClient.fetchQuery({
      queryKey,
      staleTime: 60_000,
      queryFn: async () => {
        let salesQuery = supabase.from("sales").select("total").gte("created_at", from).lte("created_at", to);
        if (role === "cashier") salesQuery = salesQuery.eq("cashier_id", user.id);
        const week = new Date();
        week.setDate(week.getDate() - 6);
        week.setHours(0, 0, 0, 0);
        const [salesResult, itemsResult, expensesResult, weekResult] = await Promise.all([
          salesQuery,
          supabase.from("sale_items").select("qty,unit_price,cost_price,sales!inner(created_at,cashier_id)").gte("sales.created_at", from).lte("sales.created_at", to),
          supabase.from("stock_movements").select("amount").eq("type", "expense").gte("created_at", from).lte("created_at", to),
          supabase.from("sales").select("created_at,total").gte("created_at", week.toISOString()),
        ]);
        const error = salesResult.error ?? itemsResult.error ?? expensesResult.error ?? weekResult.error;
        if (error) throw error;
        const sales = salesResult.data ?? [];
        const revenue = sales.reduce((sum, sale) => sum + Number(sale.total), 0);
        const profit = (itemsResult.data ?? []).reduce((sum, item) => sum + (Number(item.unit_price) - Number(item.cost_price)) * Number(item.qty), 0);
        const expense = (expensesResult.data ?? []).reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
        const map = new Map<string, number>();
        for (const sale of weekResult.data ?? []) {
          const day = new Date(sale.created_at).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
          map.set(day, (map.get(day) ?? 0) + Number(sale.total));
        }
        return { stats: { revenue, profit, expense, count: sales.length }, byDay: Array.from(map, ([day, value]) => ({ day, value })) };
      },
    }).then(apply).catch(() => {});
    return () => { active = false; };
  }, [role, user?.id, queryClient]);

  return (
    <div className="p-4 md:p-6 min-h-full overflow-x-hidden">
      <h1 className="text-2xl font-bold mb-4">Отчёты — Сегодня</h1>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <Stat label="Выручка" value={stats.revenue} />
        <Stat label="Прибыль" value={stats.profit} accent />
        <Stat label="Расходы" value={stats.expense} negative />
        <Stat label="Чеков" value={stats.count} raw />
      </div>
      <Card className="p-4">
        <h2 className="font-semibold mb-4">Продажи за 7 дней</h2>
        <div className="h-64">
          <ResponsiveContainer>
            <BarChart data={byDay}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="day" stroke="#888" />
              <YAxis stroke="#888" tickFormatter={(v) => (v / 1000) + "k"} />
              <Tooltip formatter={(v: any) => formatUZS(v)} contentStyle={{ background: "#222", border: "1px solid #333" }} />
              <Bar dataKey="value" fill="var(--color-chart-1)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}

function Stat({ label, value, accent, negative, raw }: any) {
  return (
    <Card className="p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`text-2xl font-bold mt-1 ${accent ? "text-primary" : negative ? "text-destructive" : ""}`}>
        {raw ? value : formatUZS(value)}
      </div>
    </Card>
  );
}
