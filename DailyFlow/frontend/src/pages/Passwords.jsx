import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from "firebase/auth";
import { Mail } from "lucide-react";
import { AccessLayout } from "../components/Brand";
import { isAdminRole } from "../components/ProtectedRoute";
import { DashboardLayout } from "../layouts/DashboardLayout";
import { useAuth } from "../context/AuthContext";
import { auth } from "../services/firebase";
import api, { authApi } from "../services/api";

const button = "w-full rounded-xl bg-blue-800 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60";
const input = "mt-1 block w-full rounded-xl border border-slate-300 px-3 py-3 text-sm";
const link = "text-sm font-semibold text-blue-800 hover:underline";

export function ForgotPassword() {
  const {state} = useLocation();
  const [email, setEmail] = useState(state?.email || "");
  const [busy, wait] = useState(false);
  const [notice, tell] = useState("");
  const [error, fail] = useState("");
  async function send(e) {
    e.preventDefault();
    if (busy) return;
    wait(true);
    fail("");
    try {
      const res = await api.post("/auth/forgot-password", {email:email.trim(), webKey:auth?.app.options.apiKey});
      tell(res.data.message);
    } catch (err) {
      fail(err.response?.data?.error || "Could not reach DailyFlow. Wait a minute and try again.");
    } finally {wait(false);}
  }
  return <AccessLayout title={notice?"Check your email":"Forgot password?"}
    subtitle="Members and team leads can choose a new password using their registered email.">
    <div className="access-form space-y-5">
      {notice ? <>
        <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-900">{notice}</p>
        <p className="text-sm text-slate-600">Open the Firebase email and follow the link. Your current password works until you save a new one.</p>
        <button className={link} onClick={()=>tell("")}>Use another email</button>
      </> : <form onSubmit={send} className="space-y-4">
        <label className="block text-sm font-medium">Member email address
          <span className="relative block">
            <Mail size={17} className="absolute left-3 top-4 text-slate-400"/>
            <input autoComplete="email" className={input} type="email" required value={email}
              maxLength={254} disabled={busy} onChange={e=>setEmail(e.target.value)}/>
          </span>
        </label>
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        <button className={button} disabled={busy} type="submit">{busy?"Requesting link…":"Send reset link"}</button>
      </form>}
      <div><Link className={link} to="/login">Back to sign in</Link></div>
    </div>
  </AccessLayout>;
}

export function ChangePassword() {
  const {user} = useAuth();
  const admin = isAdminRole(user.role);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [done, finish] = useState(false);
  async function change(e) {
    e.preventDefault();
    if (busy) return;
    const form = e.currentTarget;
    const values = new FormData(form);
    const current = values.get("current"), next = values.get("next");
    if (next !== values.get("confirm")) return fail("New passwords do not match.");
    if (next === current) return fail("Choose a different password.");
    wait(true);
    fail("");
    try {
      const account = auth?.currentUser;
      if (!account || account.uid !== user.uid || (!admin && user.role !== "member")) throw Error();
      await reauthenticateWithCredential(account,EmailAuthProvider.credential(account.email,current));
      const profile = (await authApi.profile()).data.user;
      if (profile.role !== user.role || profile.uid !== account.uid || auth.currentUser !== account) throw Error();
      await updatePassword(account,next);
      form.reset();
      finish(true);
    } catch (err) {
      fail({
        "auth/wrong-password":"Check your current password.",
        "auth/invalid-credential":"Check your current password.",
        "auth/weak-password":"Choose a stronger password.",
        "auth/password-does-not-meet-requirements":"Choose a stronger password with letters, numbers and symbols.",
        "auth/too-many-requests":"Please wait a few minutes before trying again.",
      }[err.code] || "Could not confirm the change. Sign in again and check your account.");
    } finally {wait(false);}
  }
  return <DashboardLayout title="Change password" subtitle={admin ? "Admin account security" : "Member account security"}>
    <section className="mx-auto max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="break-words font-semibold">{user.email}</h2>
      {done ? <p role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-900">Password changed. Use your new password next time you sign in.</p> :
        <form className="space-y-4" onSubmit={change}>
          {[["current","Current password"],["next","New password"],["confirm","Confirm new password"]].map(([name,label])=>
            <label className="block text-sm font-medium" key={name}>{label}
              <input type="password" name={name} className={input} required readOnly={busy}
                autoComplete={name==="current"?"current-password":"new-password"} minLength={name==="current"?1:8}/>
            </label>)}
          <p className="text-sm text-slate-600">Use at least 8 characters for your new password.</p>
          {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
          <button type="submit" disabled={busy} className={button}>{busy?"Updating…":"Save new password"}</button>
        </form>}
      <Link to={admin ? "/admin" : "/member"} className={link}>{done?"Back to dashboard":"Cancel"}</Link>
    </section>
  </DashboardLayout>;
}
