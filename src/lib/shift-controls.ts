import { createClientOnlyFn } from "@tanstack/react-start";

// Keep IndexedDB shift operations in the browser, including in packaged apps.
export const startShift = createClientOnlyFn(async (input: {
  data: { branch_id: string | null; opening_cash: number };
}) => {
  const shifts = await import("./shifts.functions.client");
  return shifts.startShift(input);
});

export const endShift = createClientOnlyFn(async (input: {
  data: { closing_cash_actual: number };
}) => {
  const shifts = await import("./shifts.functions.client");
  return shifts.endShift(input);
});

export const getMyOpenShift = createClientOnlyFn(async () => {
  const shifts = await import("./shifts.functions.client");
  return shifts.getMyOpenShift();
});