import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth, useOnline } from "@/lib/auth-hooks";
import { startAutoSync } from "@/lib/sync";
import { db } from "@/lib/db";
import { useLiveQuery } from "dexie-react-hooks";
import { Building2,
  ShoppingBasket,
  Receipt,
  Package,
  BarChart3,
  Settings,
  Store,
  Users,
  LogOut,
  Wifi,
  WifiOff,
  ArrowDownCircle,
  ArrowUpCircle,
  LayoutDashboard,
  Clock,
  Play,
  Square,
  CupSoda,
  Menu,
} from "lucide-react";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { startShift, endShift, getMyOpenShift } from "@/lib/shifts.functions.client";
import { formatUZS } from "@/lib/format";
import { clearOfflineAuth } from "@/lib/offline-auth";
import { getShiftSummary, type ShiftSummary } from "@/lib/shift-summary";
import { 
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { 
  applyAllocationsToShift,
  buildCupRows,
  refreshCupTypes,
  refreshShiftCups,
  saveCountedCups,
  type CupUsageRow,
} from "@/lib/cups";

interface Item {
  to: string;
  label: string;
  icon: ReactNode;
  adminOnly?: boolean;
}

const items: Item[] = [
  { to: "/pos", label: "Продажи", icon: <ShoppingBasket className="w-5 h-5" /> },
  { to: "/companies", label: "Компании", icon: <Building2 className="w-5 h-5" /> },
  { to: "/receipts", label: "Чеки", icon: <Receipt className="w-5 h-5" /> },
  { to: "/income", label: "Приход", icon: <ArrowDownCircle className="w-5 h-5" /> },
  { to: "/expense", label: "Расход", icon: <ArrowUpCircle className="w-5 h-5" /> },
  { to: "/products", label: "Товары", icon: <Package className="w-5 h-5" />, adminOnly: true },
  { to: "/cups", label: "Стаканы", icon: <CupSoda className="w-5 h-5" /> },
  { to: "/reports", label: "Отчёты", icon: <BarChart3 className="w-5 h-5" /> },
  { to: "/admin", label: "Дашборд", icon: <LayoutDashboard className="w-5 h-5" />, adminOnly: true },
  { to: "/admin/branches", label: "Филиалы", icon: <Store className="w-5 h-5" />, adminOnly: true },
  { to: "/admin/cashiers", label: "Кассиры", icon: <Users className="w-5 h-5" />, adminOnly: true },
  { to: "/admin/shifts", label: "Смены", icon: <Clock className="w-5 h-5" />, adminOnly: true },
  { to: "/admin/cups", label: "Стаканы (админ)", icon: <CupSoda className="w-5 h-5" />, adminOnly: true },
  { to: "/settings", label: "Настройки", icon: <Settings className="w-5 h-5" /> },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, role, profile, loading } = useAuth();
  const online = useOnline();
  const navigate = useNavigate();
  const router = useRouterState();
  const [unread, setUnread] = useState(0);
  const [openShift, setOpenShift] = useState<{ id: string; started_at: string } | null>(null);
  const [shiftBusy, setShiftBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);

  const pendingCount = useLiveQuery(
    () => db.pendingSales.where("synced").equals(0).count(),
    [],
    0,
  );

  useEffect(() => {
    return startAutoSync();
  }, []);

  const loadShift = useCallback(async () => {
    if (role !== "cashier") { setOpenShift(null); return; }
    try {
      const s = await getMyOpenShift();
      setOpenShift(s ? { id: s.id, started_at: s.started_at } : null);
    } catch { /* ignore */ }
  }, [role]);

  useEffect(() => { loadShift(); }, [loadShift]);

  useEffect(() => {
    if (!openShift) return;
    const t = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(t);
  }, [openShift]);

  useEffect(() => {
    if (role !== "admin") return;
    let cancel = false;
    const load = async () => {
      const { count } = await supabase
        .from("notifications")
        .select("*", { count: "exact", head: true })
        .eq("is_read", false);
      if (!cancel) setUnread(count ?? 0);
    };
    load();
    const ch = supabase
      .channel(`notif-${Math.random().toString(36).slice(2)}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications" }, load)
      .subscribe();
    return () => {
      cancel = true;
      supabase.removeChannel(ch);
    };
  }, [role]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted-foreground">
        Загрузка...
      </div>
    );
  }

  if (!user) return <>{children}</>;

  const currentPath = router.location.pathname;
  const visibleItems = items.filter((i) => !i.adminOnly || role === "admin");

  const sidebarBody = (
    <>
      <div className="px-5 py-5 border-b border-sidebar-border">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded bg-primary flex items-center justify-center text-primary-foreground font-bold">
            G
          </div>
          <div>
            <div className="font-bold text-base leading-tight">Gotti Stuff</div>
            <div className="text-xs text-muted-foreground">
              {role === "admin" ? "Владелец" : "Кассир"}
            </div>
          </div>
        </div>
        <div className="mt-3 text-sm">
          <div className="font-medium truncate">{profile?.nickname ?? profile?.email}</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto py-3">
        {visibleItems.map((it) => {
          const active = currentPath === it.to || currentPath.startsWith(it.to + "/");
          return (
            <Link
              key={it.to}
              to={it.to}
              className={cn(
                "flex items-center gap-3 px-5 py-3 text-sm transition-colors",
                active
                  ? "bg-sidebar-accent text-primary border-l-4 border-primary"
                  : "text-sidebar-foreground hover:bg-sidebar-accent border-l-4 border-transparent",
              )}
            >
              {it.icon}
              <span>{it.label}</span>
              {it.to === "/admin" && unread > 0 && (
                <span className="ml-auto bg-destructive text-destructive-foreground text-xs rounded-full px-2 py-0.5">
                  {unread}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="px-5 py-3 border-t border-sidebar-border space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className={cn("flex items-center gap-1", online ? "text-primary" : "text-destructive")}>
            {online ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
            {online ? "Онлайн" : "Офлайн"}
          </span>
          {(pendingCount ?? 0) > 0 && (
            <span className="text-yellow-500">Ожидает: {pendingCount}</span>
          )}
        </div>
        {role === "cashier" && (
          <ShiftControl
            openShift={openShift}
            busy={shiftBusy}
            tick={tick}
            branchId={profile?.branch_id ?? null}
            onOpened={async () => { await loadShift(); }}
            onClosed={async () => { await loadShift(); }}
            setBusy={setShiftBusy}
          />
        )}
        <Button
          variant="ghost"
          className="w-full justify-start text-sm"
          onClick={async () => {
            await clearOfflineAuth();
            await supabase.auth.signOut();
            navigate({ to: "/auth" });
          }}
        >
          <LogOut className="w-4 h-4 mr-2" />
          Выйти
        </Button>
        <div className="text-[10px] text-muted-foreground text-center">v.1.0</div>
      </div>
    </>
  );


  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <div
        className={cn(
          "w-full flex items-center justify-center gap-2 px-4 py-1.5 text-xs font-semibold",
          online
            ? "bg-primary/15 text-primary"
            : "bg-destructive text-destructive-foreground",
        )}
      >
        {online ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
        <span>{online ? "Онлайн — есть интернет" : "Офлайн — нет интернета"}</span>
        {(pendingCount ?? 0) > 0 && (
          <span className="ml-2 opacity-80">· ожидает синхронизации: {pendingCount}</span>
        )}
      </div>
      {/* Мобильная шапка */}
      <div className="md:hidden flex items-center gap-2 px-2 py-2 border-b border-border bg-sidebar">
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="shrink-0">
              <Menu className="w-5 h-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="p-0 w-[85vw] max-w-xs bg-sidebar">
            <div
              className="h-full flex flex-col"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a")) setMenuOpen(false);
              }}
            >
              {sidebarBody}
            </div>
          </SheetContent>
        </Sheet>
        <div className="font-bold truncate">Gotti Stuff</div>
        <div className="ml-auto text-xs text-muted-foreground truncate max-w-[45%]">
          {profile?.nickname ?? profile?.email}
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
      <aside className="hidden md:flex w-64 shrink-0 bg-sidebar border-r border-sidebar-border flex-col">
        {sidebarBody}
      </aside>

      <main className="flex-1 min-w-0 min-h-0 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

function ShiftControl({
  openShift, busy, tick, branchId, onOpened, onClosed, setBusy,
}: {
  openShift: { id: string; started_at: string } | null;
  busy: boolean;
  tick: number;
  branchId: string | null;
  onOpened: () => Promise<void>;
  onClosed: () => Promise<void>;
  setBusy: (v: boolean) => void;
}) {
  void tick;
  const [openDlg, setOpenDlg] = useState(false);
  const [closeDlg, setCloseDlg] = useState(false);
  const [opening, setOpening] = useState("");
  const [actual, setActual] = useState("");
  const [expected, setExpected] = useState<{ expected: number; opening: number; cashSales: number } | null>(null);
  const { user } = useAuth();
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [cupRows, setCupRows] = useState<CupUsageRow[]>([]);
  const [cupCounts, setCupCounts] = useState<Record<string, string>>({});
  const [closeLoading, setCloseLoading] = useState(false);
  const [closeError, setCloseError] = useState("");

  useEffect(() => {
    if (!closeDlg || !openShift || !user) return;
    let cancelled = false;
    const shift = openShift;
    const userId = user.id;
    const show = (s: ShiftSummary, opening: number) => {
      if (cancelled) return;
      setSummary(s);
      setExpected({ opening, cashSales: s.cash, expected: opening + s.cash });
    };
    setCloseLoading(true);
    setCloseError("");
    void (async () => {
      try {
        const [local, cachedShift] = await Promise.all([getShiftSummary(userId, shift.started_at, true), db.shifts.get(shift.id)]);
        if (cachedShift) show(local, cachedShift.opening_cash);
        if (navigator.onLine) {
          const [fresh, remoteShift] = await Promise.all([getShiftSummary(userId, shift.started_at), getMyOpenShift()]);
          if (!remoteShift || remoteShift.id !== shift.id) throw new Error("Смена изменилась. Откройте итоги заново.");
          show(fresh, Number(remoteShift.opening_cash ?? 0));
        } else if (!cachedShift) throw new Error("Нет сохранённых данных смены на устройстве");
      } catch (error) {
        if (!cancelled) setCloseError(error instanceof Error ? error.message : "Не удалось загрузить итоги");
      } finally { if (!cancelled) setCloseLoading(false); }
    })();
    void (async () => {
      try {
        const localRows = await buildCupRows({ shiftId: shift.id, cashierId: userId, startedAt: shift.started_at });
        if (!cancelled) {
          setCupRows(localRows);
          setCupCounts(Object.fromEntries(localRows.map((r) => [r.cup.id, r.counted != null ? String(r.counted) : ""])));
        }
        await Promise.all([refreshCupTypes(), refreshShiftCups(shift.id)]);
        const rows = await buildCupRows({ shiftId: shift.id, cashierId: userId, startedAt: shift.started_at });
        if (!cancelled) setCupRows(rows);
      } catch { /* Local cup counts remain usable. */ }
    })();
    return () => { cancelled = true; };
  }, [closeDlg, openShift?.id, user?.id]);

  const mins = openShift
    ? Math.max(0, Math.floor((Date.now() - new Date(openShift.started_at).getTime()) / 60000))
    : 0;
  const h = Math.floor(mins / 60);
  const m = mins % 60;

  return (
    <div className="rounded-md border border-sidebar-border p-2 space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">Смена</span>
        {openShift ? (
          <span className="font-mono text-primary">{h}ч {m}м</span>
        ) : (
          <span className="text-muted-foreground">закрыта</span>
        )}
      </div>
      <Button
        size="sm"
        variant={openShift ? "destructive" : "default"}
        className="w-full h-8 text-xs"
        disabled={busy}
        onClick={() => {
          if (openShift) {
            setExpected(null);
            setSummary(null);
            setActual("");
            setCupRows([]);
            setCloseLoading(true);
            setCloseError("");
            setCloseDlg(true);
          } else {
            setOpening("0");
            setOpenDlg(true);
          }
        }}
      >
        {openShift ? (<><Square className="w-3 h-3 mr-1" />Закрыть смену</>) : (<><Play className="w-3 h-3 mr-1" />Открыть смену</>)}
      </Button>

      <Dialog open={openDlg} onOpenChange={setOpenDlg}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Открытие смены</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Остаток наличных в кассе</Label>
              <Input
                type="number"
                inputMode="numeric"
                value={opening}
                onChange={(e) => setOpening(e.target.value)}
                autoFocus
                className="h-12 text-lg"
              />
            </div>
            <Button
              className="w-full h-11"
              disabled={busy}
              onClick={async () => {
                const v = Number(opening);
                if (Number.isNaN(v) || v < 0) { toast.error("Введите сумму"); return; }
                setBusy(true);
                try {
                  const res: any = await startShift({ data: { branch_id: branchId, opening_cash: v } });
                  if (res?.id && user?.id) await applyAllocationsToShift(res.id, user.id);
                  toast.success("Смена открыта");
                  setOpenDlg(false);
                  await onOpened();
                } catch (e: any) {
                  toast.error(e.message ?? "Ошибка");
                } finally { setBusy(false); }
              }}
            >Открыть смену</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={closeDlg} onOpenChange={setCloseDlg}>
        <DialogContent className="sm:max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>Закрытие смены</DialogTitle></DialogHeader>
          <div className="space-y-4 text-sm">
            {openShift && <div className="text-muted-foreground">{new Date(openShift.started_at).toLocaleString("ru-RU")} · {h}ч {m}м{summary ? ` · ${summary.count} чеков` : ""}</div>}
            {closeLoading && <div role="status" className="text-muted-foreground">Обновление итогов…</div>}
            {closeError && <div role="alert" className="text-destructive">{closeError}</div>}
            {summary && <section className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Наличные", amount: summary.cash },
                  { label: "Пластик", amount: summary.card },
                  { label: "Ваучеры", amount: summary.company },
                  { label: "Долги", amount: summary.debt },
                ].map((item) => <div key={item.label} className="border-b-2 border-border py-2 min-w-0">
                  <div className="text-muted-foreground">{item.label}</div>
                  <div className="font-bold text-lg break-words">{formatUZS(item.amount)}</div>
                </div>)}
              </div>
              <div className="flex justify-between gap-3 font-semibold text-lg border-b border-border pb-3"><span>Все продажи смены</span><span className="text-right">{formatUZS(summary.total)}</span></div>
            </section>}
            {expected && (
              <div className="space-y-1 rounded-md bg-muted/40 p-3">
                <div className="flex justify-between"><span>Остаток при открытии</span><span>{expected.opening.toLocaleString()}</span></div>
                <div className="flex justify-between"><span>Продажи наличными</span><span>{expected.cashSales.toLocaleString()}</span></div>
                <div className="flex justify-between font-semibold border-t border-border pt-1"><span>Ожидается в кассе</span><span>{expected.expected.toLocaleString()}</span></div>
              </div>
            )}
            {summary && <div className="text-muted-foreground">Пластик, ваучеры и долги не добавляются в наличные кассы.</div>}
            {summary && summary.companies.length > 0 && <details className="border-b border-border pb-3" open>
              <summary className="cursor-pointer font-semibold">Ваучеры сотрудников · {formatUZS(summary.company)}</summary>
              <div className="divide-y divide-border max-h-52 overflow-y-auto mt-2">
                {summary.companies.map((c, i) => <div key={`${c.at}-${i}`} className="py-2 space-y-1">
                  <div className="flex justify-between gap-3"><span className="min-w-0 break-words font-medium">{c.employee} · {c.company}</span><span className="shrink-0">{formatUZS(c.companyAmount)}</span></div>
                  <div className="text-xs text-muted-foreground">{new Date(c.at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })} · Ваучер не в кассе</div>
                  {c.extra > 0 && <div className="text-xs">Доплата: {c.cash > 0 ? `${formatUZS(c.cash)} наличными` : ""}{c.card > 0 ? `${formatUZS(c.card)} пластиком` : ""}</div>}
                </div>)}
              </div>
            </details>}
            <div>
              <Label htmlFor="closing-cash">Пересчитанные наличные в кассе</Label>
              <Input
                id="closing-cash"
                type="number"
                inputMode="numeric"
                value={actual}
                onChange={(e) => setActual(e.target.value)}
                placeholder="Введите фактическую сумму наличных"
                className="h-12 text-lg"
              />
            </div>
            {expected && actual !== "" && (
              <div className={cn(
                "text-sm text-center",
                Number(actual) - expected.expected === 0 ? "text-primary"
                  : Number(actual) - expected.expected < 0 ? "text-destructive" : "text-yellow-500",
              )}>
                Расхождение: {(Number(actual) - expected.expected).toLocaleString()}
              </div>
            )}
            {cupRows.length > 0 && (
              <div className="space-y-2 rounded-md border border-border p-3">
                <div className="text-xs font-semibold text-muted-foreground">Пересчёт стаканов</div>
                {cupRows.map((r) => {
                  const raw = cupCounts[r.cup.id];
                  const diff = raw == null || raw === "" ? null : Number(raw) - r.left;
                  return (
                    <div key={r.cup.id} className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="truncate text-sm">{r.cup.name}</div>
                        <div className="text-[11px] text-muted-foreground">
                          выдано {r.issued} · продано {r.used} · остаток {r.left}
                        </div>
                      </div>
                      <Input
                        type="number"
                        inputMode="numeric"
                        className="h-9 w-20"
                        value={raw ?? ""}
                        onChange={(e) => setCupCounts((c) => ({ ...c, [r.cup.id]: e.target.value }))}
                      />
                      <div className={cn(
                        "w-10 text-right text-xs",
                        diff == null ? "text-muted-foreground" : diff === 0 ? "text-primary" : "text-destructive",
                      )}>{diff == null ? "—" : diff}</div>
                    </div>
                  );
                })}
              </div>
            )}
            <Button
              variant="destructive"
              className="w-full h-11"
              disabled={busy || closeLoading || !!closeError || !expected || actual === ""}
              onClick={async () => {
                const v = Number(actual);
                if (actual === "" || !Number.isFinite(v) || v < 0) { toast.error("Введите сумму"); return; }
                setBusy(true);
                try {
                  if (openShift && cupRows.length) {
                    const counted: Record<string, number> = {};
                    for (const r of cupRows) {
                      const raw = cupCounts[r.cup.id];
                      if (raw != null && raw !== "") counted[r.cup.id] = Number(raw);
                    }
                    if (Object.keys(counted).length) await saveCountedCups(openShift.id, counted);
                  }
                  await endShift({ data: { closing_cash_actual: v } });
                  toast.success("Смена закрыта");
                  setCloseDlg(false);
                  await onClosed();
                } catch (e: any) {
                  toast.error(e.message ?? "Ошибка");
                } finally { setBusy(false); }
              }}
            >{busy ? "Закрытие…" : "Подтвердить и закрыть смену"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
