// =============================================================================
// Backend/services/reportPdf/sessionReport.js — consultation report PDF
//
// Clinician copy: everything the system holds about the case — consultation
// details, patient background, the AI assessment, medication safety (incl. FDA
// label check), advice given to the patient, the doctor's own assessment, test
// results, scans with images, and the interview transcript.
//
// Patient copy: built only from reportService.toPatientView() (the same data
// the patient app receives) plus the patient's own scans, so clinical detail
// can't leak into it.
// =============================================================================
const { esc, para, formatDate, document, section, patientInfo } = require("./layout");

const PLAUSIBILITY = { likely: "Likely", possible: "Possible", unlikely: "Unlikely" };
const SCAN_LABEL   = { xray: "X-ray", ct_mri: "CT / MRI", pdf: "Lab / document" };
const SCAN_SOURCE  = { post_session: "Uploaded after the interview", chat: "Sent in consultation chat", standalone: "Uploaded by patient" };

// "InternalMed_Harrison" → "InternalMed Harrison"
function humanize(text) {
  return String(text ?? "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

function capitalise(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function list(items) {
  const clean = (items || []).map((x) => String(x ?? "").trim()).filter(Boolean);
  return clean.length ? clean.map(esc).join(", ") : `<span class="muted">None recorded</span>`;
}

function bullets(items) {
  const clean = (items || []).map((x) => String(x ?? "").trim()).filter(Boolean);
  return clean.length ? `<ul>${clean.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : "";
}

function badge(plausibility) {
  const key = PLAUSIBILITY[plausibility] ? plausibility : "possible";
  return `<span class="badge ${key}">${PLAUSIBILITY[key]}</span>`;
}

function flagBadge(flagged) {
  return flagged
    ? `<span class="badge warn">Abnormal finding flagged</span>`
    : `<span class="badge ok">No abnormality flagged</span>`;
}

function emergencyAlert(warning, audience) {
  if (!warning?.triggered) return "";
  const text = audience === "doctor"
    ? [warning.reason, warning.message].filter(Boolean).join(" — ")
    : warning.message;
  return `<div class="alert"><strong>${audience === "doctor" ? "Emergency red flag" : "Please seek urgent medical care"}</strong>${esc(text || "Symptoms reported may need urgent attention.")}</div>`;
}

// One scan: header, image (when available) beside its findings
function scanBlock({ record, image }) {
  const r = record.analysis_result || {};
  const title = `${SCAN_LABEL[record.upload_type] || record.upload_type}${r.modality ? ` (${r.modality})` : ""}`;
  const findings = (r.findings || []).filter(Boolean);
  const text = record.status === "complete"
    ? `${r.summary ? `<p>${esc(r.summary)}</p>` : ""}
       ${findings.length ? `<ul>${findings.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""}
       ${r.impression ? `<p><strong>Impression:</strong> ${esc(r.impression)}</p>` : ""}`
    : `<p class="muted">Analysis ${esc(record.status)}.</p>`;
  const meta = [formatDate(record.createdAt), SCAN_SOURCE[record.source], record.original_filename].filter(Boolean);
  return `<div class="scan">
    <div class="scan-head">
      <div><span class="scan-title">${esc(title)}</span><span class="muted"> · ${esc(meta.join(" · "))}</span></div>
      ${record.status === "complete" ? flagBadge(record.flagged_abnormal) : ""}
    </div>
    <div class="scan-body">${image ? `<img src="${image}" alt="">` : ""}<div class="scan-text">${text}</div></div>
  </div>`;
}

function scansSection(title, scans) {
  return section(title, (scans || []).map(scanBlock).join(""));
}

// ── Clinician copy ────────────────────────────────────────────────────────────

const TIMING = {
  after_meal: "After meals", before_meal: "Before meals", with_meal: "With meals",
  empty_stomach: "Empty stomach", bedtime: "At bedtime", as_needed: "When required",
};

function prescriptionSection(rx) {
  if (!rx) return "";
  return section(`Prescription issued (${rx.rx_number}${rx.version > 1 ? `, v${rx.version}` : ""})`, `
    ${rx.diagnosis ? `<p><strong>Diagnosis:</strong> ${esc(rx.diagnosis)}</p>` : ""}
    <table><thead><tr><th style="width:34%">Medicine</th><th style="width:13%">Dose</th><th style="width:16%">When</th><th style="width:12%">Duration</th><th>Instructions</th></tr></thead>
    <tbody>${(rx.items || []).map((i) => `<tr><td><strong>${esc(i.medicine)}${i.strength ? ` ${esc(i.strength)}` : ""}</strong>${i.form ? ` <span class="muted">${esc(i.form)}</span>` : ""}</td>
      <td>${esc(i.dose || "—")}</td><td>${esc(TIMING[i.timing] || "—")}</td><td>${esc(i.duration || "—")}</td><td>${esc(i.instructions || "")}</td></tr>`).join("")}</tbody></table>
    ${rx.advice ? `<p style="margin-top:6px"><strong>Advice:</strong> ${esc(rx.advice)}</p>` : ""}
    ${(rx.tests || []).length ? `<p><strong>Tests advised:</strong> ${esc(rx.tests.join(", "))}</p>` : ""}
    ${rx.follow_up_date ? `<p><strong>Follow-up:</strong> ${esc(formatDate(rx.follow_up_date))}</p>` : ""}
    <p class="muted">Issued ${esc(formatDate(rx.issued_at, { time: true }))}</p>`);
}

function doctorBody({ report, patient, appointment, scans, tests, transcript, prescription }) {
  const dr = report.doctor_report || {};
  const ps = report.patient_summary || {};
  const dx = report.interpreted_diagnoses || [];
  const ranking = [...(report.disease_ranking || [])].sort((a, b) => b.confidence - a.confidence).slice(0, 8);
  const flags = dr.medicationFlags || [];
  const fda = Object.values(report.openfda_results || {}).filter((v) => v && typeof v === "object");
  const feedback = appointment?.feedback || null;

  const entitiesByCategory = {};
  for (const e of report.entities || []) {
    if (!e?.keyword) continue;
    entitiesByCategory[e.category] = entitiesByCategory[e.category] || new Set();
    entitiesByCategory[e.category].add(e.keyword);
  }
  const interviewAllergies = [...(entitiesByCategory.allergy || [])];

  // Retrieved passages come from a handful of references; list each one once
  const sources = [...new Set((report.retrieved_chunks || [])
    .map((c) => humanize(c.title || c.source).replace(/\s\d+$/, ""))
    .filter((name) => name && !/^(none|null|undefined)$/i.test(name)))].slice(0, 10);

  const feedbackRows = feedback ? [
    ["Diagnosis", feedback.diagnosis],
    ["Notes", feedback.notes],
    ["Recommendation", feedback.recommendation],
    ["Prescription", typeof feedback.prescription === "string" ? feedback.prescription : (feedback.prescription ? JSON.stringify(feedback.prescription) : "")],
    ["Tests requested", (feedback.tests_requested || []).filter(Boolean).join(", ")],
    ["Referral", feedback.referral],
    ["Follow-up", feedback.follow_up_date ? formatDate(feedback.follow_up_date) : ""],
    ["Recorded", feedback.submitted_at ? formatDate(feedback.submitted_at, { time: true }) : ""],
  ].filter(([, v]) => v) : [];

  return [
    emergencyAlert(report.emergency_warning, "doctor"),

    section("Patient background", `<table class="kv"><tbody>
      <tr><td>Known conditions</td><td>${list(patient?.medical_conditions)}</td></tr>
      <tr><td>Allergies (profile)</td><td>${list(patient?.allergies)}</td></tr>
      ${interviewAllergies.length ? `<tr><td>Allergies (interview)</td><td>${list(interviewAllergies)}</td></tr>` : ""}
      <tr><td>Current medications</td><td>${list(patient?.current_medications)}</td></tr>
    </tbody></table>`),

    section("Presenting complaint", para(dr.patientComplaintSummary || ps.patientComplaintSummary)),

    section("Clinical findings from the interview", Object.keys(entitiesByCategory).length
      ? `<table><tbody>${Object.entries(entitiesByCategory).map(([cat, words]) =>
          `<tr><td style="width:22%"><strong>${esc(capitalise(humanize(cat)))}</strong></td><td class="chips">${[...words].map((w) => `<span>${esc(w)}</span>`).join("")}</td></tr>`).join("")}</tbody></table>`
      : ""),

    section("Differential diagnosis", dx.length ? `
      <table><thead><tr><th style="width:28%">Condition</th><th style="width:10%">ICD-10</th><th style="width:11%">Likelihood</th><th>Clinical reasoning</th></tr></thead>
      <tbody>${dx.map((d) => `<tr><td><strong>${esc(d.disease)}</strong></td><td>${esc(d.icdCode || "—")}</td><td>${badge(d.plausibility)}</td><td>${esc(d.clinicalReason || "—")}</td></tr>`).join("")}</tbody></table>` : ""),

    section("Model ranking (retrieval confidence)", ranking.length ? `
      <table><thead><tr><th>Condition</th><th style="width:18%">Confidence</th></tr></thead>
      <tbody>${ranking.map((r) => `<tr><td>${esc(r.disease)}</td><td>${esc(Math.round(r.confidence))}%</td></tr>`).join("")}</tbody></table>` : ""),

    section("Evidence summary", para(dr.ragSummary)),

    section("Medication safety", [
      flags.length ? `
        <table><thead><tr><th style="width:22%">Drug</th><th>Flag</th><th style="width:17%">Basis</th></tr></thead>
        <tbody>${flags.map((f) => `<tr><td><strong>${esc(f.drug)}</strong></td><td>${esc(f.flag)}</td>
          <td>${f.verified ? `<span class="badge ok">FDA drug label</span>` : `<span class="badge unlikely">AI knowledge</span>`}</td></tr>`).join("")}</tbody></table>`
        : `<p class="muted">No medication concerns were flagged.</p>`,
    ].join("")),

    section("FDA drug label check", fda.length ? `
        <table><thead><tr><th style="width:34%">Medicine reported</th><th style="width:22%">Generic name</th><th>Official label</th></tr></thead>
        <tbody>${fda.map((d) => `<tr><td>${esc(d.drug)}</td><td>${esc(d.generic_name && d.generic_name !== "unknown" ? d.generic_name : "—")}</td>
          <td>${d.label_found
            ? `<span class="badge ok">Found</span> <span class="muted">${esc(Object.keys(d.sections || {}).map(humanize).join(", "))}</span>`
            : `<span class="badge unlikely">Not found</span>`}</td></tr>`).join("")}</tbody></table>` : ""),

    section("Advice given to the patient", [
      ps.referralSpecialty ? `<p><strong>Referred to:</strong> ${esc(ps.referralSpecialty)}</p>` : "",
      bullets((ps.selfCareGuidance || []).map((g) => g.point)),
    ].join("")),

    section("Treating doctor's assessment", feedbackRows.length
      ? `<table class="kv"><tbody>${feedbackRows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v)}</td></tr>`).join("")}</tbody></table>`
      : (appointment ? `<p class="muted">The treating doctor hasn't recorded an assessment yet.</p>` : "")),

    prescriptionSection(prescription),

    section("Test results uploaded by the patient", tests?.length ? `
      <table><thead><tr><th style="width:30%">Test</th><th style="width:20%">Uploaded</th><th>File</th></tr></thead>
      <tbody>${tests.map((t) => `<tr><td><strong>${esc(t.test_name || "Test result")}</strong></td><td>${esc(formatDate(t.uploaded_at))}</td><td>${esc(t.original_filename || (t.file_type === "raw" ? "PDF document" : "Image"))}</td></tr>`).join("")}</tbody></table>
      ${tests.some((t) => t.image) ? `<div class="shots" style="margin-top:8px">${tests.filter((t) => t.image).map((t) =>
        `<figure><img src="${t.image}" alt=""><figcaption>${esc(t.test_name || t.original_filename || "Test result")}</figcaption></figure>`).join("")}</div>` : ""}` : ""),

    scansSection("Imaging and scans", scans),

    section("References consulted", sources.length ? bullets(sources) : ""),

    `<div class="signature"><div>Reviewing clinician</div><div>Signature</div><div>Date</div></div>`,

    transcript?.length ? `<section class="appendix"><h2>Appendix — Interview transcript</h2><div class="transcript">${
      transcript.map((t) => `
        <div class="turn"><div class="who patient">Patient</div>${para(t.patient_raw)}</div>
        ${t.assistant_message ? `<div class="turn"><div class="who ai">CureSense</div>${para(t.assistant_message)}</div>` : ""}`).join("")
    }</div></section>` : "",
  ].join("");
}

// ── Patient copy ──────────────────────────────────────────────────────────────

function patientBody({ report: view, scans }) {
  const ps = view.patient_summary || {};
  const dx = view.interpreted_diagnoses || [];
  const selfCare = (ps.selfCareGuidance || []).map((g) => g.point).filter(Boolean);
  const meds = (ps.medicationNotes || []).filter((m) => m.drug || m.note);

  return [
    emergencyAlert(view.emergency_warning, "patient"),
    section("Your symptoms", para(ps.patientComplaintSummary)),
    section("Conditions to discuss with your doctor", dx.length
      ? `<table><thead><tr><th style="width:32%">Condition</th><th style="width:13%">Likelihood</th><th>What this means</th></tr></thead>
         <tbody>${dx.map((d) => `<tr><td><strong>${esc(d.disease)}</strong></td><td>${badge(d.plausibility)}</td><td>${esc(d.patientNote || "—")}</td></tr>`).join("")}</tbody></table>`
      : ""),
    section("Recommended specialist", ps.referralSpecialty ? `<p><strong>${esc(ps.referralSpecialty)}</strong></p>` : ""),
    section("Looking after yourself", bullets(selfCare)),
    section("About your medicines", meds.length
      ? `<table><thead><tr><th style="width:25%">Medicine</th><th>Note</th></tr></thead>
         <tbody>${meds.map((m) => `<tr><td><strong>${esc(m.drug)}</strong></td><td>${esc(m.note)}</td></tr>`).join("")}</tbody></table>`
      : ""),
    section("What the medical guidance says", para(ps.researchSummary)),
    scansSection("Your scans", scans),
  ].join("");
}

// data: { report, audience, patient, doctorName, appointment, scans:[{record,image}], tests:[{...test, image}], transcript }
function buildSessionReportHtml(data) {
  const { report, audience, patient, doctorName, appointment } = data;
  const p = patientInfo(patient);
  const slot = appointment?.requested_slot;
  const appointmentText = appointment
    ? `${formatDate(slot?.date)}${slot?.start_time ? `, ${slot.start_time}–${slot.end_time}` : ""} · ${capitalise(humanize(appointment.status))}`
    : "Not booked";
  const info = audience === "doctor"
    ? [
        ["Patient", p.name],
        ["Age / Sex", p.ageSex],
        ["Contact", patient?.contact?.phone || patient?.contact?.email || "—"],
        ["Assessment date", formatDate(report.generated_at)],
        ["Consulting doctor", doctorName || "Not yet assigned"],
        ["Appointment", appointmentText],
      ]
    : [
        ["Patient", p.name],
        ["Age / Sex", p.ageSex],
        ["Patient ID", p.id],
        ["Assessment date", formatDate(report.generated_at)],
        ["Consulting doctor", doctorName || "Not yet assigned"],
        ["Prepared by", "CureSense AI interview"],
      ];

  return document({
    title:       audience === "doctor" ? "Clinical Consultation Report" : "Your Consultation Summary",
    audience,
    reportId:    report._id,
    generatedAt: report.generated_at,
    info,
    body: audience === "doctor" ? doctorBody(data) : patientBody(data),
    disclaimer: audience === "doctor"
      ? "This report combines an AI-assisted interview, clinical-guideline retrieval, AI image analysis and the treating doctor's own notes. The AI content is decision support only and does not constitute a diagnosis. All findings must be reviewed and confirmed by a licensed clinician."
      : "This summary was produced by CureSense's AI assistant from the answers you gave. It is not a diagnosis and does not replace a doctor. If your symptoms get worse, or you have chest pain, difficulty breathing, fainting or heavy bleeding, seek emergency care immediately.",
  });
}

module.exports = { buildSessionReportHtml };
