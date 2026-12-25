// import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSelector } from "react-redux";
import { Users, Brain, TriangleAlert, FileCheck, ChevronRight, Clock, Trash2 } from "lucide-react";

// ── 2-minute auto-discard timer (frontend-only, persisted in localStorage) ────
const TIMER_MS = 2 * 60 * 1000;
const LS_KEY   = "cs_appt_first_seen";

function getFirstSeen() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch { return {}; }
}
function recordFirstSeen(appts) {
    const seen = getFirstSeen();
    let dirty = false;
    for (const a of appts) { if (!seen[a._id]) { seen[a._id] = Date.now(); dirty = true; } }
    if (dirty) localStorage.setItem(LS_KEY, JSON.stringify(seen));
}
function remainingMs(apptId, now) {
    const seen = getFirstSeen();
    return seen[apptId] ? Math.max(0, seen[apptId] + TIMER_MS - now) : TIMER_MS;
}
function fmtCountdown(ms) {
    const s = Math.ceil(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
import PageHeader from "../components/common/PageHeader";
import Avatar from "../components/common/Avatar";
import SummaryCard from "../components/Dashboard/SummaryCard";
import PatientsTreatedChart from "../components/Dashboard/PatientsTreatedChart";
import CaseOverview from "../components/Dashboard/CaseOverview";
import { selectToken, selectUser } from "../features/auth/authSlice";
import { api } from "../utils/api";
import { useEffect, useState, useRef } from "react";
// ── Helpers ───────────────────────────────────────────────────────────────────

function calcAge(dob) {
    if (!dob) return "—";
    return Math.floor((Date.now() - new Date(dob)) / (1000 * 60 * 60 * 24 * 365.25));
}

function fmtSlot(slot) {
    if (!slot) return "—";
    const d = new Date(slot.date).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    return `${d} · ${slot.start_time}–${slot.end_time}`;
}

const STATUS_META = {
    pending_admin_review: { label: "Pending",   cls: "bg-yellow-100 text-yellow-700" },
    confirmed:            { label: "Ongoing",   cls: "bg-blue-100 text-blue-700"   },
    completed:            { label: "Completed", cls: "bg-green-100 text-green-700" },
    cancelled:            { label: "Cancelled", cls: "bg-red-100 text-red-700"     },
    rejected:             { label: "Rejected",  cls: "bg-red-100 text-red-700"     },
    no_show:              { label: "No Show",   cls: "bg-gray-100 text-gray-700"   },
};

function getDisplayStatus(appt) {
    if (appt?.status === "completed") return "completed";
    if (appt?.status === "confirmed") {
        const hasDoctorQuery = Array.isArray(appt?.queries) && appt.queries.some(q => q?.sender === "doctor");
        return hasDoctorQuery ? "ongoing" : "new";
    }
    return appt?.status;
}

function CountdownBadge({ ms }) {
    const urgent = ms < 30_000;
    return (
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-mono font-bold ${
            urgent ? "bg-red-100 text-red-700 animate-pulse" : "bg-orange-100 text-orange-700"
        }`}>
            <Clock size={10} />
            {fmtCountdown(ms)}
        </span>
    );
}

function StatusBadge({ appt }) {
    const displayStatus = getDisplayStatus(appt);
    const meta = displayStatus === "new"
        ? { label: "Pending / New", cls: "bg-yellow-100 text-yellow-700" }
        : displayStatus === "ongoing"
        ? { label: "Ongoing", cls: "bg-blue-100 text-blue-700" }
        : STATUS_META[displayStatus] || { label: displayStatus, cls: "bg-gray-100 text-gray-700" };
    return (
        <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold ${meta.cls}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-current" />
            {meta.label}
        </span>
    );
}

// ── Appointment row used in both preview and tab lists ────────────────────────
function ApptRow({ appt, navigate, countdown }) {
    const patient = appt.patient_id;
    const discarded = countdown === 0;
    return (
        <tr
            onClick={() => !discarded && navigate(`/cases/${appt._id}`, { state: { appointment: appt } })}
            className={`border-b border-slate-100 transition duration-150 ${discarded ? "opacity-60 bg-slate-50" : "hover:bg-blue-50 cursor-pointer"}`}
        >
            <td className="px-5 py-4">
                <div className="flex items-center gap-3">
                    {appt.has_unread_patient_query && (
                        <span
                            className="w-2.5 h-2.5 rounded-full bg-green-500 shrink-0 ring-2 ring-green-200"
                            title="Unread patient message"
                        />
                    )}
                    <Avatar url={patient?.profile_photo_url} name={patient?.name} size="sm" />
                    <div>
                        <p className="font-semibold text-slate-800 text-sm">{patient?.name || "—"}</p>
                        <p className="text-xs text-gray-500">
                            {patient?.gender} · {calcAge(patient?.dob)} yrs
                        </p>
                    </div>
                </div>
            </td>
            <td className="px-5 py-4 text-sm text-slate-600">{fmtSlot(appt.requested_slot)}</td>
            <td className="px-5 py-4">
                <div className="flex items-center gap-2 flex-wrap">
                    <StatusBadge appt={appt} />
                    {countdown !== undefined && countdown > 0 && <CountdownBadge ms={countdown} />}
                    {discarded && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-600">
                            <Trash2 size={10} /> Not opened
                        </span>
                    )}
                </div>
            </td>
            <td className="px-5 py-4 text-right">
                {!discarded && (
                    <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); navigate(`/cases/${appt._id}`, { state: { appointment: appt } }); }}
                        className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900 font-semibold transition whitespace-nowrap text-sm"
                    >
                        Open case <ChevronRight size={16} />
                    </button>
                )}
            </td>
        </tr>
    );
}

// ── Date filters for the case lists ──────────────────────────────────────────
// Cases whose appointment day is still ahead are shown as an upcoming schedule.
// Everything else is filtered by when the patient booked.
const RANGES = [
    { key: "today",     label: "Today"        },
    { key: "yesterday", label: "Yesterday"    },
    { key: "week",      label: "Last 7 days"  },
    { key: "month",     label: "Last 30 days" },
    { key: "all",       label: "All time"     },
];

function localIso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function bookedInRange(appt, range, now = new Date()) {
    if (range === "all") return true;
    const booked = appt.created_at ? new Date(appt.created_at) : null;
    if (!booked || Number.isNaN(booked.getTime())) return false;
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysAgo = (n) => new Date(startOfToday.getTime() - n * 86_400_000);
    if (range === "today")     return booked >= startOfToday;
    if (range === "yesterday") return booked >= daysAgo(1) && booked < startOfToday;
    if (range === "week")      return booked >= daysAgo(6);
    if (range === "month")     return booked >= daysAgo(29);
    return true;
}

function fmtDay(iso) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
}

// Upcoming appointments, grouped by appointment day
function UpcomingSchedule({ rows, navigate, countdownFn }) {
    const byDay = rows.reduce((acc, a) => {
        const day = String(a.requested_slot?.date || "").slice(0, 10);
        (acc[day] ||= []).push(a);
        return acc;
    }, {});
    const days = Object.keys(byDay).sort();
    return (
        <section aria-labelledby="upcoming-title" className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
            <h2 id="upcoming-title" className="text-lg font-semibold text-slate-800">Upcoming schedule</h2>
            <p className="text-sm text-slate-500 mt-1 mb-4">Appointments on future days, by appointment date.</p>
            <div className="space-y-5">
                {days.map((day) => (
                    <div key={day}>
                        <h3 className="text-sm font-semibold text-blue-800 mb-2">{fmtDay(day)}</h3>
                        <div className="overflow-x-auto rounded-xl border border-slate-100">
                            <table className="w-full min-w-[560px]">
                                <tbody>
                                    {byDay[day].map((a) => <ApptRow key={a._id} appt={a} navigate={navigate} countdown={countdownFn?.(a._id)} />)}
                                </tbody>
                            </table>
                        </div>
                    </div>
                ))}
            </div>
        </section>
    );
}

// ── Preview table (shown on overview, limit 5 rows) ───────────────────────────
function PreviewTable({ title, rows, onViewAll, navigate, emptyMsg }) {
    return (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
            <div className="flex justify-between items-center mb-4">
                <h2 className="text-xl font-bold text-slate-800">{title}</h2>
                <button type="button" onClick={onViewAll} className="text-blue-600 text-sm font-semibold hover:text-blue-700 flex items-center gap-1">
                    View All <ChevronRight size={16} />
                </button>
            </div>
            {rows.length === 0 ? (
                <p className="text-slate-500 text-sm py-3">{emptyMsg}</p>
            ) : (
                <div className="overflow-x-auto -mx-6 px-6">
                <table className="w-full min-w-[560px]">
                    <thead className="bg-slate-50">
                        <tr>
                            <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-gray-500">Patient</th>
                            <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-gray-500">Appointment</th>
                            <th className="text-left px-5 py-3 text-xs uppercase tracking-wider text-gray-500">Status</th>
                            <th className="px-5 py-3" />
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(a => <ApptRow key={a._id} appt={a} navigate={navigate} />)}
                    </tbody>
                </table>
                </div>
            )}
        </div>
    );
}

// ── Full tab table (no row limit) ─────────────────────────────────────────────
function TabTable({ rows, loading, error, emptyMsg, navigate, countdownFn }) {
    if (loading) return <div className="py-12 text-center text-gray-400">Loading…</div>;
    if (error)   return <div className="py-12 text-center text-red-500">{error}</div>;
    if (rows.length === 0) return <div className="py-12 text-center text-gray-400">{emptyMsg}</div>;
    return (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-x-auto">
            <table className="w-full min-w-[560px]">
                <thead className="bg-slate-50">
                    <tr>
                        <th className="text-left px-5 py-4 text-xs uppercase tracking-wider text-gray-500">Patient</th>
                        <th className="text-left px-5 py-4 text-xs uppercase tracking-wider text-gray-500">Appointment</th>
                        <th className="text-left px-5 py-4 text-xs uppercase tracking-wider text-gray-500">Status</th>
                        <th className="px-5 py-4" />
                    </tr>
                </thead>
                <tbody>
                    {rows.map(a => <ApptRow key={a._id} appt={a} navigate={navigate} countdown={countdownFn?.(a._id)} />)}
                </tbody>
            </table>
        </div>
    );
}

// ── Tab button ────────────────────────────────────────────────────────────────
function Tab({ label, active, onClick, badge }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            className={`px-5 py-2.5 rounded-xl text-sm font-semibold transition flex items-center gap-2 ${
                active
                    ? "bg-blue-600 text-white shadow-sm"
                    : "bg-white text-slate-600 border border-slate-200 hover:border-blue-300 hover:text-blue-600"
            }`}
        >
            {label}
            {badge > 0 && (
                <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${active ? "bg-white/20 text-white" : "bg-blue-100 text-blue-700"}`}>
                    {badge}
                </span>
            )}
        </button>
    );
}

// ── Main component ────────────────────────────────────────────────────────────
export default function Dashboard() {
    const navigate       = useNavigate();
    const token          = useSelector(selectToken);
    const user           = useSelector(selectUser);
    const profileId      = user?.doctor_profile?.id;
    const tabSectionRef  = useRef(null);

    const [summary,          setSummary]         = useState({ total_patients: 0, ongoing: 0, pending_new: 0, completed: 0 });
    const [summaryLoading,   setSummaryLoading]  = useState(true);
    const [previewOngoing,   setPreviewOngoing]  = useState([]);
    const [previewCompleted, setPreviewCompleted]= useState([]);
    const [previewLoading,   setPreviewLoading]  = useState(true);

    const [activeTab,  setActiveTab]  = useState(null); // null = overview; else "all"|"new"|"ongoing"|"completed"|"discarded"
    const [tabData,    setTabData]    = useState([]);
    const [tabLoading, setTabLoading] = useState(false);
    const [tabError,   setTabError]   = useState(null);
    const [range,      setRange]      = useState("all");
    const [tick,       setTick]       = useState(Date.now());

    // ── 1-second tick for countdown timers ───────────────────────────────────
    useEffect(() => {
        const id = setInterval(() => setTick(Date.now()), 1000);
        return () => clearInterval(id);
    }, []);

    // ── Fetch summary counts ──────────────────────────────────────────────────
    // The backend still stores active appointments as "confirmed". For the
    // dashboard we split those cases by whether the doctor has sent a query.
    useEffect(() => {
        if (!profileId || !token) return;
        setSummaryLoading(true);

        Promise.all([
            api.get(`/api/doctors/${profileId}/dashboard-summary`, token).catch(() => null),
            api.get("/api/appointments/doctor?status=confirmed", token),
        ])
            .then(([dashboardSummary, confirmed]) => {
                const active = Array.isArray(confirmed) ? confirmed : [];
                const pendingNew = active.filter(a => !Array.isArray(a.queries) || !a.queries.some(q => q?.sender === "doctor")).length;
                const ongoing = active.filter(a => Array.isArray(a.queries) && a.queries.some(q => q?.sender === "doctor")).length;

                setSummary(prev => ({
                    ...prev,
                    ...(dashboardSummary || {}),
                    pending_new: pendingNew,
                    ongoing,
                }));
            })
            .catch(() => {})
            .finally(() => setSummaryLoading(false));
    }, [profileId, token]);

    // ── Fetch overview preview lists (top 5 ongoing + top 5 completed) ────────
    useEffect(() => {
        if (!token) return;
        setPreviewLoading(true);
        Promise.all([
            api.get("/api/appointments/doctor?status=confirmed", token),
            api.get("/api/appointments/doctor?status=completed", token),
        ])
            .then(([confirmed, completed]) => {
                const sortUnread = arr =>
                    [...arr].sort((a, b) => (b.has_unread_patient_query ? 1 : 0) - (a.has_unread_patient_query ? 1 : 0));
                const all = Array.isArray(confirmed) ? confirmed : [];
                const newAppts = all.filter(a => !Array.isArray(a.queries) || !a.queries.some(q => q?.sender === "doctor"));
                recordFirstSeen(newAppts); // start timers as soon as appts appear
                const ongoing = all.filter(a => Array.isArray(a.queries) && a.queries.some(q => q?.sender === "doctor"));
                setPreviewOngoing(sortUnread(ongoing).slice(0, 5));
                setPreviewCompleted(Array.isArray(completed) ? completed.slice(0, 5) : []);
            })
            .catch(() => {})
            .finally(() => setPreviewLoading(false));
    }, [token]);

    // ── Fetch full list when tab changes ──────────────────────────────────────
    useEffect(() => {
        if (!activeTab || !token) return;
        setTabLoading(true);
        setTabError(null);
        const statusMap = { new: "confirmed", ongoing: "confirmed", completed: "completed", discarded: "confirmed" };
        const status    = statusMap[activeTab];
        const url       = status ? `/api/appointments/doctor?status=${status}` : "/api/appointments/doctor";

        api.get(url, token)
            .then(data => {
                const appointments = Array.isArray(data) ? data : [];

                if (activeTab === "all") {
                    // Deduplicate by patient — show each patient once (latest appointment)
                    const seen = new Set();
                    const unique = appointments.filter(a => {
                        const pid = a.patient_id?._id;
                        if (!pid || seen.has(pid)) return false;
                        seen.add(pid);
                        return true;
                    });
                    setTabData(unique);
                } else if (activeTab === "new") {
                    // Confirmed cases with no doctor query yet are Pending / New.
                    setTabData(appointments.filter(
                        a => a.status === "confirmed" &&
                            (!Array.isArray(a.queries) || !a.queries.some(q => q?.sender === "doctor"))
                    ));
                } else if (activeTab === "ongoing") {
                    // A confirmed case becomes Ongoing only after the doctor sends a query.
                    const ongoing = appointments.filter(
                        a => a.status === "confirmed" &&
                            Array.isArray(a.queries) &&
                            a.queries.some(q => q?.sender === "doctor")
                    );
                    const sorted = [...ongoing].sort(
                        (a, b) => (b.has_unread_patient_query ? 1 : 0) - (a.has_unread_patient_query ? 1 : 0)
                    );
                    setTabData(sorted);
                } else if (activeTab === "completed") {
                    // The request already asks for status=completed.
                    setTabData(appointments);
                } else if (activeTab === "discarded") {
                    // All confirmed appts with no doctor query — timers determine which are discarded.
                    const newAppts = appointments.filter(
                        a => !Array.isArray(a.queries) || !a.queries.some(q => q?.sender === "doctor")
                    );
                    recordFirstSeen(newAppts);
                    setTabData(newAppts);
                }
            })
            .catch(err => setTabError(err.message))
            .finally(() => setTabLoading(false));
    }, [activeTab, token]);

    function switchTab(tab) {
        setActiveTab(tab);
        setTimeout(() => tabSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    }

    const todayIso    = localIso(new Date());
    const isUpcoming  = (a) => String(a.requested_slot?.date || "").slice(0, 10) > todayIso;

    // countdown helpers — re-computed each tick
    const countdownFn    = (id) => remainingMs(id, tick);
    const isDiscarded    = (a) => remainingMs(a._id, tick) === 0;
    const isStillActive  = (a) => remainingMs(a._id, tick) > 0;

    // For "new" tab: only show appointments still within timer; for "discarded": only timed-out
    const visibleTabData = activeTab === "new"
        ? tabData.filter(isStillActive)
        : activeTab === "discarded"
        ? tabData.filter(isDiscarded)
        : tabData;

    const upcomingRows = visibleTabData.filter(isUpcoming);
    const pastRows     = visibleTabData.filter((a) => !isUpcoming(a) && bookedInRange(a, range));
    const rangeLabel   = RANGES.find((r) => r.key === range)?.label;

    // Discard count — from localStorage timers only (no extra fetch needed)
    const discardCount = Object.entries(getFirstSeen()).filter(
        ([, ts]) => Date.now() - ts >= TIMER_MS
    ).length;

    const TAB_EMPTY = {
        all:       "No assigned patients yet.",
        new:       "No new cases — all caught up.",
        ongoing:   "No ongoing appointments.",
        completed: "No completed appointments yet.",
        discarded: "No discarded appointments.",
    };

    return (
        <div className="space-y-8">
            <PageHeader title="Dashboard" subtitle="Here's an overview of today's activities." />

            {/* ── Summary Cards ──────────────────────────────────────────────── */}
            <div className="grid grid-cols-4 gap-6">
                <SummaryCard
                    title="Total Assigned Patients"
                    value={summaryLoading ? "…" : summary.total_patients}
                    icon={<Users size={32} />}
                    onClick={() => switchTab("all")}
                />
                <SummaryCard
                    title="Pending / New"
                    value={summaryLoading ? "…" : summary.pending_new}
                    icon={<TriangleAlert size={32} />}
                    onClick={() => switchTab("new")}
                />
                <SummaryCard
                    title="Ongoing Diagnoses"
                    value={summaryLoading ? "…" : summary.ongoing}
                    icon={<Brain size={32} />}
                    onClick={() => switchTab("ongoing")}
                />
                <SummaryCard
                    title="Completed Cases"
                    value={summaryLoading ? "…" : summary.completed}
                    icon={<FileCheck size={32} />}
                    onClick={() => switchTab("completed")}
                />
            </div>

            {/* ── Tab Section ────────────────────────────────────────────────── */}
            <div ref={tabSectionRef} className="space-y-5 scroll-mt-24">
                <div className="flex gap-3 flex-wrap">
                    {[
                        { key: "all",       label: "All Patients"                                        },
                        { key: "new",       label: "Pending / New",   badge: summary.pending_new         },
                        { key: "ongoing",   label: "Ongoing",         badge: summary.ongoing             },
                        { key: "completed", label: "Completed"                                           },
                        { key: "discarded", label: "Discarded",       badge: discardCount                },
                    ].map(({ key, label, badge }) => (
                        <Tab
                            key={key}
                            label={label}
                            active={activeTab === key}
                            badge={badge}
                            onClick={() => activeTab === key ? setActiveTab(null) : setActiveTab(key)}
                        />
                    ))}
                    {activeTab && (
                        <button
                            type="button"
                            onClick={() => setActiveTab(null)}
                            className="text-sm text-slate-600 hover:text-blue-700 font-medium ml-auto self-center"
                        >
                            ← Back to overview
                        </button>
                    )}
                </div>

                {activeTab && !tabLoading && !tabError && upcomingRows.length > 0 && (
                    <UpcomingSchedule rows={upcomingRows} navigate={navigate} countdownFn={activeTab === "new" || activeTab === "discarded" ? countdownFn : undefined} />
                )}

                {activeTab && (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-lg font-semibold text-slate-800">
                            {upcomingRows.length > 0 ? "Today and earlier" : "Cases"}
                            <span className="block text-sm font-normal text-slate-500">Filtered by the day the patient booked</span>
                        </h2>
                        <div role="radiogroup" aria-label="Booked" className="inline-flex flex-wrap bg-slate-100 rounded-xl p-1">
                            {RANGES.map((r) => (
                                <button
                                    key={r.key}
                                    type="button"
                                    role="radio"
                                    aria-checked={range === r.key}
                                    onClick={() => setRange(r.key)}
                                    className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition ${
                                        range === r.key ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-800"
                                    }`}
                                >
                                    {r.label}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {activeTab && (
                    <TabTable
                        rows={pastRows}
                        loading={tabLoading}
                        error={tabError}
                        emptyMsg={range === "all" ? TAB_EMPTY[activeTab] : `No cases booked ${rangeLabel.toLowerCase()}.`}
                        navigate={navigate}
                        countdownFn={activeTab === "new" || activeTab === "discarded" ? countdownFn : undefined}
                    />
                )}
            </div>

            {/* ── Patients treated chart (own data only) ─────────────────────── */}
            {!activeTab && profileId && (
                <PatientsTreatedChart doctorId={profileId} token={token} />
            )}

            {/* ── Case status + this month vs last month (own data only) ───── */}
            {!activeTab && profileId && (
                <CaseOverview doctorId={profileId} token={token} />
            )}

            {/* ── Overview Preview Lists ─────────────────────────────────────── */}
            {!activeTab && (
                <>
                    {previewLoading ? (
                        <div className="text-center text-gray-400 py-8">Loading cases…</div>
                    ) : (
                        <div className="space-y-6">
                            <PreviewTable
                                title="Ongoing Cases"
                                rows={previewOngoing}
                                onViewAll={() => switchTab("ongoing")}
                                navigate={navigate}
                                emptyMsg="No ongoing appointments yet."
                            />
                            <PreviewTable
                                title="Recently Completed"
                                rows={previewCompleted}
                                onViewAll={() => switchTab("completed")}
                                navigate={navigate}
                                emptyMsg="No completed appointments yet."
                            />
                        </div>
                    )}
                </>
            )}

        </div>
    );
}
