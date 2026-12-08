import { useState } from "react";
import { X, Pill, Plus, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import { api } from "../../utils/api";

const FORMS = ["Tablet", "Capsule", "Syrup", "Suspension", "Injection", "Drops", "Cream", "Ointment", "Gel", "Inhaler", "Sachet", "Spray"];
const DOSE_PRESETS = ["1+0+1", "1+1+1", "1+0+0", "0+0+1", "1+1+1+1"];
const TIMINGS = [
    ["", "—"],
    ["after_meal", "After meals"],
    ["before_meal", "Before meals"],
    ["with_meal", "With meals"],
    ["empty_stomach", "Empty stomach"],
    ["bedtime", "At bedtime"],
    ["as_needed", "When required"],
];

const emptyItem = () => ({ medicine: "", strength: "", form: "", dose: "", timing: "after_meal", duration: "", instructions: "" });

const input = "w-full border border-gray-300 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500";
const label = "block text-xs font-semibold text-slate-600 mb-1";

function today() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// Write a prescription, or a new version of the current one. Saving never edits
// an issued prescription in place — the backend keeps the previous version.
export default function PrescriptionModal({ appointmentId, current, token, onClose, onSaved }) {
    const [noPrescription, setNoPrescription] = useState(current?.no_prescription || false);
    const [diagnosis, setDiagnosis] = useState(current?.diagnosis || "");
    const [items, setItems]         = useState(current?.items?.length ? current.items.map((i) => ({ ...emptyItem(), ...i })) : [emptyItem()]);
    const [advice, setAdvice]       = useState(current?.advice || "");
    const [tests, setTests]         = useState(current?.tests || []);
    const [testInput, setTestInput] = useState("");
    const [followUp, setFollowUp]   = useState(current?.follow_up_date ? current.follow_up_date.slice(0, 10) : "");
    const [saving, setSaving]       = useState(false);

    const update = (index, field, value) =>
        setItems((prev) => prev.map((item, i) => (i === index ? { ...item, [field]: value } : item)));

    function addTest() {
        const t = testInput.trim();
        if (t && !tests.includes(t)) setTests((prev) => [...prev, t]);
        setTestInput("");
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (noPrescription) {
            setSaving(true);
            try {
                const res = await api.post(`/api/appointments/${appointmentId}/prescription`, {
                    no_prescription: true,
                    diagnosis: diagnosis.trim(),
                    advice: advice.trim(),
                }, token);
                toast.success("Saved — no prescription for this case");
                onSaved?.(res.prescription);
                onClose();
            } catch (err) {
                toast.error(err.message || "Could not save");
            } finally {
                setSaving(false);
            }
            return;
        }
        const filled = items.filter((i) => i.medicine.trim());
        if (!filled.length) return toast.error("Add at least one medicine");
        setSaving(true);
        try {
            const res = await api.post(`/api/appointments/${appointmentId}/prescription`, {
                diagnosis: diagnosis.trim(),
                items: filled,
                advice: advice.trim(),
                tests,
                follow_up_date: followUp || null,
            }, token);
            toast.success(current ? `Prescription updated (version ${res.prescription.version})` : "Prescription issued");
            onSaved?.(res.prescription);
            onClose();
        } catch (err) {
            toast.error(err.message || "Could not save the prescription");
        } finally {
            setSaving(false);
        }
    }

    return (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl w-full max-w-4xl shadow-xl max-h-[92vh] overflow-y-auto">
                <div className="flex items-center justify-between p-6 border-b border-slate-200">
                    <div>
                        <div className="flex items-center gap-2">
                            <Pill size={20} className="text-blue-600" />
                            <h2 className="text-xl font-bold text-slate-800">
                                {current ? `Update prescription (currently v${current.version})` : "Write prescription"}
                            </h2>
                        </div>
                        {current && (
                            <p className="text-xs text-gray-500 mt-1">
                                Saving issues version {current.version + 1}. The patient keeps access to the earlier version, marked as replaced.
                            </p>
                        )}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100 text-gray-400 hover:text-gray-600">
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-6 space-y-6">

                    {/* No-prescription toggle */}
                    <label className="flex items-center gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer select-none hover:bg-slate-100 transition">
                        <input
                            type="checkbox"
                            checked={noPrescription}
                            onChange={(e) => setNoPrescription(e.target.checked)}
                            className="w-4 h-4 accent-blue-600 cursor-pointer"
                        />
                        <span className="text-sm font-semibold text-slate-700">No prescription for this case</span>
                        {noPrescription && (
                            <span className="ml-auto text-xs text-slate-500">You can still add a diagnosis note and advice below.</span>
                        )}
                    </label>

                    <div>
                        <label className={label} htmlFor="rx-diagnosis">Diagnosis</label>
                        <input id="rx-diagnosis" value={diagnosis} onChange={(e) => setDiagnosis(e.target.value)} maxLength={300}
                            placeholder="e.g. Lumbar muscle strain" className={input} />
                    </div>

                    {!noPrescription && (
                    <div>
                        <div className="flex items-center justify-between mb-2">
                            <h3 className="text-sm font-bold text-slate-800">Medicines</h3>
                            <span className="text-xs text-gray-400">Dose format: morning + afternoon + night (1+0+1)</span>
                        </div>

                        <datalist id="rx-forms">{FORMS.map((f) => <option key={f} value={f} />)}</datalist>

                        <div className="space-y-3">
                            {items.map((item, i) => (
                                <div key={i} className="border border-slate-200 rounded-xl p-4 bg-slate-50">
                                    <div className="flex items-center justify-between mb-3">
                                        <span className="text-xs font-bold text-blue-700">Medicine {i + 1}</span>
                                        {items.length > 1 && (
                                            <button type="button" onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))}
                                                className="text-xs text-red-600 hover:text-red-800 flex items-center gap-1">
                                                <Trash2 size={13} /> Remove
                                            </button>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                                        <div className="md:col-span-3">
                                            <label className={label}>Medicine name *</label>
                                            <input value={item.medicine} onChange={(e) => update(i, "medicine", e.target.value)} maxLength={100}
                                                placeholder="e.g. Naproxen" className={input} />
                                        </div>
                                        <div className="md:col-span-1">
                                            <label className={label}>Strength</label>
                                            <input value={item.strength} onChange={(e) => update(i, "strength", e.target.value)} maxLength={40}
                                                placeholder="250 mg" className={input} />
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className={label}>Form</label>
                                            <input list="rx-forms" value={item.form} onChange={(e) => update(i, "form", e.target.value)} maxLength={30}
                                                placeholder="Tablet" className={input} />
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className={label}>Dose</label>
                                            <input value={item.dose} onChange={(e) => update(i, "dose", e.target.value)} maxLength={30}
                                                placeholder="1+0+1" className={input} />
                                            <div className="flex flex-wrap gap-1 mt-1">
                                                {DOSE_PRESETS.map((d) => (
                                                    <button key={d} type="button" onClick={() => update(i, "dose", d)}
                                                        className={`text-[11px] px-2 py-0.5 rounded-md border ${item.dose === d ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-600 border-slate-200 hover:border-blue-300"}`}>
                                                        {d}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className={label}>When</label>
                                            <select value={item.timing} onChange={(e) => update(i, "timing", e.target.value)} className={input}>
                                                {TIMINGS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                                            </select>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className={label}>Duration</label>
                                            <input value={item.duration} onChange={(e) => update(i, "duration", e.target.value)} maxLength={30}
                                                placeholder="5 days" className={input} />
                                        </div>
                                        <div className="md:col-span-6">
                                            <label className={label}>Instructions</label>
                                            <input value={item.instructions} onChange={(e) => update(i, "instructions", e.target.value)} maxLength={200}
                                                placeholder="e.g. Stop if stomach pain occurs" className={input} />
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>

                        {items.length < 20 && (
                            <button type="button" onClick={() => setItems((prev) => [...prev, emptyItem()])}
                                className="mt-3 flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900">
                                <Plus size={16} /> Add medicine
                            </button>
                        )}
                    </div>
                    )}

                    <div>
                        <label className={label} htmlFor="rx-advice">Advice</label>
                        <textarea id="rx-advice" value={advice} onChange={(e) => setAdvice(e.target.value)} rows={3} maxLength={2000}
                            placeholder="Lifestyle advice, warnings, what to do if symptoms worsen…" className={`${input} resize-none`} />
                    </div>

                    {!noPrescription && <div className="grid md:grid-cols-2 gap-6">
                        <div>
                            <label className={label}>Tests advised</label>
                            <div className="flex gap-2">
                                <input value={testInput} onChange={(e) => setTestInput(e.target.value)} maxLength={100}
                                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTest(); } }}
                                    placeholder="e.g. X-ray lumbar spine" className={input} />
                                <button type="button" onClick={addTest} aria-label="Add test"
                                    className="px-3 rounded-lg bg-blue-50 text-blue-600 hover:bg-blue-100"><Plus size={16} /></button>
                            </div>
                            {tests.length > 0 && (
                                <div className="flex flex-wrap gap-2 mt-2">
                                    {tests.map((t) => (
                                        <span key={t} className="flex items-center gap-1.5 bg-blue-50 text-blue-700 border border-blue-100 px-2.5 py-1 rounded-lg text-xs font-medium">
                                            {t}
                                            <button type="button" onClick={() => setTests((prev) => prev.filter((x) => x !== t))} aria-label={`Remove ${t}`}>
                                                <Trash2 size={12} />
                                            </button>
                                        </span>
                                    ))}
                                </div>
                            )}
                        </div>
                        <div>
                            <label className={label} htmlFor="rx-followup">Follow-up date</label>
                            <input id="rx-followup" type="date" min={today()} value={followUp} onChange={(e) => setFollowUp(e.target.value)} className={input} />
                        </div>
                    </div>}

                    <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
                        <button type="button" onClick={onClose} className="px-5 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-sm font-medium hover:bg-slate-50">
                            Cancel
                        </button>
                        <button type="submit" disabled={saving}
                            className="px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition">
                            {saving
                                ? "Saving…"
                                : noPrescription
                                ? "Confirm — no prescription"
                                : current
                                ? `Issue version ${current.version + 1}`
                                : "Issue prescription"}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
