import { useEffect, useState } from "react";
import { X, History, BookOpen } from "lucide-react";
import { api } from "../../utils/api";

const STATUS_META = {
    pending_admin_review: { label: "Pending",   cls: "bg-yellow-100 text-yellow-700" },
    confirmed:            { label: "Ongoing",   cls: "bg-blue-100 text-blue-700"   },
    completed:            { label: "Completed", cls: "bg-green-100 text-green-700" },
    cancelled:            { label: "Cancelled", cls: "bg-red-100 text-red-700"     },
    rejected:             { label: "Rejected",  cls: "bg-red-100 text-red-700"     },
    no_show:              { label: "No Show",   cls: "bg-gray-100 text-gray-700"   },
};

export default function HistoryModal({ patientId, patientName, doctorProfileId, patientHistorySummary, token, onClose }) {
    const [history,    setHistory]    = useState([]);
    const [loading,    setLoading]    = useState(true);
    const [error,      setError]      = useState(null);
    // keyed by appointment _id → full discharge_summary object
    const [discharges, setDischarges] = useState({});

    useEffect(() => {
        if (!patientId || !token) return;
        const params = doctorProfileId ? `?doctor_id=${doctorProfileId}` : "";
        api.get(`/api/patients/${patientId}/appointments${params}`, token)
            .then(data => setHistory(data))
            .catch(err  => setError(err.message))
            .finally(() => setLoading(false));
    }, [patientId, token, doctorProfileId]);

    // Lazy-fetch full discharge object for each completed appointment
    useEffect(() => {
        if (!token || history.length === 0) return;
        history
            .filter(a => a.status === "completed")
            .forEach(appt => {
                api.get(`/api/appointments/${appt._id}/discharge-summary`, token)
                    .then(data => {
                        if (data?.discharge_summary) {
                            setDischarges(prev => ({ ...prev, [appt._id]: data.discharge_summary }));
                        }
                    })
                    .catch(() => {});
            });
    }, [history, token]);

    function fmtDate(slot) {
        if (!slot) return "—";
        return new Date(slot.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    }

    function fmtPrescription(items) {
        if (!Array.isArray(items) || items.length === 0) return null;
        return items.map(i => [i.medicine, i.strength].filter(Boolean).join(" ")).filter(Boolean).join(", ");
    }

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-2xl w-[600px] max-h-[82vh] flex flex-col shadow-xl">

                {/* Header */}
                <div className="flex items-center justify-between p-6 border-b border-slate-200 shrink-0">
                    <div className="flex items-center gap-2">
                        <History size={20} className="text-blue-600" />
                        <div>
                            <h2 className="text-xl font-bold text-slate-800">Visit History</h2>
                            <p className="text-sm text-gray-500 mt-0.5">
                                Previous visits with {patientName || "this patient"} under your care
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 text-gray-400 hover:text-gray-600">
                        <X size={18} />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-6 space-y-4">

                    {/* AI-generated patient history narrative banner */}
                    {patientHistorySummary && (
                        <div className="flex gap-3 bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
                            <BookOpen size={16} className="text-blue-500 mt-0.5 shrink-0" />
                            <div>
                                <p className="text-xs font-semibold text-blue-700 mb-0.5">AI — Patient history summary</p>
                                <p className="text-sm text-blue-800 leading-relaxed">{patientHistorySummary}</p>
                            </div>
                        </div>
                    )}

                    {loading && <p className="text-center text-gray-400">Loading history…</p>}
                    {error   && <p className="text-center text-red-500">{error}</p>}
                    {!loading && !error && history.length === 0 && (
                        <p className="text-center text-gray-400">No visit history found.</p>
                    )}

                    {!loading && !error && history.length > 0 && (
                        <div className="space-y-3">
                            {history.map(appt => {
                                const meta = STATUS_META[appt.status] || { label: appt.status, cls: "bg-gray-100 text-gray-700" };
                                const ds   = discharges[appt._id];
                                const complaint   = ds?.source_snapshot?.patient_complaint_summary || "";
                                const rxLine      = fmtPrescription(ds?.source_snapshot?.prescription_items);
                                const summary     = ds?.summary || "";

                                return (
                                    <div
                                        key={appt._id}
                                        className="bg-slate-50 rounded-xl px-5 py-4 border border-slate-100"
                                    >
                                        {/* Row 1: date + status */}
                                        <div className="flex items-center justify-between">
                                            <p className="font-semibold text-slate-800 text-sm">
                                                {fmtDate(appt.requested_slot)}
                                                {appt.requested_slot?.start_time && (
                                                    <span className="font-normal text-slate-500">
                                                        {" "}· {appt.requested_slot.start_time}–{appt.requested_slot.end_time}
                                                    </span>
                                                )}
                                            </p>
                                            <span className={`text-xs font-semibold px-3 py-1 rounded-full ${meta.cls}`}>
                                                {meta.label}
                                            </span>
                                        </div>

                                        {/* Row 2: patient complaint summary */}
                                        {complaint && (
                                            <p className="text-xs text-slate-600 mt-2 leading-relaxed line-clamp-2">
                                                <span className="font-medium text-slate-700">Complaint: </span>
                                                {complaint}
                                            </p>
                                        )}

                                        {/* Row 3: prescription */}
                                        {rxLine && (
                                            <p className="text-xs text-slate-500 mt-1">
                                                <span className="font-medium text-slate-600">Prescribed: </span>
                                                {rxLine}
                                            </p>
                                        )}

                                        {/* Row 4: discharge summary text */}
                                        {summary && (
                                            <p className="text-xs text-slate-700 mt-2 leading-relaxed border-t border-slate-200 pt-2">
                                                <span className="font-medium text-slate-800">Discharge: </span>
                                                {summary}
                                            </p>
                                        )}

                                        {/* Row 5: still generating */}
                                        {appt.status === "completed" && !ds && (
                                            <p className="text-xs text-slate-400 mt-1 italic">Summary not yet available</p>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}
