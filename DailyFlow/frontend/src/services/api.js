import axios from "axios";
import { auth } from "./firebase";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || "/api";

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.request.use(async (config) => {
  const currentUser = auth?.currentUser;
  if (currentUser) {
    const token = await currentUser.getIdToken();
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

export const authApi = {
  register: (name, token) =>
    api.post(
      "/auth/register",
      { name },
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
    ),
  login: (token) =>
    api.post(
      "/auth/login",
      {},
      token ? { headers: { Authorization: `Bearer ${token}` } } : undefined
    ),
  profile: () => api.get("/auth/profile"),
};

export const tasksApi = {
  list: (params = {}) => api.get("/tasks", { params }),
  get: (taskId) => api.get(`/tasks/${taskId}`),
  create: (payload) => api.post("/tasks", payload),
  update: (taskId, payload) => api.put(`/tasks/${taskId}`, payload),
  remove: (taskId) => api.delete(`/tasks/${taskId}`),
  addUpdate: (taskId, payload) => api.post(`/tasks/${taskId}/updates`, payload),
  listUpdates: (taskId) => api.get(`/tasks/${taskId}/updates`),
  addFeedback: (taskId, comment) => api.post(`/tasks/${taskId}/feedback`, { comment }),
  listFeedback: (taskId) => api.get(`/tasks/${taskId}/feedback`),
};

export const membersApi = {
  list: (params = {}) => api.get("/members", { params }),
  get: (memberId) => api.get(`/members/${memberId}`),
  create: (payload) => api.post("/members", payload),
  update: (memberId, payload) => api.put(`/members/${memberId}`, payload),
};

export const dashboardApi = {
  manager: () => api.get("/dashboard/manager"),
  reports: (params = {}) => api.get("/dashboard/reports", { params }),
  member: () => api.get("/dashboard/member"),
};

export default api;
