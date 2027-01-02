import axios from "axios";
import { auth } from "./firebase";

const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || "/api";

const api = axios.create({
  timeout: 20000,
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

const pending = new Map();
const identities = new WeakMap();
let sequence = 0;
function identity(account) {
  if (!account) return 0;
  if (!identities.has(account)) identities.set(account, ++sequence);
  return identities.get(account);
}
const get = api.get.bind(api);
const readConfig = config => config instanceof AbortSignal ? { signal: config } : config;

// Only share identical ordinary reads. Custom headers, cancellation and
// transforms belong to their individual callers.
api.get = (url, config = {}) => {
  const account = auth?.currentUser;
  config = { ...readConfig(config), _account: identity(account) };
  const shareable = Object.keys(config).every(k => ["params", "timeout", "_account", "dedup"].includes(k));
  if (!shareable || config.dedup === false) {
    return get(url, config);
  }
  const key = JSON.stringify([api.getUri({ url, params: config.params }), config.timeout]);
  const existing = pending.get(key);
  if (existing && existing.account === account) return existing.promise;

  const promise = get(url, config).finally(() => {
    if (pending.get(key)?.promise === promise) pending.delete(key);
  });
  pending.set(key, { account, promise });
  return promise;
};

const readOnly = config => ["get", "head"].includes(config?.method);

api.interceptors.request.use(async config => {
  if (!readOnly(config)) pending.clear();
  const account = auth?.currentUser;
  if (config.signal?.aborted || (config._account !== undefined && config._account !== identity(account))) {
    throw new axios.CanceledError();
  }
  config._account = identity(account);
  if (account && !config.headers.Authorization) {
    const token = await account.getIdToken();
    if (config.signal?.aborted || account !== auth.currentUser) throw new axios.CanceledError();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(response => {
  if (!readOnly(response.config)) pending.clear();
  if (response.config._account !== identity(auth?.currentUser)) throw new axios.CanceledError();
  return response;
}, async error => {
  const config = error.config;
  if (!readOnly(config)) pending.clear();
  const transient = [502, 503, 504].includes(error.response?.status) ||
    (!error.response && ["ERR_NETWORK", "ECONNRESET", "ETIMEDOUT", "ECONNABORTED"].includes(error.code));
  if (!readOnly(config) || config._retried || config.signal?.aborted ||
      axios.isCancel(error) || !transient || config._account !== identity(auth?.currentUser)) {
    throw error;
  }
  config._retried = true;
  return api.request(config);
});

export const authApi = {
  register: (name, token) =>
    api.post(
      "/auth/register",
      { name },
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
    ),
  profile: config => api.get("/auth/profile", config),
};

export const tasksApi = {
  list: (params = {}, config) => api.get("/tasks", { ...readConfig(config), params }),
  get: (taskId, config) => api.get(`/tasks/${taskId}`, config),
  create: (payload) => api.post("/tasks", payload),
  update: (taskId, payload) => api.put(`/tasks/${taskId}`, payload),
  remove: (taskId) => api.delete(`/tasks/${taskId}`),
  addUpdate: (taskId, payload) => api.post(`/tasks/${taskId}/updates`, payload),
  listUpdates: (taskId, config) => api.get(`/tasks/${taskId}/updates`, config),
  addFeedback: (taskId, comment) => api.post(`/tasks/${taskId}/feedback`, { comment }),
  listFeedback: (taskId, config) => api.get(`/tasks/${taskId}/feedback`, config),
};

export const membersApi = {
  list: (params = {}, config) => api.get("/members", { ...readConfig(config), params }),
  get: (memberId, config) => api.get(`/members/${memberId}`, config),
  create: (payload) => api.post("/members", payload),
  update: (memberId, payload) => api.put(`/members/${memberId}`, payload),
};

export const dashboardApi = {
  manager: config => api.get("/dashboard/manager", config),
  reports: (params = {}, config) => api.get("/dashboard/reports", { ...readConfig(config), params }),
  member: config => api.get("/dashboard/member", config),
};

export default api;
