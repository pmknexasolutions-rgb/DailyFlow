import axios from "axios";

// Vercel proxies only the session endpoints. Local development uses Vite's
// existing /api proxy or the developer's configured backend.
const server = import.meta.env.PROD && window.location.hostname.endsWith(".vercel.app")
  ? "/api" : import.meta.env.VITE_API_BASE_URL || "/api";
let warmup;
export function wakeServer() {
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
export async function loadSession(path, account) {
  const deadline = Date.now() + 90000;
  for (let attempt = 0; ; attempt++) {
    const token = await account.getIdToken();
    try {
      const res = await axios({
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
      if (!temporaryFailure(err) || Date.now() + delay >= deadline || attempt >= 13) throw err;
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
}
