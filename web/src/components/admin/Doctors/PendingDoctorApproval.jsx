import { useEffect, useState } from "react";
import { UserCircle, Eye, ShieldCheck, ShieldAlert, ShieldX, ShieldOff } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { selectToken } from "../../../features/auth/authSlice";
import { api } from "../../../utils/api";

const PMDC_BADGE = {
    auto_approved: { label: "PMDC: Auto Approved", cls: "bg-green-100 text-green-700",  Icon: ShieldCheck },
    flagged:       { label: "PMDC: Needs Review",  cls: "bg-yellow-100 text-yellow-700", Icon: ShieldAlert },
    rejected:      { label: "PMDC: Mismatch",      cls: "bg-red-100 text-red-700",       Icon: ShieldX     },
    pending:       { label: "PMDC: Checking…",     cls: "bg-gray-100 text-gray-500",     Icon: ShieldOff   },
};

function PmdcBadge({ verification }) {
    const decision = verification?.decision || "pending";
    const { label, cls, Icon } = PMDC_BADGE[decision] || PMDC_BADGE.pending;
    const pct = verification?.confidence != null
        ? ` (${Math.round(verification.confidence * 100)}%)`
        : "";
    return (
        <span className={`flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold ${cls}`}>
            <Icon size={13} />{label}{pct}
        </span>
    );
}

export default function PendingDoctorApprovals() {
    const navigate = useNavigate();
    const token    = useSelector(selectToken);

    const [doctors,  setDoctors]  = useState([]);
    const [loading,  setLoading]  = useState(true);

    useEffect(() => {
        if (!token) return;
        api.get("/api/doctors/admin/all?status=pending&limit=5", token)
            .then(data => setDoctors(data.results || []))
            .catch(() => setDoctors([]))
            .finally(() => setLoading(false));
    }, [token]);

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <div className="flex flex-wrap justify-between items-start gap-3 mb-5">
                <div>
                    <h2 className="text-xl font-bold text-slate-800">
                        Doctors waiting for approval
                    </h2>
                    <p className="text-gray-500 mt-1">
                        Review newly registered doctors before granting access.
                    </p>
                </div>
                <button
                    onClick={() => navigate("/admin/doctors")}
                    className="text-[#264296] text-sm font-semibold hover:underline"
                >
                    View all doctors
                </button>
            </div>

            <div className="space-y-3">
                {loading ? (
                    <p className="text-center text-gray-400 py-8">Loading…</p>
                ) : doctors.length === 0 ? (
                    <p className="text-sm text-slate-500 bg-slate-50 rounded-xl px-4 py-3">
                        No doctors are waiting. Everyone who registered has been reviewed.
                    </p>
                ) : (
                    doctors.map((doctor) => (
                        <div
                            key={doctor._id}
                            className="border border-gray-200 rounded-xl p-4 flex flex-wrap justify-between items-center gap-4 hover:border-blue-300 transition"
                        >
                            <div className="flex items-center gap-4 min-w-0">
                                <UserCircle size={44} className="text-[#264296]" />
                                <div>
                                    <h3 className="text-base font-semibold text-slate-800">
                                        {doctor.user_id?.name || "—"}
                                    </h3>
                                    <p className="text-sm text-gray-500">{doctor.specialty}{doctor.hospital_clinic ? `, ${doctor.hospital_clinic}` : ""}</p>
                                    <p className="text-sm text-blue-700 mt-1">
                                        PMDC: {doctor.pmdc_number}
                                    </p>
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="px-3 py-1 rounded-full text-sm font-semibold bg-yellow-100 text-yellow-700">
                                    Pending
                                </span>
                                <PmdcBadge verification={doctor.pmdc_verification} />
                                <button
                                    onClick={() => navigate(`/admin/doctors/${doctor._id}`)}
                                    className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-xl text-sm"
                                >
                                    <Eye size={16} />
                                    Review
                                </button>
                            </div>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
