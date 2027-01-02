import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { money, balance, total } from "./books";

export function ClaimSummary({ rows }) {
  const claims = rows.filter(
    (r) => r.claimStatus && !r.void && r.decision !== "Rejected",
  );
  const approved = claims.filter((r) => r.decision === "Approved");
  const paid = approved.reduce((n, r) => n + r.amount - balance(r), 0);
  const cards = [
    ["Total claims", total(claims), "#104d9e"],
    [
      "Pending approval",
      total(claims.filter((r) => r.decision === "Pending")),
      "#a96309",
    ],
    ["Amount payable", total(approved) - paid, "#6544c1"],
    ["Total paid", paid, "#08775c"],
  ];
  return (
    <section>
      <div className="barline mb-3">
        <h2>Reimbursements</h2>
        <small>Excludes rejected and voided claims</small>
      </div>
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {cards.map(([label, value, color]) => (
          <article
            key={label}
            style={{ padding: "16px", borderTop: "3px solid " + color }}
          >
            <small>{label}</small>
            <div
              className="font-bold text-lg mt-1 tabular-nums"
              style={{ color }}
            >
              {money(value)}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
export function ClaimInfo({ row: r, review, start }) {
  return (
    <section className="rounded-xl bg-blue-50 p-3 mb-3">
      <b>Reimburse {r.claimName}</b>
      {r.claimEmail && <span> · {r.claimEmail}</span>}
      {r.upi && <p className="print:hidden">UPI ID · {r.upi}</p>}
      {r.reason && (
        <p className="text-red-800">Rejection reason · {r.reason}</p>
      )}
      {r.decision === "Approved" && (
        <p>
          Paid {money(r.amount - balance(r))} of {money(r.amount)}
        </p>
      )}
      {review && r.claimMail && (
        <div className="barline mt-2 print:hidden">
          <small>Latest email · {r.claimMail}</small>
          {!["Submitted", "Queued"].includes(r.claimMail) && (
            <button className="minor" onClick={() => start("retry", r)}>
              Retry email
            </button>
          )}
        </div>
      )}
      {review && r.decision === "Pending" && !r.void && (
        <div className="mt-3 flex gap-2 print:hidden">
          <button className="primary" onClick={() => start("approve", r)}>
            Approve
          </button>
          <button className="minor" onClick={() => start("reject", r)}>
            Reject
          </button>
        </div>
      )}
    </section>
  );
}

export function ManagerClaims() {
  const { user } = useAuth();
  const [rows, setRows] = useState(null);
  const enabled =
    user.role === "admin" &&
    user.email?.toLowerCase() === "pmknexasolutions@gmail.com";
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api
      .get("/accounting/reimbursements", { signal: controller.signal })
      .then((r) => setRows(r.data.items))
      .catch(() => {
        if (!controller.signal.aborted) setRows(false);
      });
    return () => controller.abort();
  }, [enabled]);
  if (!enabled || rows === null) return null;
  return (
    <div className="erp mb-6">
      {rows ? (
        <ClaimSummary rows={rows} />
      ) : (
        <p>Reimbursement totals unavailable.</p>
      )}
      <Link
        to="/accounting/payables"
        className="text-indigo-700 font-semibold justify-self-start"
      >
        Review claims in Payables →
      </Link>
    </div>
  );
}
