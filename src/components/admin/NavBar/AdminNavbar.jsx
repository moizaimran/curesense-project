import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { LogOut } from "lucide-react";
import { useSignOut } from "../../../features/auth/useSignOut";
import { selectUser } from "../../../features/auth/authSlice";
import Avatar from "../../common/Avatar";
import NavGreeting from "../../common/NavGreeting";

export default function AdminNavbar() {
    const navigate = useNavigate();
    const signOut = useSignOut("/login");
    const user = useSelector(selectUser);
    const name = user?.name?.trim() || "Admin";

    return (
        <nav className="bg-white border-b border-slate-200 px-8 py-4 shadow-sm flex justify-between items-center gap-6">
            <NavGreeting name={name} />

            <div className="flex items-center gap-3">
                <button
                    type="button"
                    onClick={() => navigate("/admin/profile")}
                    className="flex items-center gap-3 text-left hover:bg-slate-50 rounded-xl px-2 py-1.5 transition"
                >
                    <Avatar url={user?.photo_url} name={name} size="md" className="ring-2 ring-blue-100" />
                    <span className="hidden md:block">
                        <span className="block font-semibold text-slate-800 leading-tight">{name}</span>
                        <span className="block text-sm text-slate-500">Administrator</span>
                    </span>
                </button>

                <span className="hidden sm:block h-8 w-px bg-slate-200" aria-hidden="true" />

                <button
                    type="button"
                    onClick={signOut}
                    aria-label="Sign out"
                    className="flex items-center gap-2 px-3 py-2 rounded-xl text-sm text-red-600 font-medium hover:bg-red-50 transition"
                >
                    <LogOut size={17} />
                    <span className="hidden sm:inline">Sign out</span>
                </button>
            </div>
        </nav>
    );
}
