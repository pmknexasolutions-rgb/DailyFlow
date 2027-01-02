import { wakeServer, temporaryFailure } from "../services/session";
import { AccessLayout } from "../components/Brand";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Eye, EyeOff, Lock, Mail, Shield, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { FirebaseSetupBanner } from "../components/FirebaseSetupBanner";
import { isAdminRole } from "../components/ProtectedRoute";

export function LoginPage({ initialMode = "member" }) {
  const { user, login, logout, isConfigured } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const requestTarget = /^\/requests(\?request=[a-f0-9]{32})?$/.test(location.state?.from) ? location.state.from : null;

  const [mode, setMode] = useState(initialMode);
  const [email, setEmail] = useState("");
  const [visible, setVisible] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => { if (!user) wakeServer(); }, [user]);
  useEffect(() => {
    if (!submitting) return;
    const timer = setTimeout(() => setWaiting(true), 3500);
    return () => clearTimeout(timer);
  }, [submitting]);

  useEffect(() => {
    setMode(initialMode);
    setError("");
  }, [initialMode]);

  useEffect(() => {
    if (!user || submitting) return;
    if (requestTarget) { navigate(requestTarget, {replace:true}); return; }
    if (mode === "admin" && isAdminRole(user.role)) {
      navigate("/admin", { replace: true });
    } else if (mode === "member" && !isAdminRole(user.role)) {
      navigate("/member", { replace: true });
    } else if (mode === "member" && isAdminRole(user.role)) {
      navigate("/admin", { replace: true });
    }
  }, [user, mode, navigate, requestTarget, submitting]);

  const switchMode = (nextMode) => {
    if (submitting) return;
    setError("");
    setVisible(false);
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
          `The account ${signedInUser.email} has the Member role. Please sign in with an Admin account or switch to Member.`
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
      navigate(requestTarget || safeTarget, { replace: true });
    } catch (err) {
      const message = temporaryFailure(err) || err.code === "auth/network-request-failed"
        ? "We couldn’t reach the sign-in service. Check your connection and try again in a minute."
        : ["auth/invalid-credential","auth/wrong-password","auth/user-not-found"].includes(err.code)
          ? "Please check your email and password."
          : err?.response?.data?.error || err?.message || "Unable to sign in.";
      setError(message);
    } finally {
      setWaiting(false);
      setSubmitting(false);
    }
  };

  const isAdminMode = mode === "admin";

  return (
    <AccessLayout title="Welcome back" subtitle={isAdminMode ? "Sign in to manage your team and projects." : "Sign in to your DailyFlow workspace."}>
        {!isConfigured && <FirebaseSetupBanner />}

        <div className="access-form">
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
              Member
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
              Admin
            </button>
          </div>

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

          {waiting && submitting && (
            <p role="status" className="mb-4 rounded-xl bg-blue-50 p-3 text-sm text-blue-900">
              Connecting to DailyFlow. The server may take about a minute to start. You can stay on this page.
            </p>
          )}
          {error && (
            <div className="mb-4 rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-1">
                {isAdminMode ? "Admin Email Address" : "Email Address"}
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email" autoComplete="email" id="email"
                  required
                  placeholder="you@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-700 mb-1">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={visible ? "text" : "password"} autoComplete="current-password" id="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
                <button type="button" aria-label={visible?"Hide password":"Show password"}
                  className="absolute inset-y-0 right-0 px-4 text-slate-500" onClick={()=>setVisible(!visible)}>
                  {visible?<EyeOff size={18}/>:<Eye size={18}/>}
                </button>
              </div>
            </div>

            {!isAdminMode && (
              <div className="text-right">
                <Link to="/forgot-password" state={{email}} className="text-sm font-semibold text-blue-800 hover:underline">
                  Forgot password?
                </Link>
              </div>
            )}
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
                ? "Sign in as admin"
                : "Sign in"}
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
    </AccessLayout>
  );
}
