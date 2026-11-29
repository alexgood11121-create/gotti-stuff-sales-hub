import { describe, expect, test } from "bun:test";
import { voucherPayment, summarizeShift, type SummarySale } from "./payment-totals";

describe("Ваучеры", () => {
  test("компания оплачивает максимум 30 000 даже с большим настроенным лимитом", () => {
    expect(voucherPayment(45_000, 0, "cash", 50_000)).toEqual({ company: 30_000, personal: 15_000, cash: 15_000, card: 0 });
  });
  test("чек ниже 30 000 полностью входит в ваучер", () => {
    expect(voucherPayment(22_000, 0, "cash").company).toBe(22_000);
  });
  test("кассир выбирает пластик для остатка", () => {
    expect(voucherPayment(45_000, 15_000, "card")).toEqual({ company: 30_000, personal: 15_000, cash: 0, card: 15_000 });
  });
  test("уменьшенный вручную остаток не превышает лимит компании", () => {
    expect(voucherPayment(45_000, 1_000, "cash").company).toBe(30_000);
  });
});

const sale: SummarySale = { client_uuid: "one", cashier_id: "cashier", created_at: "2026-11-29T15:10:00Z", total: 45_000, cash_amount: 15_000, card_amount: 0, payment_method: "company", company_id: "business", company_employee_id: "employee" };
test("ваучер входит в продажи, не в наличные, сотрудник и компания сохранены", () => {
  const result = summarizeShift([sale, sale], "cashier", "2026-11-29T15:00:00Z", new Map([["business", "Бизнес"], ["employee", "Азиз"]]));
  expect(result).toMatchObject({ cash: 15_000, card: 0, company: 30_000, total: 45_000, count: 1 });
  expect(result.companies[0]).toMatchObject({ company: "Бизнес", employee: "Азиз", companyAmount: 30_000 });
});
test("пластик и долг считаются отдельно", () => {
  const result = summarizeShift([{ ...sale, cash_amount: 0, card_amount: 15_000 }, { ...sale, client_uuid: "debt", payment_method: "debt", total: 10_000, cash_amount: 2_000 }], "cashier", "2026-11-29T15:00:00Z");
  expect(result).toMatchObject({ cash: 2_000, card: 15_000, company: 30_000, debt: 8_000, total: 55_000 });
});
test("отменённые, чужие и предыдущие продажи не входят в смену", () => {
  expect(summarizeShift([{ ...sale, status: "cancelled" }, sale, { ...sale, client_uuid: "old", created_at: "2026-11-28T15:00:00Z" }, { ...sale, client_uuid: "other", cashier_id: "other" }], "cashier", "2026-11-29T15:00:00Z").total).toBe(0);
});