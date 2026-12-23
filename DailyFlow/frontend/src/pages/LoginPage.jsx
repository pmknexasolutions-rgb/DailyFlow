import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { CheckSquare, Lock, Mail, Shield, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { FirebaseSetupBanner } from "../components/FirebaseSetupBanner";
import { isAdminRole } from "../components/ProtectedRoute";

export function LoginPage({ initialMode = "member" }) {
  const { user, login, logout, isConfigured } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setMode(initialMode);
    setError("");
  }, [initialMode]);

  useEffect(() => {
    if (!user) return;
    if (mode === "admin" && isAdminRole(user.role)) {
      navigate("/admin", { replace: true });
    } else if (mode === "member" && !isAdminRole(user.role)) {
      navigate("/member", { replace: true });
    } else if (mode === "member" && isAdminRole(user.role)) {
      navigate("/admin", { replace: true });
    }
  }, [user, mode, navigate]);

  const switchMode = (nextMode) => {
    setError("");
    setMode(nextMode);
    navigate(nextMode === "admin" ? "/admin/login" : "/login", { replace: true });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const signedInUser = await login(email.trim(), password);
      const userIsAdmin = isAdminRole(signedInUser.role);

      if (mode === "admin" && !userIsAdmin) {
        await logout();
        setError(
          `The account ${signedInUser.email} has the Member role. Please sign in with an Admin account or switch to Member Login.`
        );
        return;
      }

      const from = location.state?.from;
      const defaultTarget = userIsAdmin ? "/admin" : "/member";
      const safeTarget =
        from &&
        ((userIsAdmin && (from.startsWith("/admin") || from.startsWith("/manager"))) ||
          (!userIsAdmin && from.startsWith("/member")))
          ? from
          : defaultTarget;
      navigate(safeTarget, { replace: true });
    } catch (err) {
      const message =
        err?.response?.data?.error ||
        err?.message ||
        "Invalid email or password.";
      setError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const isAdminMode = mode === "admin";

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-md">
        <div className="text-center mb-8">
          <div
            className={`inline-flex items-center justify-center w-12 h-12 rounded-xl text-white mb-4 shadow-sm ${
              isAdminMode ? "bg-slate-900" : "bg-indigo-600"
            }`}
          >
            {isAdminMode ? <Shield className="w-6 h-6" /> : <CheckSquare className="w-6 h-6" />}
          </div>
          <h1 className="text-2xl font-bold text-slate-900">DailyFlow</h1>
          <p className="mt-1 text-sm text-slate-500">
            Task Assignment & Team Monitoring System
          </p>
        </div>

        {!isConfigured && <FirebaseSetupBanner />}

        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs">
          {/* Role Portal Switcher */}
          <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl mb-6">
            <button
              type="button"
              onClick={() => switchMode("member")}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                !isAdminMode
                  ? "bg-white text-indigo-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Users className="w-4 h-4" />
              Member Login
            </button>
            <button
              type="button"
              onClick={() => switchMode("admin")}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                isAdminMode
                  ? "bg-white text-indigo-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Shield className="w-4 h-4" />
              Admin Login
            </button>
          </div>

          <h2 className="text-lg font-semibold text-slate-900 mb-1">
            {isAdminMode ? "Administrator / Manager Sign In" : "Team Member Sign In"}
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            {isAdminMode
              ? "Sign in with an authorized Admin account to assign tasks, manage users, and view reports."
              : "Sign in with your team member email to view assigned tasks and submit daily updates."}
          </p>

          {user && isAdminMode && !isAdminRole(user.role) && (
            <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-800 flex items-center justify-between gap-2">
              <span>
                Currently signed in as member <strong>{user.email}</strong>.
              </span>
              <button
                type="button"
                onClick={logout}
                className="font-semibold text-amber-900 underline shrink-0"
              >
                Sign out
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                {isAdminMode ? "Admin Email Address" : "Email Address"}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  placeholder={isAdminMode ? "pmknexasolutions@gmail.com" : "member@gmrit.edu.in"}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !isConfigured}
              className={`w-full rounded-lg py-2.5 text-sm font-medium text-white disabled:opacity-60 transition-colors ${
                isAdminMode
                  ? "bg-slate-900 hover:bg-slate-800"
                  : "bg-indigo-600 hover:bg-indigo-700"
              }`}
            >
              {submitting
                ? "Signing in..."
                : isAdminMode
                ? "Sign In to Admin Dashboard"
                : "Sign In"}
            </button>
          </form>

          {!isAdminMode && (
            <p className="mt-6 text-center text-sm text-slate-600">
              New team member?{" "}
              <Link to="/register" className="font-medium text-indigo-600 hover:text-indigo-700">
                Create member account
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
