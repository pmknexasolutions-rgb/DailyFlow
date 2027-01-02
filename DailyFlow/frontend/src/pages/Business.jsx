import { ClaimInfo, ClaimSummary } from "./Claims";
import { Receipts, ReceiptField, attach, validateReceipt } from "./Receipts";
import { useState, useEffect, useRef } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { RefreshCw, Plus, X } from "lucide-react";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import { accounts } from "../components/Modules";
import api from "../services/api";
import { money, total, balance, cash, summary } from "./books";
import { Reports } from "./Reports";

const modules = {
  buying: ["Buying", "Purchase order", "Vendor", "Item"],
  selling: ["Selling", "Sales order", "Customer", "Item"],
  stock: ["Stock", "Stock movement", "SKU", "Item"],
  manufacturing: ["Manufacturing", "Work order", "Batch reference", "Product"],
  quality: ["Quality", "Inspection", "Batch reference", "Check"],
  support: ["Support", "Ticket", null, "Subject"],
};
const actions = {
  payables: ["bill"],
  receivables: ["invoice"],
  assets: ["asset"],
  transactions: ["income", "expense"],
  reports: ["income", "expense"],
};
const today = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);
const uuid = () => crypto.randomUUID().replaceAll("-", "");
const errorText = (e) =>
  e.response?.data?.error ||
  "Could not reach DailyFlow. Check your connection and retry.";
function Settings() {
  const { user } = useAuth();
  const key = "pmk-density-" + user.uid;
  const [compact, set] = useState(localStorage.getItem(key) === "compact");
  return (
    <DashboardLayout title="Settings">
      <div className="erp">
        <article>
          <h2>Account</h2>
          <p className="my-3">
            {user.name} · {user.email}
          </p>
          <Link
            className="minor"
            to={user.role === "member" ? "/member/password" : "/admin/password"}
          >
            Change password
          </Link>
        </article>
        <article>
          <h2>Display on this device</h2>
          <label className="mt-3">
            <input
              type="checkbox"
              checked={compact}
              onChange={(e) => {
                set(e.target.checked);
                localStorage.setItem(
                  key,
                  e.target.checked ? "compact" : "normal",
                );
                document
                  .querySelector(".workspace")
                  .classList.toggle("compact", e.target.checked);
              }}
            />{" "}
            Compact navigation
          </label>
        </article>
      </div>
    </DashboardLayout>
  );
}
export function Business({ documentSection }) {
  const { user } = useAuth();
  const page = useLocation().pathname.split("/")[1],
    section = useParams().section || documentSection;
  if (page === "settings") return <Settings />;
  if (page === "accounting" && !Object.hasOwn(accounts, section))
    return <Navigate to="/accounting/reports" replace />;
  return (
    <Register
      key={[user.uid, user.role, page, section].join("/")}
      page={page}
      section={section}
    />
  );
}
function Register({ page, section }) {
  const { user } = useAuth(),
    admin = user.role === "admin",
    books = page === "accounting";
  const [title, kind, detail, label] = modules[page] || [accounts[section]];
  const url = books
    ? admin
      ? "/accounting"
      : "/accounting/mine"
    : "/operations/" + page;
  const [data, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [form, show] = useState(null),
    [query, search] = useState(""),
    [month, select] = useState(today().slice(0, 7));
  const [filter, setFilter] = useState("");
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      setData((await api.get(url)).data);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    load();
  }, []);
  const start = (type, row, part) =>
    show({ type, row, part, requestId: uuid() });
  const reports = section === "reports",
    transactions = section === "transactions";
  const items = data?.items || [];
  const rows = books
    ? items.filter((r) => actions[section].includes(r.kind))
    : items;
  const active = rows.filter((r) => !r.void);
  const vendorRows = active.filter((r) => !r.claimStatus);
  const canManage = (r) => admin && (!r.claimStatus || data?.canReview);
  const documents = ["payables", "receivables"].includes(section);
  const stats = transactions ? summary(cash(items), month) : null;
  const state = (r) =>
    r.void
      ? "Void"
      : r.claimStatus ||
        (r.payments
          ? balance(r) === 0
            ? "Paid"
            : r.due < today()
              ? "Overdue"
              : balance(r) < r.amount
                ? "Partial"
                : "Unpaid"
          : r.stage || r.kind);
  const visible = rows.filter(
    (r) =>
      (!filter || state(r) === filter) &&
      [
        r.title,
        r.claimName,
        r.claimEmail,
        r.number,
        r.client,
        r.detail,
        r.owner,
        r.note,
        r.date,
        r.category,
        r.custodian,
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const stock = new Map();
  if (page === "stock")
    for (const r of rows)
      stock.set(
        r.detail,
        (stock.get(r.detail) || 0) +
          (r.stage === "In" ? r.quantity : -r.quantity),
      );
  return (
    <DashboardLayout
      title={title}
      action={
        <button aria-label="Refresh" disabled={busy} onClick={load}>
          <RefreshCw size={17} className={busy ? "animate-spin" : ""} />
        </button>
      }
    >
      <div className="erp">
        {error && <p role="alert">{error}</p>}
        {busy && <p role="status">Loading records…</p>}
        {data && (
          <>
            <div className="barline controls">
              {reports || transactions ? (
                <label>
                  Report month{" "}
                  <input
                    type="month"
                    value={month}
                    max={today().slice(0, 7)}
                    onChange={(e) => {
                      if (e.target.value && e.target.validity.valid)
                        select(e.target.value);
                    }}
                  />
                </label>
              ) : (
                <h2>
                  {books
                    ? {
                        assets: "Asset register",
                        payables: "Bills & claims",
                        receivables: "Client invoices",
                      }[section]
                    : kind + "s"}{" "}
                  · {active.length}
                </h2>
              )}
              <div className="barline">
                {(books ? actions[section] : [kind]).map((k) => (
                  <button className="primary" key={k} onClick={() => start(k)}>
                    <Plus size={15} /> Add {k.toLowerCase()}
                  </button>
                ))}
              </div>
            </div>
            {documents && !admin && (
              <small>
                Only your submissions are shown. An admin can record payments or
                correct an entry.
              </small>
            )}
            {reports ? (
              <Reports items={items} month={month} />
            ) : (
              <>
                {section === "payables" && <ClaimSummary rows={active} />}
                {documents &&
                  (section !== "payables" || vendorRows.length > 0) && (
                    <article className="barline">
                      <strong>
                        {section === "payables"
                          ? "Other bills outstanding"
                          : "Outstanding"}{" "}
                        ·{" "}
                        {money(vendorRows.reduce((n, r) => n + balance(r), 0))}
                      </strong>
                      <span>
                        Overdue ·{" "}
                        {money(
                          vendorRows
                            .filter((r) => r.due < today())
                            .reduce((n, r) => n + balance(r), 0),
                        )}
                      </span>
                    </article>
                  )}
                {transactions && (
                  <article>
                    <div className="barline">
                      <b>Income {money(stats.income)}</b>
                      <b>Expenses {money(stats.expense)}</b>
                      <b>Net {money(stats.net)}</b>
                    </div>
                    <small>
                      Monthly totals include bill and invoice payments. Direct
                      entries for all dates appear below.
                    </small>
                  </article>
                )}
                {section === "assets" && (
                  <article>
                    Purchase value · <b>{money(total(active))}</b>
                  </article>
                )}
                {page === "stock" && (
                  <article>
                    <h2>On hand by SKU</h2>
                    <div className="flex flex-wrap gap-3 mt-2">
                      {[...stock].map(([sku, n]) => (
                        <button
                          className="minor"
                          key={sku}
                          onClick={() => search(sku)}
                        >
                          {sku} · {n}
                          {n < 0 ? " · Check balance" : ""}
                        </button>
                      ))}
                    </div>
                    <small>
                      Record receipts and issues here. Use an opposite movement
                      to correct a quantity.
                    </small>
                  </article>
                )}
                {["selling", "buying"].includes(page) && (
                  <Link
                    className="minor"
                    to={
                      page === "buying"
                        ? "/accounting/payables"
                        : "/accounting/receivables"
                    }
                  >
                    Record{" "}
                    {page === "buying"
                      ? "vendor bills in Payables"
                      : "customer invoices in Receivables"}{" "}
                    separately →
                  </Link>
                )}
                <div className="barline">
                  <input
                    type="search"
                    placeholder="Search records"
                    aria-label="Search records"
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  <select
                    aria-label="Filter by status"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">All statuses</option>
                    {[...new Set(rows.map(state))].map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </div>
                {!visible.length && (
                  <article>
                    {rows.length
                      ? "No matching records."
                      : "No records yet. Use Add above to create the first one."}
                  </article>
                )}
                {visible.map((r) => (
                  <article key={r.id}>
                    <div className="barline">
                      <h2>
                        {r.number && r.number + " · "}
                        {r.title}
                      </h2>
                      <span
                        className="tag"
                        style={
                          r.claimStatus
                            ? {
                                Pending: {
                                  background: "#fff3d6",
                                  color: "#865200",
                                },
                                Rejected: {
                                  background: "#ffe7e9",
                                  color: "#a61b34",
                                },
                                Approved: {
                                  background: "#e3f0ff",
                                  color: "#0755ae",
                                },
                                "Partially paid": {
                                  background: "#ffedd5",
                                  color: "#9a3412",
                                },
                              }[state(r)]
                            : undefined
                        }
                      >
                        {state(r)}
                      </span>
                    </div>
                    <p className="my-2">
                      {[
                        r.date,
                        r.client,
                        r.owner,
                        r.detail,
                        r.quantity && "Qty " + r.quantity,
                        r.category,
                        r.custodian,
                        !r.claimStatus && r.due && "Due " + r.due,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {r.claimStatus && (
                      <ClaimInfo
                        row={r}
                        review={data.canReview}
                        start={start}
                      />
                    )}
                    <p className="whitespace-pre-wrap">{r.note}</p>
                    {r.response && (
                      <p className="mt-2">Update · {r.response}</p>
                    )}
                    {r.amount && (
                      <div className="barline my-3">
                        <b>{money(r.amount)}</b>
                        {r.payments &&
                          !r.void &&
                          (!r.claimStatus || r.decision === "Approved") && (
                            <strong>Balance {money(balance(r))}</strong>
                          )}
                      </div>
                    )}
                    {(admin || r.claimStatus) &&
                      r.payments?.map((p, i) => (
                        <div
                          key={p.requestId || i}
                          className="barline border-t border-slate-100 py-2"
                        >
                          <span>
                            {p.date} · {money(p.amount)} {p.method}{" "}
                            {p.transaction} {p.note}
                          </span>
                          {p.void ? (
                            <small>Void · {p.void.reason}</small>
                          ) : (
                            canManage(r) && (
                              <button
                                className="minor"
                                onClick={() => start("void", r, p)}
                              >
                                Void payment
                              </button>
                            )
                          )}
                        </div>
                      ))}
                    {r.kind === "bill" && <Receipts row={r} load={load} />}
                    {r.void ? (
                      <small>Voided{admin && " · " + r.void.reason}</small>
                    ) : (
                      <div className="barline mt-3">
                        {canManage(r) &&
                          (!r.claimStatus || r.decision === "Approved") &&
                          r.payments &&
                          balance(r) > 0 && (
                            <button
                              className="primary"
                              onClick={() => start("payment", r)}
                            >
                              {r.claimStatus
                                ? "Record reimbursement"
                                : "Record payment"}
                            </button>
                          )}
                        {r.payments && (
                          <button
                            className="minor"
                            onClick={(e) => {
                              const card = e.currentTarget.closest("article");
                              card.classList.add("printing");
                              window.print();
                              card.classList.remove("printing");
                            }}
                          >
                            Print {r.kind}
                          </button>
                        )}
                        {canManage(r) &&
                          books &&
                          !r.payments?.some((p) => !p.void) && (
                            <button
                              className="minor"
                              onClick={() => start("void", r)}
                            >
                              Void entry
                            </button>
                          )}
                        {!books && admin && page !== "stock" && (
                          <button
                            className="minor"
                            onClick={() => start("update", r)}
                          >
                            Update status
                          </button>
                        )}
                      </div>
                    )}
                  </article>
                ))}
              </>
            )}
            {form && (
              <Editor
                showUploadError={setError}
                {...{
                  form,
                  admin,
                  url,
                  books,
                  page,
                  label,
                  detail,
                  stages: data.stages,
                  close: () => show(null),
                  load,
                }}
              />
            )}
          </>
        )}
      </div>
    </DashboardLayout>
  );
}
function Editor({
  showUploadError,
  form,
  admin,
  url,
  books,
  page,
  label,
  detail,
  stages,
  close,
  load,
}) {
  const { type, row, part, requestId } = form;
  const [error, set] = useState(""),
    [saving, save] = useState(false);
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  const [method, setMethod] = useState("UPI");
  const decision = ["approve", "reject", "retry"].includes(type);
  const claimPayment = type === "payment" && row?.claimStatus;
  const memberBill = type === "bill" && !admin;
  const update = type === "update",
    payment = type === "payment",
    voiding = type === "void";
  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    const values = Object.fromEntries(new FormData(e.currentTarget));
    const file = values.receipt;
    delete values.receipt;
    const hasFile = !!file?.name;
    if (hasFile) {
      try {
        validateReceipt(file);
      } catch (e) {
        set(e.message);
        return;
      }
    }
    save(true);
    try {
      const result = await api.post(
        books && row ? url + "/" + row.id + "/" + type : url,
        {
          ...values,
          ...(memberBill ? { due: values.date } : {}),
          kind: type,
          requestId: row && !books ? row.id : requestId,
          update,
          previous: row?.stage,
          paymentId: part?.requestId,
        },
      );
      if (hasFile) {
        try {
          await attach(row?.id || result.data.id, file);
        } catch (e) {
          close();
          await load();
          showUploadError(
            (payment ? "Payment" : "Bill") +
              " saved. Receipt upload failed. " +
              (e.response?.data?.error ||
                "Use Upload receipt on the bill to retry."),
          );
          return;
        }
      }
      close();
      load();
    } catch (e) {
      set(errorText(e));
      save(false);
    }
  };
  const field = (name, caption, props = {}) => (
    <label>
      {caption}
      <input name={name} required maxLength={120} {...props} />
    </label>
  );
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <form onSubmit={submit}>
        <div className="barline">
          <h2>
            {decision
              ? {
                  approve: "Approve claim",
                  reject: "Reject claim",
                  retry: "Retry notification",
                }[type]
              : claimPayment
                ? "Record reimbursement"
                : memberBill
                  ? "Add bill for reimbursement"
                  : voiding
                    ? "Void " + (part ? "payment" : "entry")
                    : update
                      ? "Update status"
                      : payment
                        ? "Record payment"
                        : "Add " + type.toLowerCase()}
          </h2>
          <button
            type="button"
            disabled={saving}
            aria-label="Close"
            onClick={close}
          >
            <X size={18} />
          </button>
        </div>
        {row && (
          <strong>
            {row.title} {payment && " · Balance " + money(balance(row))}
          </strong>
        )}
        {decision ? (
          <>
            <p>
              {row.claimName} · {money(row.amount)}
            </p>
            {type === "reject" ? (
              field("reason", "Reason for rejection", { maxLength: 250 })
            ) : (
              <p>
                {type === "approve"
                  ? "Approve this expense for manual reimbursement? This will notify the member."
                  : "Resubmit the latest email notification?"}
              </p>
            )}
          </>
        ) : voiding ? (
          field("reason", "Reason for voiding", { maxLength: 160 })
        ) : (
          <>
            {!update && (
              <>
                {memberBill && (
                  <>
                    <p>
                      Submit an expense you paid for the company. Your manager
                      will review it before reimbursement.
                    </p>
                    {field("upi", "Your UPI ID (optional)", {
                      required: false,
                      maxLength: 100,
                      placeholder: "name@bank",
                    })}
                  </>
                )}
                {claimPayment && (
                  <>
                    <p>
                      Record money already paid to <b>{row.claimName}</b>.
                      DailyFlow does not transfer money.
                    </p>
                    <label>
                      Payment method
                      <select
                        name="method"
                        value={method}
                        onChange={(e) => setMethod(e.target.value)}
                      >
                        <option>UPI</option>
                        <option>Bank transfer</option>
                        <option>Cash</option>
                      </select>
                    </label>
                    {field(
                      "transaction",
                      method === "Cash"
                        ? "Receipt number (optional)"
                        : "Transaction ID",
                      { required: method !== "Cash", maxLength: 80 },
                    )}
                  </>
                )}
                {!payment && field("title", label || "Description")}
                {detail && field("detail", detail)}
                {["invoice", "bill"].includes(type) && (
                  <>
                    {field("client", type === "bill" ? "Vendor" : "Client")}
                    {field("number", "Reference number", { maxLength: 32 })}
                    {!memberBill && field("due", "Due date", { type: "date" })}
                  </>
                )}
                {["expense", "bill"].includes(type) && (
                  <label>
                    Category
                    <select name="category">
                      <option>Operating cost</option>
                      <option>Cost of sales</option>
                    </select>
                  </label>
                )}
                {type === "asset" && (
                  <>
                    {field("category", "Asset class", { maxLength: 50 })}
                    {field("custodian", "Assigned to (optional)", {
                      required: false,
                      maxLength: 100,
                    })}
                  </>
                )}
                {detail &&
                  page !== "quality" &&
                  field("quantity", "Quantity", {
                    type: "number",
                    min: 1,
                    max: 999999999,
                  })}
                {(books || ["selling", "buying"].includes(page)) &&
                  field("amount", "Amount (₹)", {
                    type: "number",
                    step: "0.01",
                    min: "0.01",
                    defaultValue: claimPayment
                      ? (balance(row) / 100).toFixed(2)
                      : undefined,
                    max: payment ? balance(row) / 100 : 9999999999.99,
                  })}
                {field(
                  "date",
                  memberBill
                    ? "Expense date"
                    : payment
                      ? "Payment date"
                      : "Date",
                  {
                    type: "date",
                    defaultValue: today(),
                    max: books || page === "stock" ? today() : undefined,
                    min: row?.date,
                  },
                )}
              </>
            )}
            {(type === "bill" || (payment && row?.kind === "bill")) && (
              <ReceiptField />
            )}
            {!books &&
              (page === "support" && !update ? (
                <input type="hidden" name="stage" value="Open" />
              ) : (
                <label>
                  {page === "stock" ? "Direction" : "Status"}
                  <select name="stage" defaultValue={row?.stage}>
                    {stages.map((s) => (
                      <option key={s}>{s}</option>
                    ))}
                  </select>
                </label>
              ))}
            <label>
              {update ? "Status note" : "Notes"}
              <textarea
                name={update ? "response" : "note"}
                defaultValue={row?.response}
                maxLength={books ? 300 : 500}
              />
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary justify-center" disabled={saving}>
          {saving
            ? "Saving…"
            : decision
              ? {
                  approve: "Confirm approval",
                  reject: "Confirm rejection",
                  retry: "Retry email",
                }[type]
              : claimPayment
                ? "Confirm payment"
                : memberBill
                  ? "Submit claim"
                  : voiding
                    ? "Confirm void"
                    : "Save"}
        </button>
      </form>
    </dialog>
  );
}
