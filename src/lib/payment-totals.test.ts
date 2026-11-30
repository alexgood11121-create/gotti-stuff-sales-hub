import { describe, test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { voucherPayment, summarizeShift, type SummarySale } from "./payment-totals";

describe("Ваучеры", () => {
  test("компания оплачивает максимум 30 000 даже с большим настроенным лимитом", () => {
    deepStrictEqual(voucherPayment(45_000, 0, "cash", 50_000), { company: 30_000, personal: 15_000, cash: 15_000, card: 0 });
  });
  test("чек ниже 30 000 полностью входит в ваучер", () => {
    strictEqual(voucherPayment(22_000, 0, "cash").company, 22_000);
  });
  test("кассир выбирает пластик для остатка", () => {
    deepStrictEqual(voucherPayment(45_000, 15_000, "card"), { company: 30_000, personal: 15_000, cash: 0, card: 15_000 });
  });
  test("уменьшенный вручную остаток не превышает лимит компании", () => {
    strictEqual(voucherPayment(45_000, 1_000, "cash").company, 30_000);
  });
});

const sale: SummarySale = { client_uuid: "one", cashier_id: "cashier", created_at: "2026-11-29T15:10:00Z", total: 45_000, cash_amount: 15_000, card_amount: 0, payment_method: "company", company_id: "business", company_employee_id: "employee" };
test("ваучер входит в продажи, не в наличные, сотрудник и компания сохранены", () => {
  const result = summarizeShift([sale, sale], "cashier", "2026-11-29T15:00:00Z", new Map([["business", "Бизнес"], ["employee", "Азиз"]]));
  deepStrictEqual([result.cash, result.card, result.company, result.total, result.count], [15_000, 0, 30_000, 45_000, 1]);
  strictEqual(result.companies[0]?.company, "Бизнес");
  strictEqual(result.companies[0]?.employee, "Азиз");
  strictEqual(result.companies[0]?.companyAmount, 30_000);
});
test("пластик и долг считаются отдельно", () => {
  const result = summarizeShift([{ ...sale, cash_amount: 0, card_amount: 15_000 }, { ...sale, client_uuid: "debt", payment_method: "debt", total: 10_000, cash_amount: 2_000 }], "cashier", "2026-11-29T15:00:00Z");
  deepStrictEqual([result.cash, result.card, result.company, result.debt, result.total], [2_000, 15_000, 30_000, 8_000, 55_000]);
});
test("отменённые, чужие и предыдущие продажи не входят в смену", () => {
  strictEqual(summarizeShift([{ ...sale, status: "cancelled" }, sale, { ...sale, client_uuid: "old", created_at: "2026-11-28T15:00:00Z" }, { ...sale, client_uuid: "other", cashier_id: "other" }], "cashier", "2026-11-29T15:00:00Z").total, 0);
});