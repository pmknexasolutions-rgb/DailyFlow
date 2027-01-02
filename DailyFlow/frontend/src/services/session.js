import axios from "axios";

// Vercel proxies only the session endpoints. Local development uses Vite's
// existing /api proxy or the developer's configured backend.
const server = import.meta.env?.PROD && window.location.hostname.endsWith(".vercel.app")
  ? "/api" : import.meta.env?.VITE_API_BASE_URL || "/api";
let warmup;
export function wakeServer(options = {}) {
  const signal = options instanceof AbortSignal ? options : options.signal;
  if (signal) return axios.get(server + "/health", { timeout: 15000, signal }).catch(() => undefined);
  if (!warmup) {
    warmup = axios.get(server + "/health", { timeout: 15000 })
      .catch(() => undefined)
      .finally(() => { warmup = null; });
  }
  return warmup;
}

export function temporaryFailure(err) {
  return ["ERR_NETWORK","ECONNABORTED","ETIMEDOUT","INVALID_SESSION_RESPONSE"].includes(err.code)
    || [408,502,503,504].includes(err.response?.status);
}

// Both endpoints only read the signed-in user's profile. Never retry
// passwords, account creation, password resets or other mutations.
const sessions = new WeakMap();

export function loadSession(path, account, options = {}) {
  const signal = options instanceof AbortSignal ? options : options.signal;
  if (path !== "login" && path !== "profile") return Promise.reject(new Error("Invalid session path"));
  if (signal || options.dedup === false) return readSession(path, account, signal);
  if (!sessions.has(account)) sessions.set(account, new Map());
  const pending = sessions.get(account);
  if (!pending.has(path)) {
    pending.set(path, readSession(path, account).finally(() => pending.delete(path)));
  }
  return pending.get(path);
}

function pause(delay, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      clearTimeout(timer);
      reject(new axios.CanceledError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", cancel);
      resolve();
    }, delay);
    if (signal?.aborted) cancel();
    else signal?.addEventListener("abort", cancel, { once: true });
  });
}

async function readSession(path, account, signal) {
  const deadline = Date.now() + 90000;
  for (let attempt = 0; ; attempt++) {
    if (signal?.aborted) throw new axios.CanceledError();
    const token = await account.getIdToken();
    if (signal?.aborted) throw new axios.CanceledError();
    try {
      const res = await axios({
        signal,
        baseURL: server, url: "/auth/" + path,
        method: path === "login" ? "post" : "get",
        data: path === "login" ? {} : undefined,
        headers: { Authorization: "Bearer " + token },
        timeout: Math.max(1, Math.min(15000, deadline - Date.now())),
      });
      // A host can return an HTML startup screen with a successful status.
      if (res.data?.user?.uid !== account.uid) {
        throw Object.assign(new Error("Invalid profile"), {code:"INVALID_SESSION_RESPONSE"});
      }
      return res.data.user;
    } catch (err) {
      const delay = Math.min(1000 * 2 ** attempt, 8000);
      if (signal?.aborted || axios.isCancel(err) || !temporaryFailure(err) ||
          Date.now() + delay >= deadline || attempt >= 13) throw err;
      await pause(delay, signal);
    }
  }
}
