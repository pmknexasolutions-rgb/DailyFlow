import { lazy, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { domAnimation, LazyMotion, MotionConfig } from "framer-motion";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { isAdminRole, ProtectedRoute } from "./components/ProtectedRoute";
import { PageFallback } from "./components/Skeleton";
import { ToastProvider } from "./components/Toast";

// Route-based code splitting for fast initial LCP & minimal bundle size
const Business = lazy(() =>
  import("./pages/Business").then((mod) => ({ default: mod.Business }))
);
const ForgotPassword = lazy(() =>
  import("./pages/Passwords").then((mod) => ({ default: mod.ForgotPassword }))
);
const ChangePassword = lazy(() =>
  import("./pages/Passwords").then((mod) => ({ default: mod.ChangePassword }))
);
const Company = lazy(() =>
  import("./pages/Company").then((mod) => ({ default: mod.Company }))
);
const Attendance = lazy(() =>
  import("./pages/Attendance").then((mod) => ({ default: mod.Attendance }))
);
const Teams = lazy(() =>
  import("./pages/Teams").then((mod) => ({ default: mod.Teams }))
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((mod) => ({ default: mod.LoginPage }))
);
const RegisterPage = lazy(() =>
  import("./pages/RegisterPage").then((mod) => ({ default: mod.RegisterPage }))
);
const ManagerDashboard = lazy(() =>
  import("./pages/ManagerDashboard").then((mod) => ({ default: mod.ManagerDashboard }))
);
const ManagerTasksPage = lazy(() =>
  import("./pages/ManagerTasksPage").then((mod) => ({ default: mod.ManagerTasksPage }))
);
const AdminReportsPage = lazy(() =>
  import("./pages/AdminReportsPage").then((mod) => ({ default: mod.AdminReportsPage }))
);
const MemberDashboard = lazy(() =>
  import("./pages/MemberDashboard").then((mod) => ({ default: mod.MemberDashboard }))
);
const TaskDetailPage = lazy(() =>
  import("./pages/TaskDetailPage").then((mod) => ({ default: mod.TaskDetailPage }))
);

function HomeRedirect() {
  const { user, loading } = useAuth();
  if (loading) return <PageFallback />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={isAdminRole(user.role) ? "/admin" : "/member"} replace />;
}

export default function App() {
  return (
    <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <Suspense fallback={<PageFallback />}>
                <Routes>
                  {["payables", "receivables"].map((section) => (
                    <Route
                      key={section}
                      path={"/accounting/" + section}
                      element={
                        <ProtectedRoute>
                          <Business documentSection={section} />
                        </ProtectedRoute>
                      }
                    />
                  ))}
                  {[
                    "accounting/:section",
                    "buying",
                    "selling",
                    "stock",
                    "manufacturing",
                    "quality",
                    "support",
                    "settings",
                  ].map((path) => (
                    <Route
                      key={path}
                      path={"/" + path}
                      element={
                        <ProtectedRoute
                          allowedRole={["settings", "support"].includes(path) ? undefined : "admin"}
                        >
                          <Business />
                        </ProtectedRoute>
                      }
                    />
                  ))}
                  {["requests", "showcase", "directory"].map((section) => (
                    <Route
                      key={section}
                      path={"/" + section}
                      element={
                        <ProtectedRoute allowedRole={section === "directory" ? "admin" : undefined}>
                          <Company key={section} section={section} />
                        </ProtectedRoute>
                      }
                    />
                  ))}
                  <Route
                    path="/attendance"
                    element={
                      <ProtectedRoute>
                        <Attendance />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/teams/:tid?/:pid?"
                    element={
                      <ProtectedRoute>
                        <Teams />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="/" element={<HomeRedirect />} />
                  <Route path="/login" element={<LoginPage initialMode="member" />} />
                  <Route path="/admin/login" element={<LoginPage initialMode="admin" />} />
                  <Route path="/manager/login" element={<LoginPage initialMode="admin" />} />
                  <Route path="/register" element={<RegisterPage />} />
                  <Route path="/forgot-password" element={<ForgotPassword />} />
                  <Route
                    path="/admin/password"
                    element={
                      <ProtectedRoute allowedRole="admin">
                        <ChangePassword />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/member/password"
                    element={
                      <ProtectedRoute allowedRole="member">
                        <ChangePassword />
                      </ProtectedRoute>
                    }
                  />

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
              </Suspense>
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </MotionConfig>
    </LazyMotion>
  );
}
