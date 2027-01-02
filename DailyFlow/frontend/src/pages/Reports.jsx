import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { cash, summary, money } from "./books";

export function Reports({ items, month }) {
  const entries = cash(items);
  const data = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(month + "-01T12:00:00Z");
    d.setUTCMonth(d.getUTCMonth() - 5 + i);
    const key = d.toISOString().slice(0, 7);
    const { income, expense } = summary(entries, key);
    return {
      name: d.toLocaleString("en-IN", { month: "short", timeZone: "UTC" }),
      Income: income,
      Expense: expense,
    };
  });
  const { income, cost, gross, operating, net } = summary(entries, month);
  const lines = [
    ["Revenue", income, "#5341db"],
    ["Cost of sales", cost, "#ef679d"],
    ["Gross profit", gross, "#00ac85"],
    ["Operating cost", operating, "#ef8351"],
    ["Net profit", net, "#099662"],
  ];
  const max = Math.max(1, ...lines.map(([, v]) => Math.abs(v)));
  return (
    <>
      <article>
        <div className="barline">
          <h2>Income vs Expense</h2>
          <div className="text-xs flex gap-4">
            <span>
              <b style={{ color: "#5341db" }}>■</b> Income
            </span>
            <span>
              <b style={{ color: "#f99bc3" }}>■</b> Expense
            </span>
          </div>
        </div>
        <ResponsiveContainer height={235} width="100%">
          <BarChart
            data={data}
            margin={{ top: 22, right: 6, bottom: 0, left: -4 }}
          >
            <CartesianGrid vertical={false} stroke="#eef1f6" />
            <XAxis
              tickLine={false}
              axisLine={false}
              dataKey="name"
              fontSize={12}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              fontSize={11}
              tickFormatter={(v) =>
                "₹" + (v / 100).toLocaleString("en-US", { notation: "compact" })
              }
            />
            <Tooltip formatter={money} cursor={{ fill: "#f4f6fb" }} />
            <Bar
              dataKey="Income"
              fill="#5341db"
              maxBarSize={32}
              radius={[5, 5, 0, 0]}
            />
            <Bar
              dataKey="Expense"
              fill="#f99bc3"
              maxBarSize={32}
              radius={[5, 5, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
        <small>
          Six months ending {month} · Payments appear on the date money moved.
        </small>
      </article>
      <article>
        <div className="barline">
          <h2>Profit & Loss</h2>
          <small>{month} · Cash basis</small>
        </div>
        {lines.map(([label, value, color]) => (
          <div className="mt-5" key={label}>
            <div className="barline mb-2">
              <span>{label}</span>
              <b>{money(value)}</b>
            </div>
            <div className="h-1.5 rounded bg-slate-100">
              <div
                style={{
                  background: value < 0 ? "#ce3551" : color,
                  width: (Math.abs(value) / max) * 100 + "%",
                  height: "100%",
                  borderRadius: 10,
                }}
              />
            </div>
          </div>
        ))}
        <p className="mt-5">
          <small>
            Includes direct entries and payments. Unpaid balances and asset
            valuations are excluded.
          </small>
        </p>
      </article>
    </>
  );
}
