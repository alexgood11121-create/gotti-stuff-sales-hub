import { pageHead } from "@/lib/page-head";
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { db, type CachedProduct, type CachedCategory } from "@/lib/db";
import { useLiveQuery } from "dexie-react-hooks";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth, useOnline } from "@/lib/auth-hooks";
import { queueSaleOffline, syncPendingSales } from "@/lib/sync";
import { formatUZS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Trash2, Plus, Minus, Search, Package, PlusCircle, FileText, Bookmark, BookmarkPlus } from "lucide-react";
import { Label } from "@/components/ui/label";
import { parkTicket, unparkTicket, deleteParked } from "@/lib/parked";
import type { ParkedTicket } from "@/lib/db";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { voucherPayment, VOUCHER_LIMIT } from "@/lib/payment-totals";

export const Route = createFileRoute("/_authenticated/pos")({
  head: () => pageHead("Продажи и ваучеры", "Касса Gotti Stuff: товары, оплата и ваучеры сотрудников."),
  ssr: false,
  component: POSPage,
});

interface CartLine {
  key: string;
  product_id: string | null;
  name: string;
  variant_size?: string | null;
  qty: number;
  unit_price: number;
  cost_price: number;
}

function POSPage() {
  const { user, profile } = useAuth();
  const queryClient = useQueryClient();
  const online = useOnline();
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState<string | "all">("all");
  const [cart, setCart] = useState<CartLine[]>([]);
  const [payOpen, setPayOpen] = useState(false);
  const [voucherOpen, setVoucherOpen] = useState(false);
  const [freeItemOpen, setFreeItemOpen] = useState(false);
  const [freeReceiptOpen, setFreeReceiptOpen] = useState(false);

  // Кэш каталога
  useEffect(() => {
    if (!online || !user) return;
    void queryClient.fetchQuery({
      queryKey: ["pos-catalog", user.id],
      staleTime: 60_000,
      queryFn: async () => {
      const [{ data: prods, error: productsError }, { data: cats, error: categoriesError }] = await Promise.all([
        supabase.from("products").select("*").eq("is_active", true),
        supabase.from("categories").select("*"),
      ]);
      if (productsError) throw productsError;
      if (categoriesError) throw categoriesError;
      await db.transaction("rw", db.products, db.categories, async () => {
        await db.products.clear();
        await db.products.bulkPut((prods ?? []) as unknown as CachedProduct[]);
        await db.categories.clear();
        await db.categories.bulkPut((cats ?? []) as CachedCategory[]);
      });
      return true;
      },
    }).catch(() => toast.error("Не удалось обновить товары — сохранённые товары доступны"));
  }, [online, user?.id, queryClient]);

  const products = useLiveQuery(() => db.products.toArray(), [], [] as CachedProduct[]);
  const categories = useLiveQuery(() => db.categories.toArray(), [], [] as CachedCategory[]);

  const filtered = useMemo(() => {
    return (products ?? [])
      .filter((p) => p.is_active)
      .filter((p) => cat === "all" || p.category_id === cat)
      .filter((p) => !search || p.name.toLowerCase().includes(search.toLowerCase()))
      .sort((a, b) => (b.sales_count ?? 0) - (a.sales_count ?? 0) || a.name.localeCompare(b.name));
  }, [products, cat, search]);

  const total = cart.reduce((s, l) => s + l.qty * l.unit_price, 0);

  const [sizePicker, setSizePicker] = useState<CachedProduct | null>(null);

  function addLine(p: CachedProduct, variant?: { size: string; sale_price: number; cost_price?: number }) {
    const key = variant ? `${p.id}::${variant.size}` : p.id;
    const unit_price = variant ? Number(variant.sale_price) : Number(p.sale_price);
    const cost_price = variant ? Number(variant.cost_price ?? p.cost_price) : Number(p.cost_price);
    setCart((c) => {
      const ex = c.find((l) => l.key === key);
      if (ex) return c.map((l) => l.key === key ? { ...l, qty: l.qty + 1 } : l);
      return [...c, {
        key,
        product_id: p.id,
        name: p.name,
        variant_size: variant?.size ?? null,
        qty: 1,
        unit_price,
        cost_price,
      }];
    });
  }

  function onProductClick(p: CachedProduct) {
    const sizes = Array.isArray(p.sizes) ? p.sizes : [];
    if (sizes.length > 0) {
      setSizePicker(p);
    } else {
      addLine(p);
    }
  }

  function changeQty(key: string, delta: number) {
    setCart((c) => c
      .map((l) => l.key === key ? { ...l, qty: l.qty + delta } : l)
      .filter((l) => l.qty > 0));
  }

  function removeLine(key: string) {
    setCart((c) => c.filter((l) => l.key !== key));
  }

  function clearCart() { setCart([]); }

  const parked = useLiveQuery(() => db.parked.orderBy("created_at").reverse().toArray(), [], [] as ParkedTicket[]);
  const [parkLabel, setParkLabel] = useState("");
  const [parkOpen, setParkOpen] = useState(false);

  async function handlePark() {
    if (!cart.length) return;
    const items = cart.map((l) => ({
      product_id: l.product_id,
      product_name: l.name,
      variant_size: l.variant_size ?? null,
      qty: l.qty,
      unit_price: l.unit_price,
      cost_price: l.cost_price,
      total: l.qty * l.unit_price,
    }));
    await parkTicket({ label: parkLabel.trim() || `Чек ${new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`, items, total });
    setParkLabel("");
    setParkOpen(false);
    clearCart();
    toast.success("Чек отложен");
  }

  async function handleRestore(t: ParkedTicket) {
    const ticket = await unparkTicket(t.id);
    if (!ticket) return;
    setCart(ticket.items.map((it, idx) => ({
      key: it.product_id ? `${it.product_id}::${it.variant_size ?? ""}::${idx}` : `restored-${idx}-${Date.now()}`,
      product_id: it.product_id,
      name: it.product_name,
      variant_size: it.variant_size,
      qty: it.qty,
      unit_price: it.unit_price,
      cost_price: it.cost_price,
    })));
    toast.success("Чек восстановлен");
  }

  function addFreeItem(name: string, price: number, qty: number) {
    setCart((c) => [...c, {
      key: `free-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      product_id: null,
      name,
      variant_size: null,
      qty,
      unit_price: price,
      cost_price: 0,
    }]);
  }

  return (
    <div className="flex flex-col lg:flex-row h-[calc(100dvh-88px)] md:h-[calc(100dvh-30px)] overflow-hidden">
      {/* Каталог */}
      <div className="flex-1 flex flex-col overflow-hidden bg-background">
        <div className="p-4 border-b border-border space-y-3">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Поиск товара..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9 h-11" />
            </div>
          </div>
          <Tabs value={cat} onValueChange={(v) => setCat(v as any)}>
            <TabsList className="flex-wrap h-auto justify-start">
              <TabsTrigger value="all">Все</TabsTrigger>
              {(categories ?? []).map((c) => (
                <TabsTrigger key={c.id} value={c.id}>{c.name}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          {filtered.length === 0 ? (
            <div className="text-center text-muted-foreground py-16">
              <Package className="w-12 h-12 mx-auto mb-2 opacity-50" />
              Нет товаров. Добавьте товары в разделе «Товары».
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {filtered.map((p) => {
                const hasSizes = Array.isArray(p.sizes) && p.sizes.length > 0;
                const priceLabel = hasSizes
                  ? `от ${formatUZS(Math.min(...p.sizes.map((s) => Number(s.sale_price))))}`
                  : formatUZS(p.sale_price);
                return (
                  <button
                    key={p.id}
                    onClick={() => onProductClick(p)}
                    className="w-full bg-card border border-border hover:border-primary rounded-lg p-3 text-left transition-colors flex items-center gap-3 active:opacity-80"
                  >
                    <div className="h-12 w-12 shrink-0 rounded-md bg-muted overflow-hidden flex items-center justify-center">
                      {p.image_url ? (
                        <img src={p.image_url} alt={p.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                      ) : (
                        <Package className="w-5 h-5 text-muted-foreground" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="font-medium text-base truncate">{p.name}</div>
                      {hasSizes && (
                        <div className="text-xs text-muted-foreground truncate">
                          {p.sizes.map((s) => s.size).join(" · ")}
                        </div>
                      )}
                    </div>
                    <div className="text-primary font-bold text-base shrink-0">{priceLabel}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Чек */}
      <div className="w-full lg:w-96 shrink-0 max-h-[55dvh] lg:max-h-none flex flex-col bg-sidebar border-t lg:border-t-0 lg:border-l border-border">
        <div className="p-4 border-b border-border">
          <div className="text-sm text-muted-foreground">Текущий чек</div>
          <div className="text-2xl font-bold">{formatUZS(total)}</div>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {cart.length === 0 ? (
            <div className="text-center text-muted-foreground text-sm py-16">Корзина пуста</div>
          ) : cart.map((l) => (
            <div key={l.key} className="bg-card rounded-lg p-3">
              <div className="flex justify-between items-start gap-2">
                <div className="font-medium text-sm flex-1">
                  {l.name}
                  {l.variant_size && <span className="text-muted-foreground"> · {l.variant_size}</span>}
                </div>
                <button onClick={() => removeLine(l.key)}><Trash2 className="w-4 h-4 text-muted-foreground hover:text-destructive" /></button>
              </div>
              <div className="flex items-center justify-between mt-2">
                <div className="flex items-center gap-2">
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => changeQty(l.key, -1)}><Minus className="w-3 h-3" /></Button>
                  <span className="w-8 text-center font-semibold">{l.qty}</span>
                  <Button size="icon" variant="outline" className="h-8 w-8" onClick={() => changeQty(l.key, 1)}><Plus className="w-3 h-3" /></Button>
                </div>
                <div className="text-sm font-semibold">{formatUZS(l.qty * l.unit_price)}</div>
              </div>
            </div>
          ))}
        </div>
        <div className="p-3 border-t border-border space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="sm" onClick={() => setFreeItemOpen(true)}>
              <PlusCircle className="w-4 h-4 mr-1" />Позиция
            </Button>
            <Button variant="outline" size="sm" onClick={() => setFreeReceiptOpen(true)}>
              <FileText className="w-4 h-4 mr-1" />Чек суммой
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Popover open={parkOpen} onOpenChange={setParkOpen}>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" disabled={!cart.length}>
                  <BookmarkPlus className="w-4 h-4 mr-1" />Отложить
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 space-y-2">
                <Label className="text-xs">Метка (клиент/стол)</Label>
                <Input value={parkLabel} onChange={(e) => setParkLabel(e.target.value)} placeholder="Стол 3 / Иван" autoFocus />
                <Button className="w-full" size="sm" onClick={handlePark}>Сохранить</Button>
              </PopoverContent>
            </Popover>
            <Popover>
              <PopoverTrigger asChild>
                <Button variant="outline" size="sm" className="relative">
                  <Bookmark className="w-4 h-4 mr-1" />Отложенные
                  {(parked?.length ?? 0) > 0 && (
                    <span className="ml-1 bg-primary text-primary-foreground text-[10px] rounded-full px-1.5">{parked!.length}</span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-72 max-h-80 overflow-y-auto p-2 space-y-1">
                {(parked?.length ?? 0) === 0 ? (
                  <div className="text-xs text-muted-foreground text-center py-4">Нет отложенных чеков</div>
                ) : parked!.map((t) => (
                  <div key={t.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2">
                    <button onClick={() => handleRestore(t)} className="flex-1 text-left">
                      <div className="text-sm font-medium">{t.label}</div>
                      <div className="text-xs text-muted-foreground">{formatUZS(t.total)} · {new Date(t.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</div>
                    </button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => deleteParked(t.id)}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                ))}
              </PopoverContent>
            </Popover>
          </div>
          <Button variant="outline" className="w-full" onClick={clearCart} disabled={!cart.length}>Очистить</Button>
          <Button variant="outline" className="w-full h-11" onClick={() => { setVoucherOpen(true); setPayOpen(true); }} disabled={!cart.length}>
            <FileText className="w-4 h-4 mr-2" />Ваучер сотрудника
          </Button>
          <Button className="w-full h-14 text-lg font-bold" onClick={() => { setVoucherOpen(false); setPayOpen(true); }} disabled={!cart.length}>
            ОПЛАТИТЬ {formatUZS(total)}
          </Button>
        </div>
      </div>


      <FreeItemDialog
        open={freeItemOpen}
        onOpenChange={setFreeItemOpen}
        onAdd={(n, p, q) => { addFreeItem(n, p, q); setFreeItemOpen(false); }}
      />
      <FreeReceiptDialog
        open={freeReceiptOpen}
        onOpenChange={setFreeReceiptOpen}
        onAdd={(amount) => {
          clearCart();
          addFreeItem("Произвольная продажа", amount, 1);
          setFreeReceiptOpen(false);
          setPayOpen(true);
        }}
      />

      <PayDialog
        open={payOpen}
        onOpenChange={(v) => { setPayOpen(v); if (!v) setVoucherOpen(false); }}
        initialMethod={voucherOpen ? "company" : "cash"}
        total={total}
        cart={cart}
        onSuccess={() => { clearCart(); setPayOpen(false); setVoucherOpen(false); }}
        cashierId={user?.id}
        branchId={profile?.branch_id ?? null}
      />

      <Dialog open={!!sizePicker} onOpenChange={(v) => !v && setSizePicker(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{sizePicker?.name} — выберите размер</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-2">
            {sizePicker?.sizes?.map((s) => (
              <button
                key={s.size}
                onClick={() => { addLine(sizePicker, s); setSizePicker(null); }}
                className="flex items-center justify-between bg-card border border-border hover:border-primary rounded-lg p-4 active:scale-95 transition"
              >
                <span className="font-semibold text-base">{s.size}</span>
                <span className="text-primary font-bold">{formatUZS(s.sale_price)}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PayDialog({
  open, onOpenChange, total, cart, onSuccess, cashierId, branchId, initialMethod,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  total: number;
  cart: CartLine[];
  onSuccess: () => void;
  cashierId?: string;
  branchId: string | null;
  initialMethod: "cash" | "company";
}) {
  const [method, setMethod] = useState<"cash" | "card" | "mixed" | "debt" | "company">("cash");
  const [cash, setCash] = useState<string>("");
  const [card, setCard] = useState<string>("");
  const [debtor, setDebtor] = useState<string>("");
  const [companyId, setCompanyId] = useState<string>("");
  const [employeeId, setEmployeeId] = useState<string>("");
  const [empSearch, setEmpSearch] = useState("");
  const [extra, setExtra] = useState("");
  const [extraMethod, setExtraMethod] = useState<"cash" | "card">("cash");
  const companies = useCompanies(open);
  const [busy, setBusy] = useState(false);
  const paying = useRef(false);

  useEffect(() => {
    if (open) {
      setMethod(initialMethod);
      setCash(String(total));
      setCard("");
      setDebtor("");
      setCompanyId("");
      setEmployeeId("");
      setEmpSearch("");
      setExtra("");
      setExtraMethod("cash");
    }
  }, [open, total, initialMethod]);

  // Лимит компании на один чек: всё что выше — доплачивает сотрудник
  useEffect(() => {
    if (method !== "company" || !companyId) return;
    const lim = Math.min(VOUCHER_LIMIT, companies.find((c) => c.id === companyId)?.limit ?? VOUCHER_LIMIT);
    const over = Math.max(0, total - lim);
    setExtra(over > 0 ? String(over) : "");
  }, [method, companyId, total, companies]);

  useEffect(() => {
    if (method === "debt" || method === "company") setCash("0");
  }, [method]);

  const cashNum = Number(cash) || 0;

  let given = 0;
  let cashPaid = 0;
  let cardPaid = 0;
  let debtAmount = 0;
  if (method === "cash") { given = cashNum; cashPaid = Math.min(cashNum, total); cardPaid = 0; }
  else if (method === "card") { given = total; cashPaid = 0; cardPaid = total; }
  else if (method === "debt") {
    // Долг: клиент может внести часть наличными, остальное записывается в долг
    cashPaid = Math.min(Math.max(0, cashNum), total);
    cardPaid = 0;
    debtAmount = Math.max(0, total - cashPaid);
    given = cashPaid;
  }
  else if (method === "company") {
    // Компания платит картой (безнал); сотрудник может доплатить из своего кармана
    const split = voucherPayment(total, Number(extra), extraMethod, companies.find((c) => c.id === companyId)?.limit ?? VOUCHER_LIMIT);
    cashPaid = split.cash;
    cardPaid = split.card;
    given = total;
  }
  else {
    // Смешанная: карта автоматически = остаток после наличных
    cashPaid = Math.min(Math.max(0, cashNum), total);
    cardPaid = Math.max(0, total - cashPaid);
    given = cashPaid + cardPaid;
  }

  const companyAmount = method === "company" ? Math.max(0, total - cashPaid - cardPaid) : 0;

  const change = method === "cash" ? Math.max(0, cashNum - total) : 0;
  const insufficient = method === "mixed" || method === "debt" || method === "company" ? false : given < total - 0.01;

  async function pay() {
    if (!cashierId || paying.current) return;
    if (insufficient) { toast.error("Недостаточно средств"); return; }
    if (method === "debt" && !debtor.trim()) { toast.error("Укажите, кто должен"); return; }
    if (method === "company" && (!companyId || !employeeId)) { toast.error("Выберите компанию и сотрудника"); return; }
    paying.current = true;
    setBusy(true);
    try {
      await queueSaleOffline({
        branch_id: branchId,
        cashier_id: cashierId,
        total,
        cash_amount: cashPaid,
        card_amount: cardPaid,
        given_amount: given,
        change_amount: change,
        payment_method: method,
        debt_amount: debtAmount,
        debtor_name: method === "debt" ? debtor.trim() : null,
        company_id: method === "company" ? companyId : null,
        company_employee_id: method === "company" ? employeeId : null,
        items: cart.map((l) => ({
          product_id: l.product_id,
          product_name: l.name,
          variant_size: l.variant_size ?? null,
          qty: l.qty,
          unit_price: l.unit_price,
          cost_price: l.cost_price,
          total: l.qty * l.unit_price,
        })),
      });
      onSuccess();
      toast.success(`Чек сохранён${change > 0 ? `. Сдача: ${formatUZS(change)}` : ""}`);
      void syncPendingSales().catch(() => { /* Receipt stays in the durable queue for automatic retry. */ });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      paying.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Оплата · {formatUZS(total)}</DialogTitle>
        </DialogHeader>
        <Tabs value={method} onValueChange={(v) => setMethod(v as any)}>
          <TabsList className="flex flex-wrap h-auto w-full gap-1">
            <TabsTrigger value="cash">Наличные</TabsTrigger>
            <TabsTrigger value="card">Карта</TabsTrigger>
            <TabsTrigger value="mixed">Смешанная</TabsTrigger>
            <TabsTrigger value="debt">Долг</TabsTrigger>
            <TabsTrigger value="company">Ваучер</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="space-y-3 pt-2">
          {method === "company" && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {companies.length === 0 && <div className="text-sm text-muted-foreground">Нет компаний. Админ добавляет их в разделе «Компании».</div>}
                {companies.map((c) => (
                  <Button key={c.id} type="button" variant={companyId === c.id ? "default" : "outline"} onClick={() => { setCompanyId(c.id); setEmployeeId(""); }}>{c.name}</Button>
                ))}
              </div>
              {companyId && (
                <>
                  <Input value={empSearch} onChange={(e) => setEmpSearch(e.target.value)} placeholder="Поиск сотрудника" className="h-10" />
                  <div className="max-h-48 overflow-y-auto grid gap-1">
                    {(companies.find((c) => c.id === companyId)?.employees ?? []).filter((e) => e.name.toLowerCase().includes(empSearch.toLowerCase())).map((e) => (
                      <Button key={e.id} type="button" variant={employeeId === e.id ? "default" : "secondary"} className="justify-start" onClick={() => setEmployeeId(e.id)}>
                        {e.name}{e.position ? ` · ${e.position}` : ""}
                      </Button>
                    ))}
                  </div>
                </>
              )}
              <div className="rounded-md border border-border p-2 space-y-2">
                <Label htmlFor="voucher-extra">Доплата сотрудника: {formatUZS(cashPaid + cardPaid)}</Label>
                <Input id="voucher-extra" type="number" inputMode="numeric" min={Math.max(0, total - Math.min(VOUCHER_LIMIT, companies.find((c) => c.id === companyId)?.limit ?? VOUCHER_LIMIT))} max={total} value={extra} onChange={(e) => setExtra(e.target.value)} placeholder="0" className="h-11 text-lg" />
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" aria-pressed={extraMethod === "cash"} variant={extraMethod === "cash" ? "default" : "outline"} className="h-12 text-base" onClick={() => setExtraMethod("cash")}>Наличные</Button>
                  <Button type="button" aria-pressed={extraMethod === "card"} variant={extraMethod === "card" ? "default" : "outline"} className="h-12 text-base" onClick={() => setExtraMethod("card")}>Пластик</Button>
                </div>
                <div className="text-xs text-muted-foreground">Лимит ваучера: {formatUZS(Math.min(VOUCHER_LIMIT, companies.find((c) => c.id === companyId)?.limit ?? VOUCHER_LIMIT))}</div>
                <div className="flex justify-between text-sm"><span>Ваучер компании</span><span className="font-semibold">{formatUZS(companyAmount)}</span></div>
              </div>
            </div>
          )}
          {method === "debt" && (
            <div>
              <label className="text-sm text-muted-foreground">Кто должен (имя)</label>
              <Input value={debtor} onChange={(e) => setDebtor(e.target.value)} placeholder="Например, Азиз" className="h-12 text-lg" />
            </div>
          )}
          {(method === "cash" || method === "mixed" || method === "debt") && (
            <div>
              <label className="text-sm text-muted-foreground">Наличные (клиент дал)</label>
              <Input type="number" inputMode="numeric" value={cash} onChange={(e) => setCash(e.target.value)} className="h-12 text-lg" />
            </div>
          )}
          {(method === "card" || method === "mixed") && (
            <div>
              <label className="text-sm text-muted-foreground">
                Карта{method === "mixed" ? " (автоматически = остаток)" : ""}
              </label>
              <Input
                type="number"
                inputMode="numeric"
                value={method === "card" ? String(total) : String(cardPaid)}
                readOnly
                className="h-12 text-lg bg-muted"
              />
            </div>
          )}
          <div className="bg-muted rounded-lg p-3 space-y-1 text-sm">
            <div className="flex justify-between"><span>К оплате:</span><span className="font-semibold">{formatUZS(total)}</span></div>
            {method === "company" ? <>
              <div className="flex justify-between"><span>Ваучер:</span><span>{formatUZS(companyAmount)}</span></div>
              <div className="flex justify-between"><span>Доплата · {extraMethod === "cash" ? "наличные" : "пластик"}:</span><span>{formatUZS(cashPaid + cardPaid)}</span></div>
            </> : <div className="flex justify-between"><span>Внесено:</span><span className={insufficient ? "text-destructive font-semibold" : "font-semibold"}>{formatUZS(given)}</span></div>}
            {method === "cash" && change > 0 && (
              <div className="flex justify-between text-primary text-base pt-1 border-t border-border">
                <span>Сдача:</span><span className="font-bold">{formatUZS(change)}</span>
              </div>
            )}
            {method === "debt" && (
              <div className="flex justify-between text-destructive text-base pt-1 border-t border-border">
                <span>В долг:</span><span className="font-bold">{formatUZS(debtAmount)}</span>
              </div>
            )}
            {insufficient && <div className="text-destructive text-xs">Недостаточно средств</div>}
          </div>
          <Button className="w-full h-14 text-lg font-bold" onClick={pay} disabled={busy || insufficient || (method === "company" && (!companyId || !employeeId))}>
            {busy ? "Сохранение…" : method === "company" ? "Пробить ваучер" : "Подтвердить оплату"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FreeItemDialog({
  open, onOpenChange, onAdd,
}: { open: boolean; onOpenChange: (v: boolean) => void; onAdd: (name: string, price: number, qty: number) => void }) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [qty, setQty] = useState("1");
  useEffect(() => { if (open) { setName(""); setPrice(""); setQty("1"); } }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Произвольная позиция</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Название</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Например, доп. услуга" />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>Цена</Label>
              <Input type="number" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
            <div>
              <Label>Кол-во</Label>
              <Input type="number" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
          </div>
          <Button
            className="w-full"
            onClick={() => {
              const p = Number(price);
              const q = Number(qty);
              if (!name.trim()) { toast.error("Введите название"); return; }
              if (!p || p <= 0) { toast.error("Цена > 0"); return; }
              if (!q || q <= 0) { toast.error("Количество > 0"); return; }
              onAdd(name.trim(), p, q);
            }}
          >Добавить в чек</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function FreeReceiptDialog({
  open, onOpenChange, onAdd,
}: { open: boolean; onOpenChange: (v: boolean) => void; onAdd: (amount: number) => void }) {
  const [amount, setAmount] = useState("");
  useEffect(() => { if (open) setAmount(""); }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Чек суммой</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div>
            <Label>Сумма чека</Label>
            <Input type="number" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-12 text-lg" autoFocus />
          </div>
          <div className="text-xs text-muted-foreground">
            Корзина будет заменена одной позицией и открыто окно оплаты.
          </div>
          <Button
            className="w-full h-12"
            onClick={() => {
              const a = Number(amount);
              if (!a || a <= 0) { toast.error("Сумма > 0"); return; }
              onAdd(a);
            }}
          >Перейти к оплате</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}


type CompanyOpt = { id: string; name: string; limit: number; employees: { id: string; name: string; position: string | null }[] };
function useCompanies(open: boolean): CompanyOpt[] {
  const [list, setList] = useState<CompanyOpt[]>([]);
  useEffect(() => {
    if (!open) return;
    try { const c = localStorage.getItem("gotti_companies"); if (c) setList(JSON.parse(c)); } catch {}
    if (!navigator.onLine) return;
    const last = Number(localStorage.getItem("gotti_companies_at") ?? 0);
    if (Date.now() - last < 5 * 60_000 && localStorage.getItem("gotti_companies")) return;
    (async () => {
      const { data } = await (supabase as any).from("companies").select("id,name,employee_limit,company_employees(id,name,position,is_active)").eq("is_active", true).order("name");
      if (!data) return;
      const v: CompanyOpt[] = data.map((c: any) => ({ id: c.id, name: c.name, limit: Number(c.employee_limit ?? 30000), employees: (c.company_employees ?? []).filter((e: any) => e.is_active).sort((a: any, b: any) => a.name.localeCompare(b.name)) }));
      setList(v);
      localStorage.setItem("gotti_companies", JSON.stringify(v));
      localStorage.setItem("gotti_companies_at", String(Date.now()));
    })();
  }, [open]);
  return list;
}
