import { test } from "node:test";
import assert from "node:assert/strict";
import { cash, balance, summary } from "../src/pages/books.js";

test("cash reports use payment dates and exclude voids, unpaid amounts and asset values", () => {
  const date = "2026-12-30";
  const invoice = {
    kind: "invoice",
    amount: 100000,
    date,
    payments: [
      { amount: 50025, date },
      { date, amount: 5000, void: {} },
      { amount: 10000, date: "2027-01-01" },
    ],
  };
  const records = cash([
    invoice,
    {
      kind: "bill",
      category: "Cost of sales",
      date,
      amount: 40000,
      payments: [{ date, amount: 20000 }],
    },
    { kind: "asset", date, amount: 90000 },
    { kind: "expense", date, amount: 8000 },
    { kind: "income", date, amount: 30000, void: {} },
  ]);
  assert.equal(balance(invoice), 39975);
  assert.deepEqual(summary(records, "2026-12"), {
    income: 50025,
    expense: 28000,
    cost: 20000,
    gross: 30025,
    operating: 8000,
    net: 22025,
  });
  assert.equal(summary(records, "2027-01").income, 10000);
});
