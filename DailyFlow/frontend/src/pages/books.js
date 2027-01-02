export const money = (n) =>
  (n / 100).toLocaleString("en-IN", { style: "currency", currency: "INR" });
export const total = (rows) => rows.reduce((n, r) => n + r.amount, 0);
export const balance = (r) =>
  r.amount - total(r.payments.filter((p) => !p.void));
export function cash(rows) {
  return rows
    .filter((r) => !r.void)
    .flatMap((r) =>
      r.payments
        ? r.payments
            .filter((p) => !p.void)
            .map((p) => ({
              ...p,
              title: r.number + " · " + r.client,
              kind: r.kind === "bill" ? "expense" : "income",
              category: r.category,
            }))
        : r.kind === "asset"
          ? []
          : [r],
    );
}
export function summary(entries, month) {
  const subset = entries.filter((r) => r.date.startsWith(month));
  const income = total(subset.filter((r) => r.kind === "income")),
    expenses = subset.filter((r) => r.kind === "expense");
  const expense = total(expenses),
    cost = total(expenses.filter((r) => r.category === "Cost of sales"));
  return {
    income,
    expense,
    cost,
    gross: income - cost,
    operating: expense - cost,
    net: income - expense,
  };
}
