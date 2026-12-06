import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectToken, selectUser } from "../features/auth/authSlice";

import AdminSidebar from "../components/admin/Sidebar/AdminSidebar";
import AdminNavbar from "../components/admin/NavBar/AdminNavbar";
import BackLink from "../components/common/BackLink";

export default function AdminLayout() {
    const token = useSelector(selectToken);
    const user = useSelector(selectUser);
    const { pathname } = useLocation();

    // Every page but the dashboard gets a way back to it. Doctor and patient
    // detail pages have their own Back, to the list they came from.
    const path = pathname.replace(/\/+$/, "");
    const showBack =
        path !== "/admin" &&
        !/^\/admin\/(doctors|patients)\/[^/]+$/.test(path);

    if (!token || user?.role !== "admin") {
        return <Navigate to="/login" replace />;
    }

    return (

        <div className="h-screen flex overflow-hidden bg-slate-100">

            {/* Fixed Sidebar */}

            <AdminSidebar />

            {/* Right Side */}

            <div className="flex-1 flex flex-col overflow-hidden">

                {/* Fixed Navbar */}

                <AdminNavbar />

                {/* Scrollable Content */}

                <main className="flex-1 overflow-y-auto p-8">

                    {showBack && (
                        <div className="mb-5">
                            <BackLink to="/admin" label="Back to dashboard" className="text-[#264296]" />
                        </div>
                    )}

                    <Outlet />

                </main>

            </div>

        </div>

    );

}