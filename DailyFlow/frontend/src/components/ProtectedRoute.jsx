import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ShieldAlert, LogOut, ArrowLeft } from "lucide-react";
import { useAuth } from "../context/AuthContext";

export function isAdminRole(role) {
  return role === "admin" || role === "manager";
}

export function ProtectedRoute({ allowedRole, children }) {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-slate-500">Loading workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    const loginPath = allowedRole === "admin" ? "/admin/login" : "/login";
    return <Navigate to={loginPath} state={{ from: location.pathname + location.search }} replace />;
  }

  const userIsAdmin = isAdminRole(user.role);
  if (allowedRole === "admin" && !userIsAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-amber-50 text-amber-600 mb-4">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-slate-900">Admin Access Required</h2>
          <p className="mt-2 text-sm text-slate-600">
            You are currently signed in as <strong>{user.email}</strong> (Member role).
            Admin routes require an Administrator account.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
            <button
              type="button"
              onClick={() => navigate("/member", { replace: true })}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="w-4 h-4" />
              My Member Dashboard
            </button>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate("/admin/login", { replace: true });
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
            >
              <LogOut className="w-4 h-4" />
              Switch to Admin Login
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (allowedRole === "member" && userIsAdmin) {
    return <Navigate to="/admin" replace />;
  }

  return children;
}
