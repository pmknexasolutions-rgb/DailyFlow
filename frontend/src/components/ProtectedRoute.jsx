import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ShieldAlert, LogOut, ArrowLeft } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { PageFallback } from "./Skeleton";

export function isAdminRole(role) {
  return role === "admin" || role === "manager";
}

export function ProtectedRoute({ allowedRole, children }) {
  const { user, loading, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) {
    return <PageFallback />;
  }

  if (!user) {
    const loginPath = allowedRole === "admin" ? "/admin/login" : "/login";
    return (
      <Navigate
        to={loginPath}
        state={{ from: location.pathname + location.search }}
        replace
      />
    );
  }

  const userIsAdmin = isAdminRole(user.role);
  if (allowedRole === "admin" && !userIsAdmin) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f4f7fc] px-4">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-lg text-center">
          <div className="inline-flex items-center justify-center w-12 h-12 rounded-xl bg-amber-50 text-amber-600 mb-4 ring-1 ring-amber-200/70">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-semibold text-[#0b264a]">Admin Access Required</h2>
          <p className="mt-2 text-sm text-slate-600">
            You are currently signed in as <strong>{user.email}</strong> (Member role).
            Admin routes require an Administrator account.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
            <button
              type="button"
              onClick={() => navigate("/member", { replace: true })}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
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
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0755ae] px-4 py-2 text-sm font-medium text-white hover:bg-[#05448d]"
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
