import { useEffect, useState } from "react";
import { useParams, useLocation } from "react-router-dom";
import { useSelector } from "react-redux";

import {
    AlertTriangle,
    FileText,
    ImageIcon,
    Flag,
    MessageCircle,
    CheckCircle2,
    History,
    ChevronRight,
    Pill,
} from "lucide-react";

import toast from "react-hot-toast";

import { selectToken, selectUser } from "../features/auth/authSlice";
import { api } from "../utils/api";

import QueryPanel from "../components/CaseDiagnosis/QueryPanel";
import FeedbackModal from "../components/CaseDiagnosis/FeedbackModal";
import PrescriptionModal from "../components/CaseDiagnosis/PrescriptionModal";
import HistoryModal from "../components/CaseDiagnosis/HistoryModal";
import TranscriptModal from "../components/CaseDiagnosis/TranscriptModal";
import CaseReviews from "../components/CaseDiagnosis/CaseReviews";
import Avatar from "../components/common/Avatar";
import PdfDownloadButton from "../components/common/PdfDownloadButton";
import BackLink from "../components/common/BackLink";
import { connectSocket } from "../utils/socket";
import { calcAge, fmtDate, fmtDateTime, STATUS_META } from "../components/CaseDiagnosis/caseFormat";
import { ReportRow, Section, InfoTile, PlausibilityBadge, UploadTypeBadge } from "../components/CaseDiagnosis/CaseParts";


// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────

export default function CaseDiagnosis() {

    const { appointmentId } = useParams();

    const location = useLocation();

    const token = useSelector(selectToken);

    const user = useSelector(selectUser);

    const profileId = user?.doctor_profile?.id;


    // ─────────────────────────────────────────────────────────────────────────
    // State
    // ─────────────────────────────────────────────────────────────────────────

    const [appt, setAppt] = useState(
        location.state?.appointment || null
    );

    const [report, setReport] = useState(null);
    // Set when the appointment has a report — until it arrives we show a
    // loading placeholder, not "No AI report linked".
    const linkedReportId = appt?.report_id?._id || appt?.report_id || null;
    // Which report failed to load (so a different report id starts clean)
    const [failedReportId, setFailedReportId] = useState(null);
    const reportError = !!linkedReportId && failedReportId === linkedReportId;

    const [images, setImages] = useState([]);

    const [loading, setLoading] = useState(
        !location.state?.appointment
    );

    const [error, setError] = useState(null);

    const [hasUnread, setHasUnread] = useState(false);

    const [hasNewTestUpload, setHasNewTestUpload] = useState(false);


    // Modals

    const [showQuery, setShowQuery] = useState(false);

    const [showFeedback, setShowFeedback] = useState(false);
    const [showPrescription, setShowPrescription] = useState(false);
    const [prescription, setPrescription] = useState(null);

    const [showHistory, setShowHistory] = useState(false);

    const [showTranscript, setShowTranscript] = useState(false);


    // Layout-only state: how many diagnoses to show, and whether the main
    // actions have scrolled out of view (then a small action bar appears)

    const [showAllDiagnoses, setShowAllDiagnoses] = useState(false);

    const [actionsEl, setActionsEl] = useState(null);

    const [actionsOut, setActionsOut] = useState(false);

    useEffect(() => {
        if (!actionsEl || typeof IntersectionObserver === "undefined") return;
        const io = new IntersectionObserver(
            ([entry]) => setActionsOut(!entry.isIntersecting && entry.boundingClientRect.top < 0),
            { rootMargin: "-72px 0px 0px 0px" }
        );
        io.observe(actionsEl);
        return () => io.disconnect();
    }, [actionsEl]);


    // ─────────────────────────────────────────────────────────────────────────
    // Appointment status
    // ─────────────────────────────────────────────────────────────────────────

    const hasDoctorQuery =
        Array.isArray(appt?.queries) &&
        appt.queries.some(
            (q) => q?.sender === "doctor"
        );

    const canQuery = appt?.status === "confirmed";

    const isOngoing =
        appt?.status === "confirmed" &&
        hasDoctorQuery;

    const isPendingNew =
        appt?.status === "confirmed" &&
        !hasDoctorQuery;

    const patientId = appt?.patient_id?._id;

    const sessionId =
        appt?.session_id?._id ||
        appt?.session_id ||
        report?.session_id;

    const testUploads = appt?.test_uploads || [];


    // ─────────────────────────────────────────────────────────────────────────
    // Fetch appointment if opened directly
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {

        if (!token) return;

        // A case opened from a list arrives with a lighter copy of the
        // appointment (no allergies or medications). Always load the full
        // record and merge it in; only show the error when there's nothing
        // to fall back on.
        const hadListCopy = !!location.state?.appointment;

        let cancelled = false;

        if (!hadListCopy) setLoading(true);

        api.get(
            `/api/appointments/${appointmentId}`,
            token
        )
            .then((data) => {
                if (cancelled) return;
                setAppt((prev) => (prev ? { ...prev, ...data } : data));
            })
            .catch((err) => {
                if (cancelled || hadListCopy) return;
                setError(err.message);
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });

        return () => {
            cancelled = true;
        };

    }, [appointmentId, token]);


    // ─────────────────────────────────────────────────────────────────────────
    // Poll appointment status
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {

        if (!token || !appointmentId) return;

        const id = setInterval(() => {

            api.get(
                `/api/appointments/${appointmentId}`,
                token
            )
                .then((data) => {

                    setAppt((prev) => {

                        if (!prev) {
                            return data;
                        }

                        return {
                            ...prev,
                            ...data,
                        };

                    });

                })
                .catch(() => {});

        }, 30000);

        return () => clearInterval(id);

    }, [token, appointmentId]);


    // ─────────────────────────────────────────────────────────────────────────
    // Live: refresh as soon as the patient messages or shares a scan
    // (the 30-second poll above stays as a fallback)
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {
        if (!token || !appointmentId) return;
        const socket = connectSocket();
        const onActivity = (payload) => {
            if (String(payload?.appointmentId) !== String(appointmentId)) return;
            api.get(`/api/appointments/${appointmentId}`, token)
                .then((data) => setAppt((prev) => (prev ? { ...prev, ...data } : data)))
                .catch(() => {});
        };
        socket.on("conversation:activity", onActivity);
        return () => socket.off("conversation:activity", onActivity);
    }, [token, appointmentId]);


    // ─────────────────────────────────────────────────────────────────────────
    // Unread query / new test state
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {

        if (!appt) return;

        setHasUnread(
            !!appt.has_unread_patient_query
        );

        setHasNewTestUpload(
            !!appt.has_new_test_upload
        );

    }, [appt]);


    // ─────────────────────────────────────────────────────────────────────────
    // Clear new test upload notification
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {

        if (
            !appt?.has_new_test_upload ||
            !token ||
            !appointmentId
        ) {
            return;
        }

        api.patch(
            `/api/appointments/${appointmentId}/test-uploads/read`,
            {},
            token
        )
            .then(() => {
                setHasNewTestUpload(false);
            })
            .catch(() => {});

    }, [
        appt?.has_new_test_upload,
        appointmentId,
        token,
    ]);


    // ─────────────────────────────────────────────────────────────────────────
    // Fetch linked report
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {

        if (!linkedReportId || !token) return;

        api.get(
            `/api/reports/${linkedReportId}`,
            token
        )
            .then((data) => {
                setReport(data);
            })
            .catch(() => setFailedReportId(linkedReportId));

    }, [linkedReportId, token]);


    // ─────────────────────────────────────────────────────────────────────────
    // Fetch the current prescription (if one has been issued)
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {
        if (!token || !appointmentId) return;
        api.get(`/api/appointments/${appointmentId}/prescription`, token)
            .then((data) => setPrescription(data.prescription || null))
            .catch(() => setPrescription(null));
    }, [appointmentId, token]);


    // ─────────────────────────────────────────────────────────────────────────
    // Fetch patient images
    // ─────────────────────────────────────────────────────────────────────────

    useEffect(() => {

        if (!patientId || !token) return;

        api.get(
            `/api/images/patient/${patientId}`,
            token
        )
            .then((data) => {

                setImages(
                    Array.isArray(data)
                        ? data
                        : []
                );

            })
            .catch(() => {
                setImages([]);
            });

    }, [patientId, token]);


    // ─────────────────────────────────────────────────────────────────────────
    // Mark appointment complete
    // ─────────────────────────────────────────────────────────────────────────

    async function handleComplete() {

        if (
            !window.confirm(
                "Mark this appointment as completed?"
            )
        ) {
            return;
        }

        try {

            await api.post(
                `/api/appointments/${appointmentId}/complete`,
                {},
                token
            );

            setAppt((prev) => ({
                ...prev,
                status: "completed",
            }));

            toast.success(
                "Appointment marked as completed"
            );

        } catch (err) {

            toast.error(
                err.message ||
                "Failed to mark complete"
            );

        }
    }


    // ─────────────────────────────────────────────────────────────────────────
    // Loading / error
    // ─────────────────────────────────────────────────────────────────────────

    if (loading) {
        return (
            <div className="text-gray-400">
                Loading case…
            </div>
        );
    }


    if (error) {
        return (
            <div className="text-red-500">
                Error: {error}
            </div>
        );
    }


    if (!appt) {
        return null;
    }


    // ─────────────────────────────────────────────────────────────────────────
    // Existing backend data
    // ─────────────────────────────────────────────────────────────────────────

    const patient = appt.patient_id;

    const slot = appt.requested_slot;

    const statusMeta = isPendingNew
        ? {
            label: "Pending / New",
            cls: "bg-yellow-100 text-yellow-700",
        }
        : isOngoing
        ? {
            label: "Ongoing",
            cls: "bg-blue-100 text-blue-700",
        }
        : STATUS_META[appt.status] || {
            label: appt.status,
            cls: "bg-gray-100 text-gray-700",
        };


    const ps =
        appt.patient_summary ||
        report?.patient_summary ||
        {};

    const diagnoses =
        report?.interpreted_diagnoses ||
        [];


    // ─────────────────────────────────────────────────────────────────────────
    // Entities from GLiNER extraction
    // ─────────────────────────────────────────────────────────────────────────

    const entities = report?.entities || [];

    const symptoms = entities
        .filter((e) => e.category === "symptom")
        .map((e) => e.keyword)
        .filter(Boolean);

    const bodyParts = entities
        .filter((e) => e.category === "body part")
        .map((e) => ({ bodyPart: e.keyword, symptom: "" }))
        .filter((e) => e.bodyPart);

    // Allergies: chat-extracted (GLiNER) + patient profile
    const entityAllergies = entities
        .filter((e) => e.category === "allergy")
        .map((e) => e.keyword)
        .filter(Boolean);

    const profileAllergies = Array.isArray(patient?.allergies)
        ? patient.allergies.filter(Boolean)
        : [];

    const allergies = [...new Set([...entityAllergies, ...profileAllergies])];


    // ─────────────────────────────────────────────────────────────────────────
    // Medications — patient_summary notes + entity-extracted drug names
    // ─────────────────────────────────────────────────────────────────────────

    const medications = report?.patient_summary?.medicationNotes?.length > 0
        ? report.patient_summary.medicationNotes
        : entities
              .filter((e) => e.category === "medication")
              .map((e) => ({ drug: e.keyword, note: "" }));


    // ─────────────────────────────────────────────────────────────────────────
    // Flags — emergency warning + medication flags from doctor report
    // ─────────────────────────────────────────────────────────────────────────

    const emergencyFlag = report?.emergency_warning?.triggered
        ? report.emergency_warning.reason || report.emergency_warning.message
        : null;

    // verified === false → written from AI clinical knowledge, no official drug label found
    const medFlagItems = (report?.doctor_report?.medicationFlags || []).filter((f) => f?.drug || f?.flag);


    // ─────────────────────────────────────────────────────────────────────────
    // Patient complaint
    // ─────────────────────────────────────────────────────────────────────────

    // Doctor's clinical summary first; the patient-language version only as a fallback
    const complaintSummary =
        report?.doctor_report?.patientComplaintSummary ||
        ps?.patientComplaintSummary ||
        "No complaint summary is available for this consultation.";


    // ─────────────────────────────────────────────────────────────────────────
    // Clinical summary
    // ─────────────────────────────────────────────────────────────────────────

    const clinicalSummary =
        report?.doctor_report?.ragSummary ||
        "No clinical summary available yet.";


    // ─────────────────────────────────────────────────────────────────────────
    // Presentation helpers (no new data, only how it's shown)
    // ─────────────────────────────────────────────────────────────────────────

    const capitalise = (text) =>
        text ? text.charAt(0).toUpperCase() + text.slice(1) : "";

    const patientDetails = [
        capitalise(patient?.gender),
        patient?.dob ? `${calcAge(patient.dob)} years` : null,
        patient?.contact?.phone || patient?.contact?.email,
    ].filter(Boolean).join(", ");

    // Medicine names for the doctor: from the report, plus the patient's
    // profile list, without repeats
    const profileMedications = Array.isArray(patient?.current_medications)
        ? patient.current_medications.filter(Boolean)
        : [];

    const medicationNames = [];
    for (const name of [
        ...medications.map((m) => m.drug || m.name).filter(Boolean),
        ...profileMedications,
    ]) {
        if (!medicationNames.some((n) => n.toLowerCase() === String(name).toLowerCase())) {
            medicationNames.push(String(name));
        }
    }

    const medicationAdvice = medications.filter((m) => m.note);

    const hasMedicationWarning = (name) => {
        const n = name.toLowerCase();
        return medFlagItems.some((f) => {
            const d = (f.drug || "").toLowerCase();
            return d && (d.includes(n) || n.includes(d));
        });
    };

    const warningCount = (emergencyFlag ? 1 : 0) + medFlagItems.length;

    const DIAGNOSES_SHOWN = 3;
    const visibleDiagnoses = showAllDiagnoses ? diagnoses : diagnoses.slice(0, DIAGNOSES_SHOWN);


    // ─────────────────────────────────────────────────────────────────────────
    // Main actions — rendered in the header, and again in the small bar that
    // appears once the header has scrolled away. Same handlers in both.
    // ─────────────────────────────────────────────────────────────────────────

    const canPrescribe = ["confirmed", "completed"].includes(appt.status);

    // Complete requires both feedback and a prescription decision (with medicines OR no-prescription checked)
    const prescriptionDone = !!prescription;
    const feedbackDone     = !!appt.feedback;
    const canComplete      = canQuery && prescriptionDone && feedbackDone;

    const hasPrimaryActions = canPrescribe || canQuery || appt.queries?.length > 0;

    const renderPrimaryActions = (compact) => {
        // Compact (floating bar): one row on phones, so shorter words there
        const size = compact
            ? "flex-1 sm:flex-none justify-center whitespace-nowrap px-3 sm:px-4 py-2"
            : "px-5 py-2.5";
        const label = (full, short) =>
            compact ? (
                <>
                    <span className="sm:hidden">{short}</span>
                    <span className="hidden sm:inline">{full}</span>
                </>
            ) : full;
        return (
            <>
                {canPrescribe && (
                    <button
                        type="button"
                        onClick={() => setShowPrescription(true)}
                        className={`flex items-center gap-2 ${size} rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition`}
                    >
                        <Pill size={16} />
                        {prescription
                            ? compact ? label("Update prescription", "Prescription") : `Update prescription (v${prescription.version})`
                            : label("Write prescription", "Prescription")}
                    </button>
                )}

                {canQuery && (
                    <button
                        type="button"
                        onClick={() => setShowQuery(true)}
                        className={`flex items-center gap-2 ${size} rounded-xl text-sm font-semibold transition ${
                            hasUnread
                                ? "bg-green-600 hover:bg-green-700 text-white"
                                : "border border-slate-200 bg-white hover:border-blue-300 text-slate-700"
                        }`}
                    >
                        <MessageCircle size={16} />
                        {hasUnread ? label("View Unread Query", "Unread") : "Query"}
                        {hasUnread && <span className="w-2 h-2 rounded-full bg-white" />}
                    </button>
                )}

                {/* Closed case: read-only conversation history */}
                {!canQuery && appt.queries?.length > 0 && (
                    <button
                        type="button"
                        onClick={() => setShowQuery(true)}
                        className={`flex items-center gap-2 ${size} rounded-xl text-sm font-medium border border-slate-200 bg-white hover:border-blue-300 text-slate-700 transition`}
                    >
                        <MessageCircle size={16} />
                        View Messages ({appt.queries.length})
                    </button>
                )}

                {canQuery && (
                    <div className="relative group">
                        <button
                            type="button"
                            onClick={canComplete ? handleComplete : undefined}
                            disabled={!canComplete}
                            aria-disabled={!canComplete}
                            className={`flex items-center gap-2 ${size} rounded-xl text-white text-sm font-semibold transition ${
                                canComplete
                                    ? "bg-green-600 hover:bg-green-700"
                                    : "bg-slate-300 cursor-not-allowed opacity-70"
                            }`}
                        >
                            <CheckCircle2 size={16} />
                            {label("Mark Complete", "Complete")}
                        </button>
                        {!canComplete && (
                            <div className="pointer-events-none absolute bottom-full mb-2 left-1/2 -translate-x-1/2 w-56 bg-slate-800 text-white text-xs rounded-lg px-3 py-2 opacity-0 group-hover:opacity-100 transition text-center z-20">
                                {!feedbackDone && !prescriptionDone
                                    ? "Add feedback and a prescription first"
                                    : !feedbackDone
                                    ? "Add feedback before completing"
                                    : "Write (or waive) a prescription first"}
                                <span className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-slate-800" />
                            </div>
                        )}
                    </div>
                )}
            </>
        );
    };


    // ─────────────────────────────────────────────────────────────────────────
    // Render
    // ─────────────────────────────────────────────────────────────────────────

    return (

        <div className="space-y-6">

            {/* Back button */}

            <div>
                <BackLink history to="/" label="Back" fallbackLabel="Back to dashboard" />
            </div>


            {/* Emergency warning banner — only when triggered */}

            {!!report?.emergency_warning?.triggered && (

                <div role="alert" className="flex items-start gap-4 rounded-2xl border border-red-200 bg-red-50 px-5 py-4">

                    <div className="h-10 w-10 shrink-0 rounded-full bg-red-100 text-red-700 flex items-center justify-center">
                        <AlertTriangle size={20} />
                    </div>

                    <div className="flex-1 min-w-0">
                        <p className="font-semibold text-red-800">
                            Emergency warning signs
                        </p>
                        <p className="mt-1 text-sm leading-relaxed text-slate-700">
                            <span className="font-medium text-slate-800">The patient was told: </span>
                            {report.emergency_warning.message}
                        </p>
                    </div>

                </div>

            )}


            {/* Patient and case: who, when, and what to do next — one card.
                Main decisions on the right; tools and downloads along the foot. */}

            <section aria-labelledby="patient-name" className="bg-white rounded-2xl border border-slate-200 shadow-sm">

                <div className="flex flex-col lg:flex-row lg:items-center gap-5 px-6 sm:px-8 pt-6 pb-5">

                    <div className="flex items-center gap-4 min-w-0 flex-1">

                        <Avatar url={patient?.profile_photo_url} name={patient?.name} size="w-14 h-14 text-xl" className="ring-4 ring-blue-50 shrink-0" />

                        <div className="min-w-0">

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">

                                <h1 id="patient-name" className="text-2xl font-bold text-slate-800">
                                    {patient?.name || "Patient"}
                                </h1>

                                <span className={`px-3 py-1 rounded-full text-xs font-semibold ${statusMeta.cls}`}>
                                    {statusMeta.label}
                                </span>

                                {hasUnread && (
                                    <span className="flex items-center gap-1.5 text-green-700 text-xs font-semibold bg-green-50 px-2.5 py-1 rounded-full">
                                        <span className="w-2 h-2 rounded-full bg-green-500" />
                                        Unread message
                                    </span>
                                )}

                                {hasNewTestUpload && (
                                    <span className="flex items-center gap-1.5 text-purple-700 text-xs font-semibold bg-purple-50 px-2.5 py-1 rounded-full">
                                        <span className="w-2 h-2 rounded-full bg-purple-500" />
                                        New test upload
                                    </span>
                                )}

                            </div>

                            {patientDetails && (
                                <p className="mt-1 text-sm text-slate-500">{patientDetails}</p>
                            )}

                        </div>

                    </div>

                    {hasPrimaryActions && (
                        <div ref={setActionsEl} className="cs-case-actions flex flex-col items-end gap-2">
                            <div className="flex flex-wrap items-center gap-2.5 lg:justify-end">
                                {renderPrimaryActions(false)}
                            </div>
                            {canQuery && !canComplete && (
                                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5 max-w-xs text-right">
                                    {!feedbackDone && !prescriptionDone
                                        ? "Add feedback and a prescription (or mark no prescription) to unlock Complete."
                                        : !feedbackDone
                                        ? "Add feedback to unlock Complete."
                                        : "Write a prescription (or mark no prescription) to unlock Complete."}
                                </p>
                            )}
                        </div>
                    )}

                </div>

                <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4 px-6 sm:px-8 py-4 border-t border-slate-100 bg-slate-50">

                    <InfoTile label="Appointment date" value={fmtDate(slot?.date)} />

                    <InfoTile
                        label="Online hours"
                        value={slot ? `${slot.start_time} – ${slot.end_time}` : "—"}
                    />

                    <InfoTile label="Referred to" value={ps?.referralSpecialty} />

                    <InfoTile label="Booked on" value={fmtDate(appt.created_at)} />

                </dl>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-6 sm:px-8 py-3 border-t border-slate-100 text-sm">

                    <button
                        type="button"
                        onClick={() => setShowHistory(true)}
                        className="flex items-center gap-1.5 py-1 font-medium text-slate-600 hover:text-blue-700 transition"
                    >
                        <History size={16} />
                        Visit History
                    </button>

                    {sessionId && (
                        <button
                            type="button"
                            onClick={() => setShowTranscript(true)}
                            className="flex items-center gap-1.5 py-1 font-medium text-slate-600 hover:text-blue-700 transition"
                        >
                            <MessageCircle size={16} />
                            View Transcript
                        </button>
                    )}

                    <button
                        type="button"
                        onClick={() => setShowFeedback(true)}
                        className="flex items-center gap-1.5 py-1 font-medium text-slate-600 hover:text-blue-700 transition"
                    >
                        <FileText size={16} />
                        {appt.feedback ? "Update Feedback" : "Add Feedback"}
                        {appt.feedback && (
                            <span className="w-2 h-2 rounded-full bg-green-500" title="Feedback submitted" />
                        )}
                    </button>

                    {(prescription?._id || report?._id) && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:ml-auto">
                            <span className="text-slate-500">Downloads</span>
                            {prescription?._id && (
                                <PdfDownloadButton
                                    path={`/api/prescriptions/${prescription._id}/pdf`}
                                    token={token}
                                    label="Prescription (PDF)"
                                    title="The prescription as the patient receives it, with your letterhead and PMDC number"
                                    className="flex items-center gap-1.5 py-1 font-medium text-blue-700 hover:text-blue-900 disabled:opacity-60"
                                />
                            )}
                            {report?._id && (
                                <>
                                    <PdfDownloadButton
                                        path={`/api/reports/${report._id}/pdf`}
                                        token={token}
                                        label="Clinical report (PDF)"
                                        title="Full clinical report for doctors: diagnoses with reasoning, medication safety, your assessment, test results, scans and the interview transcript"
                                        className="flex items-center gap-1.5 py-1 font-medium text-blue-700 hover:text-blue-900 disabled:opacity-60"
                                    />
                                    <PdfDownloadButton
                                        path={`/api/reports/${report._id}/pdf?version=patient`}
                                        token={token}
                                        label="Patient summary (PDF)"
                                        title="Plain-language summary written for the patient — the same version they see in their app"
                                        className="flex items-center gap-1.5 py-1 font-medium text-blue-700 hover:text-blue-900 disabled:opacity-60"
                                    />
                                </>
                            )}
                        </div>
                    )}

                </div>

            </section>


            {/* ────────────────────────────────────────────────────────────────
                Ratings & Feedback — only once the case is completed
            ──────────────────────────────────────────────────────────────── */}

            {appt.status === "completed" && (
                <CaseReviews
                    appointmentId={appointmentId}
                    patientName={appt.patient_id?.name}
                    token={token}
                />
            )}


            {/* Clinical report: one document, read top to bottom. Labels on the
                left, content on the right, thin rules between parts. */}
            <div className="xl:grid xl:grid-cols-[minmax(0,1fr)_17rem] xl:gap-6 xl:items-start">

            <article aria-labelledby="report-title" className="min-w-0 bg-white rounded-2xl border border-slate-200 shadow-sm">

                <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-6 sm:px-8 pt-6 pb-5 border-b border-slate-200">
                    <h2 id="report-title" className="text-lg font-semibold text-slate-800">Clinical report</h2>
                    <p className="text-sm text-slate-500">Prepared by CureSense from the patient's consultation</p>
                </header>

                <ReportRow id="complaint" title="Complaint">
                    <p>{complaintSummary}</p>
                    {ps?.selfCareGuidance?.length > 0 && (
                        <details className="group mt-3">
                            <summary className="cursor-pointer list-none inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-900">
                                <ChevronRight size={16} className="transition-transform group-open:rotate-90" />
                                Self-care advice given to the patient ({ps.selfCareGuidance.length})
                            </summary>
                            <ul className="mt-2 ml-6 list-disc space-y-1 text-sm text-slate-600 marker:text-slate-400">
                                {ps.selfCareGuidance.map((guidance, index) => (
                                    <li key={index}>{guidance.point || guidance}</li>
                                ))}
                            </ul>
                        </details>
                    )}
                </ReportRow>

                <ReportRow id="safety" title="Warnings">
                    {emergencyFlag || medFlagItems.length > 0 ? (
                        <ul className="space-y-3">
                            {emergencyFlag && (
                                <li className="flex gap-3">
                                    <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-red-600" aria-hidden="true" />
                                    <span className="font-medium text-red-700">{emergencyFlag}</span>
                                </li>
                            )}
                            {medFlagItems.map((f, index) => (
                                <li key={index} className="flex gap-3">
                                    <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
                                    <span>
                                        <span className="font-semibold text-slate-800">{f.drug}</span>{" "}
                                        {f.flag}
                                        {f.verified === false && (
                                            <span className="ml-2 inline-block text-xs font-medium text-amber-800 bg-amber-50 rounded px-1.5 py-0.5 align-middle">
                                                Not checked against a drug label
                                            </span>
                                        )}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-slate-500">No warnings for this case.</p>
                    )}
                </ReportRow>

                <ReportRow id="allergies" title="Allergies">
                    {allergies.length > 0 ? (
                        <p className="flex flex-wrap gap-2">
                            {allergies.map((allergy, index) => (
                                <span key={index} className="text-sm font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5">
                                    {allergy}
                                </span>
                            ))}
                        </p>
                    ) : (
                        <p className="text-slate-500">None recorded.</p>
                    )}
                </ReportRow>

                <ReportRow id="diagnoses" title="Possible diagnoses">
                    {diagnoses.length > 0 ? (
                        <ol className="-my-3 divide-y divide-slate-100">
                            {visibleDiagnoses.map((diagnosis, index) => (
                                <li key={index} className="flex gap-4 py-3">
                                    <span className="w-5 shrink-0 pt-0.5 text-sm font-semibold text-slate-400 tabular-nums">{index + 1}</span>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                            <span className="font-semibold text-slate-800">{diagnosis.disease}</span>
                                            {diagnosis.icdCode && (
                                                <span className="text-xs font-medium text-slate-500 bg-slate-100 rounded px-1.5 py-0.5" title="ICD-10 code">
                                                    {diagnosis.icdCode}
                                                </span>
                                            )}
                                        </div>
                                        {diagnosis.clinicalReason && (
                                            <p className="mt-1 text-sm text-slate-600">{diagnosis.clinicalReason}</p>
                                        )}
                                    </div>
                                    <div className="shrink-0"><PlausibilityBadge value={diagnosis.plausibility} /></div>
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p className="text-slate-500">No possible diagnoses yet.</p>
                    )}
                    {diagnoses.length > DIAGNOSES_SHOWN && (
                        <button
                            type="button"
                            onClick={() => setShowAllDiagnoses((v) => !v)}
                            aria-expanded={showAllDiagnoses}
                            className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-900"
                        >
                            <ChevronRight size={16} className={`transition-transform ${showAllDiagnoses ? "-rotate-90" : "rotate-90"}`} />
                            {showAllDiagnoses ? "Show fewer" : `Show ${diagnoses.length - DIAGNOSES_SHOWN} more`}
                        </button>
                    )}
                </ReportRow>

                <ReportRow id="history" title="Symptoms">
                    {symptoms.length > 0 ? (
                        <p className="flex flex-wrap gap-2">
                            {symptoms.map((symptom, index) => (
                                <span key={index} className="text-sm text-slate-700 bg-slate-100 rounded-md px-2 py-0.5">{symptom}</span>
                            ))}
                        </p>
                    ) : (
                        <p className="text-slate-500">None recorded in this consultation.</p>
                    )}
                    {bodyParts.length > 0 && (
                        <p className="mt-3 text-sm text-slate-600">
                            <span className="font-medium text-slate-700">Where: </span>
                            {bodyParts.map((b) => b.bodyPart).join(", ")}
                        </p>
                    )}
                </ReportRow>

                <ReportRow id="medications" title="Current medications">
                    {medicationNames.length > 0 ? (
                        <ul className="flex flex-wrap gap-2">
                            {medicationNames.map((name) => {
                                const flagged = hasMedicationWarning(name);
                                return (
                                    <li
                                        key={name}
                                        className={`inline-flex items-center gap-1.5 text-sm font-medium rounded-md px-2 py-0.5 ${
                                            flagged
                                                ? "text-amber-900 bg-amber-50 border border-amber-200"
                                                : "text-slate-700 bg-slate-100"
                                        }`}
                                    >
                                        {flagged && <AlertTriangle size={14} aria-hidden="true" />}
                                        {name}
                                        {flagged && <span className="sr-only"> (has a warning)</span>}
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="text-slate-500">None mentioned.</p>
                    )}
                    {medicationNames.some(hasMedicationWarning) && (
                        <p className="mt-2 text-sm text-slate-500">Marked medicines have a warning listed above.</p>
                    )}
                    {medicationAdvice.length > 0 && (
                        <details className="group mt-3">
                            <summary className="cursor-pointer list-none inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-900">
                                <ChevronRight size={16} className="transition-transform group-open:rotate-90" />
                                Advice given to the patient about these medicines ({medicationAdvice.length})
                            </summary>
                            <ul className="mt-2 ml-6 list-disc space-y-1 text-sm text-slate-600 marker:text-slate-400">
                                {medicationAdvice.map((m, index) => (
                                    <li key={index}>
                                        <span className="font-medium text-slate-700">{m.drug || m.name}: </span>
                                        {m.note}
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </ReportRow>

                <ReportRow id="summary" title="References">
                    {report?.doctor_report?.ragSummary ? (
                        <details className="group">
                            <summary className="cursor-pointer list-none inline-flex items-center gap-1.5 text-sm font-medium text-blue-700 hover:text-blue-900">
                                <ChevronRight size={16} className="transition-transform group-open:rotate-90" />
                                Show the medical references this report used
                            </summary>
                            <p className="mt-2 text-sm text-slate-600">{report.doctor_report.ragSummary}</p>
                        </details>
                    ) : (
                        <p className="text-slate-500">{clinicalSummary}</p>
                    )}
                </ReportRow>


            </article>


            {/* Safety at a glance — wide screens only, stays in view while
                reading the report. Same facts as the report rows. */}
            <div
                role="complementary"
                aria-labelledby="glance-title"
                className="hidden xl:block sticky top-24 rounded-2xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100"
            >

                <h2 id="glance-title" className="px-5 pt-4 pb-3 text-base font-semibold text-slate-800">At a glance</h2>

                <div className="px-5 py-4">
                    <h3 className="text-[13px] text-slate-500">Allergies</h3>
                    {allergies.length > 0 ? (
                        <p className="mt-2 flex flex-wrap gap-1.5">
                            {allergies.map((allergy, index) => (
                                <span key={index} className="text-sm font-medium text-amber-900 bg-amber-50 border border-amber-200 rounded-md px-2 py-0.5">
                                    {allergy}
                                </span>
                            ))}
                        </p>
                    ) : (
                        <p className="mt-1 text-sm text-slate-600">None recorded</p>
                    )}
                </div>

                <div className="px-5 py-4">
                    <h3 className="text-[13px] text-slate-500">Warnings</h3>
                    {warningCount > 0 ? (
                        <a href="#safety" className={`mt-1 inline-flex items-center gap-1.5 text-sm font-semibold hover:underline ${emergencyFlag ? "text-red-700" : "text-amber-800"}`}>
                            <AlertTriangle size={15} aria-hidden="true" />
                            {warningCount === 1 ? "1 warning" : `${warningCount} warnings`}
                        </a>
                    ) : (
                        <p className="mt-1 text-sm text-slate-600">None</p>
                    )}
                </div>

                <div className="px-5 py-4">
                    <h3 className="text-[13px] text-slate-500">Current medications</h3>
                    {medicationNames.length > 0 ? (
                        <ul className="mt-1 space-y-1 text-sm text-slate-700">
                            {medicationNames.map((name) => (
                                <li key={name} className="flex items-center gap-1.5">
                                    {hasMedicationWarning(name) ? (
                                        <AlertTriangle size={14} className="shrink-0 text-amber-600" aria-label="Has a warning" />
                                    ) : (
                                        <span className="h-1.5 w-1.5 mx-1 shrink-0 rounded-full bg-slate-300" aria-hidden="true" />
                                    )}
                                    <span className="min-w-0 break-words">{name}</span>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="mt-1 text-sm text-slate-600">None mentioned</p>
                    )}
                </div>

                <div className="px-5 py-4">
                    <h3 className="text-[13px] text-slate-500">Referred to</h3>
                    <p className="mt-1 text-sm font-semibold text-slate-800">{ps?.referralSpecialty || "—"}</p>
                </div>

            </div>

            </div>


            {/* ────────────────────────────────────────────────────────────────
                Tests Requested + Uploaded Results
            ──────────────────────────────────────────────────────────────── */}

            {(
                testUploads.length > 0 ||
                appt?.feedback?.tests_requested?.length > 0
            ) && (

                <Section
                    icon={<FileText size={24} />}
                    title="Tests and uploaded results"
                id="tests"
                >

                    {appt?.feedback?.tests_requested?.length > 0 && (

                        <div className="mb-6">

                            <p className="text-xs text-gray-500 uppercase tracking-wider mb-3">
                                Tests Requested
                            </p>

                            <div className="flex flex-wrap gap-2">

                                {appt.feedback.tests_requested.map(
                                    (test, index) => (

                                        <span
                                            key={index}
                                            className="bg-yellow-50 text-yellow-700 border border-yellow-200 px-3 py-1.5 rounded-lg text-sm"
                                        >
                                            {typeof test === "string"
                                                ? test
                                                : test?.name ||
                                                  test?.test ||
                                                  "Requested Test"}
                                        </span>

                                    )
                                )}

                            </div>

                        </div>

                    )}


                    {testUploads.length > 0 && (

                        <div className="space-y-3">

                            <p className="text-xs text-gray-500 uppercase tracking-wider">
                                Uploaded Results
                            </p>

                            {testUploads.map((upload, index) => (

                                <div
                                    key={upload._id || upload.id || index}
                                    className="bg-slate-50 border border-slate-100 rounded-xl p-4"
                                >

                                    <div className="flex items-center justify-between gap-3">

                                        <div>

                                            <p className="font-semibold text-slate-800">
                                                {upload.original_filename ||
                                                    upload.filename ||
                                                    "Uploaded Test"}
                                            </p>

                                            {upload.uploaded_at && (

                                                <p className="text-xs text-gray-400 mt-1">
                                                    Uploaded{" "}
                                                    {fmtDateTime(
                                                        upload.uploaded_at
                                                    )}
                                                </p>

                                            )}

                                        </div>

                                        <span className="text-xs font-medium bg-purple-100 text-purple-700 px-2.5 py-1 rounded-full">
                                            {upload.status || "Uploaded"}
                                        </span>

                                    </div>

                                </div>

                            ))}

                        </div>

                    )}

                </Section>

            )}


            {/* ────────────────────────────────────────────────────────────────
                Medical Images
            ──────────────────────────────────────────────────────────────── */}

            {images.length > 0 && (

                <Section
                    icon={<ImageIcon size={24} />}
                    title="Scan analysis"
                id="scans"
                >

                    <div className="grid md:grid-cols-2 gap-4">

                        {images.map((img, index) => (

                            <div
                                key={img.id || img._id || index}
                                className="border border-slate-200 rounded-xl p-5 bg-slate-50"
                            >

                                <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">

                                    <UploadTypeBadge
                                        type={img.upload_type}
                                    />


                                    {img.flagged_abnormal && (

                                        <span className="bg-red-100 text-red-700 text-xs font-semibold px-2.5 py-1 rounded-full flex items-center gap-1">

                                            <Flag size={11} />

                                            Abnormal

                                        </span>

                                    )}


                                    <span
                                        className={`text-xs font-medium px-2.5 py-1 rounded-full ${
                                            img.status === "complete"
                                                ? "bg-green-100 text-green-700"
                                                : img.status === "processing"
                                                ? "bg-yellow-100 text-yellow-700"
                                                : "bg-gray-100 text-gray-600"
                                        }`}
                                    >
                                        {img.status}
                                    </span>

                                </div>


                                <div className="flex items-center justify-between gap-2 mb-3">
                                    <p className="text-xs text-gray-400 truncate">
                                        {img.original_filename}
                                    </p>
                                    {img.status === "complete" && (img.id || img._id) && (
                                        <PdfDownloadButton
                                            path={`/api/images/${img.id || img._id}/pdf`}
                                            token={token}
                                            label="PDF"
                                            compact
                                        />
                                    )}
                                </div>


                                {img.status === "complete" &&
                                    img.analysis_result && (

                                    <div className="space-y-3 text-sm">

                                        {img.analysis_result.findings && (

                                            <div>

                                                <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">
                                                    Findings
                                                </p>

                                                <p className="text-slate-700 leading-relaxed">
                                                    {img.analysis_result.findings}
                                                </p>

                                            </div>

                                        )}


                                        {img.analysis_result.impression && (

                                            <div>

                                                <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">
                                                    Impression
                                                </p>

                                                <p className="text-slate-700 font-medium">
                                                    {img.analysis_result.impression}
                                                </p>

                                            </div>

                                        )}


                                        {img.analysis_result.summary && (

                                            <div>

                                                <p className="text-xs text-gray-500 uppercase tracking-wider mb-1">
                                                    Summary
                                                </p>

                                                <p className="text-slate-700">
                                                    {img.analysis_result.summary}
                                                </p>

                                            </div>

                                        )}

                                    </div>

                                )}


                                {img.status === "processing" && (

                                    <p className="text-xs text-yellow-600">
                                        Analysis in progress…
                                    </p>

                                )}


                                {img.status === "error" && (

                                    <p className="text-xs text-red-500">
                                        {img.error_message ||
                                            "Analysis failed"}
                                    </p>

                                )}

                            </div>

                        ))}

                    </div>

                </Section>

            )}


            {/* Report still loading / failed / genuinely missing */}

            {!report && !loading && linkedReportId && !reportError && (

                <div className="bg-white rounded-2xl border border-slate-200 p-8 space-y-3" role="status" aria-label="Loading AI report">
                    <div className="h-4 w-1/3 rounded bg-slate-100 animate-pulse" />
                    <div className="h-3 w-5/6 rounded bg-slate-100 animate-pulse" />
                    <div className="h-3 w-2/3 rounded bg-slate-100 animate-pulse" />
                </div>

            )}

            {!report && !loading && linkedReportId && reportError && (

                <div className="bg-white rounded-2xl border border-dashed border-red-200 p-8 text-center text-red-600">

                    The AI report couldn't be loaded. Refresh the page to try again.

                </div>

            )}

            {!report && !loading && !linkedReportId && (

                <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-gray-400">

                    No AI report linked to this appointment yet.

                </div>

            )}


            {/* Main actions stay one tap away once the header scrolls out of view */}

            {hasPrimaryActions && actionsOut && (
                <div
                    role="region"
                    aria-label="Case actions"
                    className="fixed z-30 left-3 right-3 sm:left-auto sm:right-6 bottom-[calc(5rem+env(safe-area-inset-bottom))] sm:bottom-6 flex items-center justify-end gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 shadow-lg"
                >
                    <span className="hidden md:block max-w-48 truncate px-2 text-sm font-semibold text-slate-700">
                        {patient?.name || "Patient"}
                    </span>
                    {renderPrimaryActions(true)}
                </div>
            )}

            {hasPrimaryActions && <div className="h-16" aria-hidden="true" />}


            {/* Query Panel */}

            {showQuery && (

                <QueryPanel
                    appointmentId={appointmentId}
                    queries={appt.queries || []}
                    readOnly={!canQuery}
                    token={token}
                    onClose={() => setShowQuery(false)}
                    onUnreadCleared={() =>
                        setHasUnread(false)
                    }
                    onDoctorMessageSent={(query) => {

                        setAppt((prev) => ({
                            ...prev,
                            queries: [
                                ...(prev?.queries || []),
                                query,
                            ],
                        }));

                    }}
                />

            )}


            {/* Prescription Modal */}

            {showPrescription && (
                <PrescriptionModal
                    appointmentId={appointmentId}
                    current={prescription}
                    token={token}
                    onClose={() => setShowPrescription(false)}
                    onSaved={setPrescription}
                />
            )}

            {/* Feedback Modal */}

            {showFeedback && (

                <FeedbackModal
                    appointmentId={appointmentId}
                    existingFeedback={appt.feedback}
                    token={token}
                    onClose={() => setShowFeedback(false)}
                    onSaved={(feedback) =>
                        setAppt((prev) => ({
                            ...prev,
                            feedback,
                        }))
                    }
                />

            )}


            {/* Visit History */}

            {showHistory && (

                <HistoryModal
                    patientId={patientId}
                    patientName={patient?.name}
                    doctorProfileId={profileId}
                    patientHistorySummary={report?.patient_history_summary || ""}
                    token={token}
                    onClose={() =>
                        setShowHistory(false)
                    }
                />

            )}

            {/* Interview transcript */}

            {showTranscript && (
                <TranscriptModal
                    sessionId={sessionId}
                    patientName={patient?.name}
                    token={token}
                    onClose={() => setShowTranscript(false)}
                />
            )}

        </div>

    );
}