import { useState } from "react";
import { Paperclip, Download } from "lucide-react";
import api from "../services/api";

const accept = ".pdf,.png,.jpg,.jpeg";
function path(id) {
  return "/accounting/" + encodeURIComponent(id) + "/receipts";
}
export function validateReceipt(file) {
  if (
    !file?.size ||
    file.size > 5 * 1024 * 1024 ||
    !/[.](pdf|png|jpe?g)$/i.test(file.name)
  )
    throw Error("Choose a PDF, JPG or PNG up to 5 MiB.");
}
export async function attach(id, file) {
  validateReceipt(file);
  const data = new FormData();
  data.append("file", file);
  await api.post(path(id), data, {
    headers: { "Content-Type": "multipart/form-data" },
  });
}
export function ReceiptField() {
  return (
    <label>
      Bill or receipt (optional)
      <input type="file" name="receipt" accept={accept} />
      <small>
        PDF, JPG or PNG · Maximum 5 MiB. An admin records the payment
        separately.
      </small>
    </label>
  );
}
export function Receipts({ row, load }) {
  const [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  async function run(status, action) {
    setError("");
    setBusy(status);
    try {
      await action();
    } catch (e) {
      setError(
        e.response?.data?.error ||
          (!e.isAxiosError && e.message) ||
          "File unavailable. Try again.",
      );
    } finally {
      setBusy("");
    }
  }
  async function download(file) {
    const res = await api.get(path(row.id) + "/" + file.id, {
      responseType: "blob",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(res.data);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return (
    <section className="my-3 bg-slate-50 border border-slate-200 rounded-xl p-3 print:hidden">
      <div className="barline">
        <strong>Bills & receipts · {row.receipts?.length || 0}</strong>
        {!row.void && (
          <label className="minor cursor-pointer focus-within:ring-2">
            <Paperclip size={15} /> Upload receipt
            <input
              className="sr-only"
              type="file"
              accept={accept}
              disabled={!!busy}
              onChange={(e) => {
                const file = e.target.files[0];
                e.target.value = "";
                if (file)
                  run("Uploading…", async () => {
                    await attach(row.id, file);
                    await load();
                  });
              }}
            />
          </label>
        )}
      </div>
      {!row.void && (
        <small>
          PDF, JPG or PNG · Up to 5 MiB per file. Uploading a receipt does not
          change the balance.
        </small>
      )}
      {row.receipts?.map((file) => (
        <div className="barline mt-2" key={file.id}>
          <button
            type="button"
            className="text-blue-700 text-left hover:underline"
            disabled={!!busy}
            onClick={() => run("Downloading…", () => download(file))}
          >
            <Download size={15} className="inline" /> {file.name}
          </button>
          <small>
            {file.role === "admin" ? "Admin" : "Member"} ·{" "}
            {Math.ceil(file.size / 1024)} KB
          </small>
        </div>
      ))}
      {busy && <p role="status">{busy}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
