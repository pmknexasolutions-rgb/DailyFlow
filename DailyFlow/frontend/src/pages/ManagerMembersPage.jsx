import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Pencil,
  Plus,
  Shield,
  UserCheck,
  UserPlus,
  UserX,
} from "lucide-react";
import { ProgressBar } from "../components/ProgressBar";
import { AssignTaskModal } from "../components/AssignTaskModal";
import { UserModal } from "../components/UserModal";
import { isAdminRole } from "../components/ProtectedRoute";
import { useAuth } from "../context/AuthContext";
import api from "../services/api";

export function InternAccounts({ users, matches, refresh, editContact }) {
  const {user} = useAuth();
  const navigate = useNavigate();
  const adminBase = user.role === "manager" ? "/manager" : "/admin";
  const [roleFilter, setRoleFilter] = useState("all");
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState(null);

  async function remove(member, permanent) {
    if (!confirm(permanent ? "Permanently delete " + member.email + " from Firebase? This cannot be undone." : "Archive " + member.email + "? Access will be disabled and work history preserved.")) return;
    try {
      await api.delete("/members/" + member.uid, permanent ? {params:{permanent:true},headers:{"X-Confirm-Delete":member.uid}} : {});
      await refresh();
    } catch(e) { alert(e.response?.data?.error || "Could not remove account."); }
  }
  const filtered = matches.filter(u => roleFilter === "all" ||
    isAdminRole(u.role) === (roleFilter === "admins"));
  const adminCount = matches.filter(u => isAdminRole(u.role)).length;
  const memberCount = matches.length - adminCount;

  return (
    <>
      <div className="flex flex-wrap gap-3 items-center justify-between">
        <div className="inline-flex flex-wrap gap-1 bg-white border border-slate-200 p-1 rounded-lg">
          {[
            { id: "all", label: `Accounts (${matches.length})` },
            { id: "members", label: `Members (${memberCount})` },
            { id: "admins", label: `Admins (${adminCount})` },
          ].map(tab => (
            <button key={tab.id} type="button" aria-pressed={roleFilter===tab.id}
              onClick={()=>setRoleFilter(tab.id)}
              className="rounded-md px-2 py-1.5 text-xs font-medium text-slate-600 aria-[pressed=true]:bg-blue-50 aria-[pressed=true]:text-blue-800">
              {tab.label}
            </button>
          ))}
        </div>
        <button className="inline-flex items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-sm font-semibold text-blue-800"
          onClick={()=>{setEditingUser(null);setUserModalOpen(true);}}>
          <UserPlus size={16}/> Add User
        </button>
      </div>
      {matches.length > 0 && !filtered.length && <p>No accounts match this filter.</p>}
      {filtered.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((m) => {
            const isAdmin = isAdminRole(m.role);
            const isActive = m.isActive !== false;
            return (
              <div
                key={m.uid}
                className="min-w-0 bg-white rounded-xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-full flex items-center justify-center font-semibold text-sm shrink-0 ${
                          isAdmin
                            ? "bg-indigo-600 text-white"
                            : "bg-indigo-50 text-indigo-700"
                        }`}
                      >
                        {(m.name || "U").slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 truncate">
                          {m.name}
                        </h3>
                        <p className="text-xs text-slate-500 truncate">{m.email}</p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium ${
                          isAdmin
                            ? "bg-indigo-50 text-indigo-700 border border-indigo-200"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {isAdmin && <Shield className="w-3 h-3" />}
                        {isAdmin ? "Admin" : "Member"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium ${
                          isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-rose-50 text-rose-700"
                        }`}
                      >
                        {isActive ? (
                          <UserCheck className="w-3 h-3" />
                        ) : (
                          <UserX className="w-3 h-3" />
                        )}
                        {isActive ? "Active" : "Inactive"}
                      </span>
                    </div>
                  </div>

                  {m.contacts.map(contact => (
                    <div key={contact.id} className="mt-3 flex items-center justify-between gap-2 text-xs text-slate-600">
                      <span>{[contact.name!==m.name && contact.name, contact.detail, contact.phone].filter(Boolean).join(" · ") || "Intern contact"}</span>
                      <button className="shrink-0 font-semibold text-blue-800" onClick={()=>editContact(contact)}>Edit contact</button>
                    </div>
                  ))}
                  <div className="mt-4 grid grid-cols-4 gap-2 text-center bg-slate-50 rounded-lg p-2.5">
                    <div>
                      <p className="text-[11px] text-slate-500">Total</p>
                      <p className="text-sm font-bold text-slate-900">{m.stats.assignedTasks}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-amber-600">Pending</p>
                      <p className="text-sm font-bold text-amber-700">{m.stats.pending}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-blue-600">Active</p>
                      <p className="text-sm font-bold text-blue-700">{m.stats.processing}</p>
                    </div>
                    <div>
                      <p className="text-[11px] text-emerald-600">Done</p>
                      <p className="text-sm font-bold text-emerald-700">{m.stats.completed}</p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                      <span>Overall Progress</span>
                      {m.stats.overdue > 0 && (
                        <span className="text-rose-600 font-medium">
                          {m.stats.overdue} overdue
                        </span>
                      )}
                    </div>
                    <ProgressBar value={m.stats.overallProgress} size="sm" />
                  </div>
                </div>

                {m.uid !== user.uid && <div className="flex gap-4 text-xs mt-4">
                  <button onClick={()=>remove(m,false)}>Archive</button>
                  <button className="text-rose-700" onClick={()=>remove(m,true)}>Delete permanently</button>
                </div>}
                <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => navigate(`${adminBase}/tasks?memberId=${m.uid}`)}
                      className="text-xs font-medium text-indigo-600 hover:text-indigo-800"
                    >
                      Tasks
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingUser(m);
                        setUserModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      <Pencil className="w-3 h-3" />
                      Manage
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={!isActive}
                    onClick={() => {
                      setSelectedMemberId(m.uid);
                      setTaskModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Assign Task
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <AssignTaskModal
        isOpen={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        members={(users || []).filter((u) => u.isActive !== false)}
        defaultMemberId={selectedMemberId}
        onSaved={refresh}
      />

      <UserModal
        isOpen={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        initialUser={editingUser}
        onSaved={refresh}
      />
    </>
  );
}
