import {Business} from "./pages/Business";
import { ForgotPassword, ChangePassword } from "./pages/Passwords";
import { Company } from "./pages/Company";
import { Attendance } from "./pages/Attendance";
import { Teams } from "./pages/Teams";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { isAdminRole, ProtectedRoute } from "./components/ProtectedRoute";
import { LoginPage } from "./pages/LoginPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ManagerDashboard } from "./pages/ManagerDashboard";
import { ManagerTasksPage } from "./pages/ManagerTasksPage";
import { AdminReportsPage } from "./pages/AdminReportsPage";
import { MemberDashboard } from "./pages/MemberDashboard";
import { TaskDetailPage } from "./pages/TaskDetailPage";

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={isAdminRole(user.role) ? "/admin" : "/member"} replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {["payables", "receivables"].map(section => (
            <Route key={section} path={"/accounting/" + section}
              element={<ProtectedRoute><Business documentSection={section} /></ProtectedRoute>} />
          ))}
          {["accounting/:section","buying","selling","stock","manufacturing","quality","support","settings"].map(path=><Route key={path} path={"/"+path} element={<ProtectedRoute allowedRole={["settings","support"].includes(path)?undefined:"admin"}><Business/></ProtectedRoute>}/>)}
          {["requests","showcase","directory"].map(section => <Route key={section} path={"/"+section} element={<ProtectedRoute allowedRole={section==="directory" ? "admin" : undefined}><Company key={section} section={section}/></ProtectedRoute>} />)}
          <Route path="/attendance" element={<ProtectedRoute><Attendance /></ProtectedRoute>} />
          <Route path="/teams/:tid?/:pid?" element={<ProtectedRoute><Teams /></ProtectedRoute>} />
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<LoginPage initialMode="member" />} />
          <Route path="/admin/login" element={<LoginPage initialMode="admin" />} />
          <Route path="/manager/login" element={<LoginPage initialMode="admin" />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/admin/password" element={<ProtectedRoute allowedRole="admin"><ChangePassword /></ProtectedRoute>} />
          <Route path="/member/password" element={<ProtectedRoute allowedRole="member"><ChangePassword /></ProtectedRoute>} />

          {/* Admin Routes */}
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRole="admin">
                <ManagerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/tasks"
            element={
              <ProtectedRoute allowedRole="admin">
                <ManagerTasksPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/tasks/:taskId"
            element={
              <ProtectedRoute allowedRole="admin">
                <TaskDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/members"
            element={
              <ProtectedRoute allowedRole="admin">
                <Navigate to="/directory" replace />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin/reports"
            element={
              <ProtectedRoute allowedRole="admin">
                <AdminReportsPage />
              </ProtectedRoute>
            }
          />

          {/* Manager Route Aliases (backward-compatible) */}
          <Route
            path="/manager"
            element={
              <ProtectedRoute allowedRole="admin">
                <ManagerDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/manager/tasks"
            element={
              <ProtectedRoute allowedRole="admin">
                <ManagerTasksPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/manager/tasks/:taskId"
            element={
              <ProtectedRoute allowedRole="admin">
                <TaskDetailPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/manager/members"
            element={
              <ProtectedRoute allowedRole="admin">
                <Navigate to="/directory" replace />
              </ProtectedRoute>
            }
          />
          <Route
            path="/manager/reports"
            element={
              <ProtectedRoute allowedRole="admin">
                <AdminReportsPage />
              </ProtectedRoute>
            }
          />

          {/* Member Routes */}
          <Route
            path="/member"
            element={
              <ProtectedRoute allowedRole="member">
                <MemberDashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/member/tasks/:taskId"
            element={
              <ProtectedRoute allowedRole="member">
                <TaskDetailPage />
              </ProtectedRoute>
            }
          />

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
