import { createBrowserRouter, Navigate } from "react-router-dom";
import DashboardLayout from "../layouts/DashboardLayout";
import AdminLayout from "../layouts/AdminLayout";
import Login from "../pages/auth/Login";

// Each page is downloaded the first time it's opened (React Router `lazy`), so
// the first visit only loads the router, the two layouts and the sign-in page —
// not every screen in the portal. While a page downloads, the current screen
// stays visible; on a cold start the small loader below shows instead.
const page = (load) => async () => ({ Component: (await load()).default });

function PageLoading() {
    return (
        <div className="min-h-screen flex items-center justify-center" role="status" aria-label="Loading">
            <div className="h-8 w-8 rounded-full border-4 border-slate-200 border-t-blue-600 animate-spin" />
        </div>
    );
}
const loading = <PageLoading />;

const router = createBrowserRouter([
    // Public landing page — the product's front door
    { path: "/welcome", lazy: page(() => import("../pages/Landing")), hydrateFallbackElement: loading },

    // Authentication routes (no sidebar / navbar)
    { path: "/login", element: <Login /> },
    // Legacy login paths — redirect to unified /login
    { path: "/admin/login", element: <Navigate to="/login" replace /> },
    { path: "/doctor/login", element: <Navigate to="/login" replace /> },
    { path: "/admin/forgot-password", lazy: page(() => import("../pages/adminAuth/AdminForgotPassword")), hydrateFallbackElement: loading },
    { path: "/doctor/signup", lazy: page(() => import("../pages/auth/DoctorSignup")), hydrateFallbackElement: loading },
    { path: "/doctor/verify-email", lazy: page(() => import("../pages/auth/DoctorVerifyEmail")), hydrateFallbackElement: loading },
    { path: "/doctor/forgot-password", lazy: page(() => import("../pages/auth/ForgotPassword")), hydrateFallbackElement: loading },

    // Doctor portal
    {
        path: "/",
        element: <DashboardLayout />,
        hydrateFallbackElement: loading,
        children: [
            { index: true, lazy: page(() => import("../pages/Dashboard")) },
            { path: "notifications", lazy: page(() => import("../pages/Notifications")) },
            { path: "patients", lazy: page(() => import("../pages/Patients")) },
            { path: "profile", lazy: page(() => import("../pages/Profile")) },
            { path: "cases/:appointmentId", lazy: page(() => import("../pages/CaseDiagnosis")) },
            { path: "availability", lazy: page(() => import("../pages/Availability")) },
        ],
    },

    // Admin portal
    {
        path: "/admin",
        element: <AdminLayout />,
        hydrateFallbackElement: loading,
        children: [
            { index: true, lazy: page(() => import("../pages/admin/AdminDashboard")) },
            { path: "doctors", lazy: page(() => import("../pages/admin/ManageDoctors")) },
            { path: "doctors/:id", lazy: page(() => import("../pages/admin/DoctorDetails")) },
            { path: "patients", lazy: page(() => import("../pages/admin/ManagePatients")) },
            { path: "patients/:id", lazy: page(() => import("../pages/admin/PatientDetail")) },
            { path: "reports", lazy: page(() => import("../pages/admin/Reports")) },
            { path: "settings", lazy: page(() => import("../pages/admin/Settings")) },
            { path: "profile", lazy: page(() => import("../pages/admin/AdminProfile")) },
            { path: "appointments", lazy: page(() => import("../pages/admin/AppointmentReview")) },
            { path: "admins", lazy: page(() => import("../pages/admin/ManageAdmins")) },
        ],
    },
]);

export default router;
