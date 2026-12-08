import { useEffect, useState } from "react";
import { useSelector } from "react-redux";
// Redux fake-data usage commented out — component now uses the real API.
// import { useDispatch } from "react-redux";

import { selectToken } from "../../features/auth/authSlice";
import { api } from "../../utils/api";

const DEFAULTS = {
    systemName: "CureSense", supportEmail: "", supportPhone: "",
    aiConfidence: 85, aiDiagnosis: true, imageAnalysis: true,
    sessionTimeout: 30, twoFactorAuth: false,
    doctorApprovalEmails: true, patientRegistrationEmails: true, systemAlerts: true,
};

export default function Settings() {
    const token = useSelector(selectToken);

    const [formData, setFormData] = useState(DEFAULTS);
    const [loading,  setLoading]  = useState(true);
    const [saving,   setSaving]   = useState(false);
    const [msg,      setMsg]      = useState(null);

    useEffect(() => {
        if (!token) return;
        api.get("/api/auth/settings", token)
            .then(data => setFormData(data))
            .catch(() => {})
            .finally(() => setLoading(false));
    }, [token]);

    const handleChange = (e) => {
        const { name, value, type, checked } = e.target;
        setFormData((prev) => ({
            ...prev,
            [name]: type === "checkbox" ? checked : value,
        }));
    };

    const handleSave = async () => {
        setSaving(true);
        setMsg(null);
        try {
            const updated = await api.patch("/api/auth/settings", formData, token);
            setFormData(updated);
            setMsg({ ok: true, text: "Settings saved." });
        } catch (err) {
            setMsg({ ok: false, text: err.message });
        } finally {
            setSaving(false);
        }
    };

    if (loading) return <div className="p-8 text-gray-400">Loading settings…</div>;

    return (

        <div className="space-y-8">

            {/* Heading */}

            <div>

                <h1 className="text-2xl font-bold text-slate-800 tracking-tight">
                    System Settings
                </h1>

                <p className="text-slate-500 mt-1">
                    Configure system, AI and notification settings.
                </p>

            </div>

            {/* General Information */}

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">

                <h2 className="text-2xl font-bold text-slate-800 mb-6">
                    General Information
                </h2>

                <div className="grid grid-cols-2 gap-6">

                    <div>

                        <label className="block mb-2 font-medium">
                            System Name
                        </label>

                        <input
                            type="text"
                            name="systemName"
                            value={formData.systemName}
                            onChange={handleChange}
                            className="w-full border rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-[#264296]"
                        />

                    </div>

                    <div>

                        <label className="block mb-2 font-medium">
                            Support Email
                        </label>

                        <input
                            type="email"
                            name="supportEmail"
                            value={formData.supportEmail}
                            onChange={handleChange}
                            className="w-full border rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-[#264296]"
                        />

                    </div>

                    <div>

                        <label className="block mb-2 font-medium">
                            Support Phone
                        </label>

                        <input
                            type="text"
                            name="supportPhone"
                            value={formData.supportPhone}
                            onChange={handleChange}
                            className="w-full border rounded-xl px-4 py-3 outline-none focus:ring-2 focus:ring-[#264296]"
                        />

                    </div>

                </div>

            </div>

            {/* Payments — card only */}

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">

                <h2 className="text-2xl font-bold text-slate-800">
                    Payments
                </h2>
                <p className="text-gray-500 text-sm mt-1 mb-6">
                    Patients pay consultation fees by card (Visa or Mastercard) into the CureSense account,
                    never directly to the doctor. You verify each payment by approving the appointment.
                </p>

                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3">
                    Card payments are running in <strong>sandbox (test) mode</strong>: only test cards such as
                    4242 4242 4242 4242 are accepted and no real money moves. Connect a payment gateway
                    with merchant keys to take real card payments.
                </p>

            </div>

                        {/* AI Configuration */}

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 opacity-60">

                <div className="flex items-center gap-3 mb-2">
                    <h2 className="text-2xl font-bold text-slate-800">
                        AI Configuration
                    </h2>
                    <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-3 py-1">
                        Not yet enforced
                    </span>
                </div>
                <p className="text-sm text-slate-400 mb-6">
                    These values are stored but not currently read by the AI service. They will take effect once AI enforcement is wired up.
                </p>

                <div className="grid grid-cols-2 gap-6">

                    <div>

                        <label className="block mb-2 font-medium text-slate-400">
                            AI Confidence Threshold (%)
                        </label>

                        <input
                            type="number"
                            name="aiConfidence"
                            value={formData.aiConfidence}
                            onChange={handleChange}
                            disabled
                            className="w-full border rounded-xl px-4 py-3 outline-none bg-slate-50 text-slate-400 cursor-not-allowed"
                        />

                    </div>

                    <div className="flex items-center gap-3 mt-8">

                        <input
                            type="checkbox"
                            name="aiDiagnosis"
                            checked={formData.aiDiagnosis}
                            onChange={handleChange}
                            disabled
                        />

                        <label className="text-slate-400">
                            Enable AI Diagnosis
                        </label>

                    </div>

                    <div className="flex items-center gap-3">

                        <input
                            type="checkbox"
                            name="imageAnalysis"
                            checked={formData.imageAnalysis}
                            onChange={handleChange}
                            disabled
                        />

                        <label className="text-slate-400">
                            Enable Image Analysis
                        </label>

                    </div>

                </div>

            </div>

            {/* Security */}

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8 opacity-60">

                <div className="flex items-center gap-3 mb-2">
                    <h2 className="text-2xl font-bold text-slate-800">
                        Security
                    </h2>
                    <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-3 py-1">
                        Not yet enforced
                    </span>
                </div>
                <p className="text-sm text-slate-400 mb-6">
                    Session timeout and two-factor authentication are stored but not currently enforced. They will take effect once the security layer is implemented.
                </p>

                <div className="grid grid-cols-2 gap-6">

                    <div>

                        <label className="block mb-2 font-medium text-slate-400">
                            Session Timeout (Minutes)
                        </label>

                        <input
                            type="number"
                            name="sessionTimeout"
                            value={formData.sessionTimeout}
                            onChange={handleChange}
                            disabled
                            className="w-full border rounded-xl px-4 py-3 outline-none bg-slate-50 text-slate-400 cursor-not-allowed"
                        />

                    </div>

                    <div className="flex items-center gap-3 mt-8">

                        <input
                            type="checkbox"
                            name="twoFactorAuth"
                            checked={formData.twoFactorAuth}
                            onChange={handleChange}
                            disabled
                        />

                        <label className="text-slate-400">
                            Enable Two-Factor Authentication
                        </label>

                    </div>

                </div>

            </div>

            {/* Notifications */}

            <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-8">

                <h2 className="text-2xl font-bold text-slate-800 mb-6">
                    Notifications
                </h2>

                <div className="space-y-5">

                    <div className="flex items-start gap-3">
                        <input
                            type="checkbox"
                            name="doctorApprovalEmails"
                            checked={formData.doctorApprovalEmails}
                            onChange={handleChange}
                            className="mt-1"
                        />
                        <div>
                            <label className="font-medium text-slate-800">Doctor Approval Emails</label>
                            <p className="text-sm text-slate-500 mt-0.5">
                                Send emails to doctors when their account is submitted for review, approved, or rejected.
                            </p>
                        </div>
                    </div>

                    <div className="flex items-start gap-3">
                        <input
                            type="checkbox"
                            name="patientRegistrationEmails"
                            checked={formData.patientRegistrationEmails}
                            onChange={handleChange}
                            className="mt-1"
                            disabled
                        />
                        <div>
                            <label className="font-medium text-slate-400">Patient Registration Emails</label>
                            <p className="text-sm text-slate-400 mt-0.5">
                                Welcome email to new patients after registration. <span className="italic">Not yet active.</span>
                            </p>
                        </div>
                    </div>

                    <div className="flex items-start gap-3">
                        <input
                            type="checkbox"
                            name="systemAlerts"
                            checked={formData.systemAlerts}
                            onChange={handleChange}
                            className="mt-1"
                        />
                        <div>
                            <label className="font-medium text-slate-800">System Alerts</label>
                            <p className="text-sm text-slate-500 mt-0.5">
                                Send email alerts to admin accounts for payment events and other system activity.
                            </p>
                        </div>
                    </div>

                </div>

            </div>

            {msg && (
                <div className={`px-5 py-3 rounded-xl text-sm font-medium ${msg.ok ? "bg-green-50 border border-green-200 text-green-700" : "bg-red-50 border border-red-200 text-red-700"}`}>
                    {msg.text}
                </div>
            )}

            {/* Save Button */}

            <div className="flex justify-end">

                <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="bg-[#264296] hover:bg-[#1f3678] disabled:opacity-50 text-white px-8 py-3 rounded-xl font-semibold transition"
                >
                    {saving ? "Saving…" : "Save Changes"}
                </button>

            </div>

        </div>

    );

}