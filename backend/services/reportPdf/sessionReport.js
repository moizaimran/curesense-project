// =============================================================================
// Backend/services/reportPdf/sessionReport.js — interview session report PDF
//
// Two versions. The clinician copy uses the full report; the patient copy is
// built only from reportService.toPatientView(), the same data the patient app
// receives, so clinical detail can't leak into it.
// =============================================================================
const { esc, para, formatDate, document, section, patientInfo } = require("./layout");

const PLAUSIBILITY = { likely: "Likely", possible: "Possible", unlikely: "Unlikely" };
const SCAN_LABEL   = { xray: "X-ray", ct_mri: "CT / MRI", pdf: "Lab / document" };

// "InternalMed_Harrison" → "InternalMed Harrison"
function humanize(text) {
  return String(text ?? "").replace(/_/g, " ").replace(/\s+/g, " ").trim();
}

function capitalise(text) {
  return text ? text[0].toUpperCase() + text.slice(1) : text;
}

function badge(plausibility) {
  const key = PLAUSIBILITY[plausibility] ? plausibility : "possible";
  return `<span class="badge ${key}">${PLAUSIBILITY[key]}</span>`;
}

function emergencyAlert(warning, audience) {
  if (!warning?.triggered) return "";
  const text = audience === "doctor"
    ? [warning.reason, warning.message].filter(Boolean).join(" — ")
    : warning.message;
  return `<div class="alert"><strong>${audience === "doctor" ? "Emergency red flag" : "Please seek urgent medical care"}</strong>${esc(text || "Symptoms reported may need urgent attention.")}</div>`;
}

function scansTable(scans) {
  if (!scans?.length) return "";
  const rows = scans.map((s) => {
    const r = s.analysis_result || {};
    const status = s.flagged_abnormal
      ? `<span class="badge warn">Abnormal finding flagged</span>`
      : `<span class="badge ok">No abnormality flagged</span>`;
    const note = r.impression || r.summary;
    return `<tr><td>${esc(SCAN_LABEL[s.upload_type] || s.upload_type)}</td><td>${esc(formatDate(s.createdAt))}</td>
            <td>${s.status === "complete" ? status : `<span class="muted">${esc(s.status)}</span>`}</td><td>${esc(note || "—")}</td></tr>`;
  }).join("");
  return `<table><thead><tr><th style="width:14%">Type</th><th style="width:14%">Date</th><th style="width:22%">Result</th><th>Impression</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function doctorBody(report, scans) {
  const dr = report.doctor_report || {};
  const dx = report.interpreted_diagnoses || [];
  const ranking = [...(report.disease_ranking || [])].sort((a, b) => b.confidence - a.confidence).slice(0, 8);
  const flags = dr.medicationFlags || [];

  const entitiesByCategory = {};
  for (const e of report.entities || []) {
    (entitiesByCategory[e.category] ??= new Set()).add(e.keyword);
  }

  // Retrieved passages come from a handful of references; list each one once
  const sources = [...new Set((report.retrieved_chunks || [])
    .map((c) => humanize(c.title || c.source).replace(/\s\d+$/, ""))
    .filter(Boolean))].slice(0, 10);

  return [
    emergencyAlert(report.emergency_warning, "doctor"),
    section("Presenting complaint", para(dr.patientComplaintSummary)),
    section("Differential diagnosis", dx.length ? `
      <table><thead><tr><th style="width:30%">Condition</th><th style="width:11%">ICD-10</th><th style="width:12%">Likelihood</th><th>Clinical reasoning</th></tr></thead>
      <tbody>${dx.map((d) => `<tr><td><strong>${esc(d.disease)}</strong></td><td>${esc(d.icdCode || "—")}</td><td>${badge(d.plausibility)}</td><td>${esc(d.clinicalReason || "—")}</td></tr>`).join("")}</tbody></table>` : ""),
    section("Model ranking (retrieval confidence)", ranking.length ? `
      <table><thead><tr><th>Condition</th><th style="width:18%">Confidence</th></tr></thead>
      <tbody>${ranking.map((r) => `<tr><td>${esc(r.disease)}</td><td>${esc(Math.round(r.confidence))}%</td></tr>`).join("")}</tbody></table>` : ""),
    section("Evidence summary", para(dr.ragSummary)),
    section("Medication review", flags.length ? `
      <table><thead><tr><th style="width:22%">Drug</th><th>Flag</th><th style="width:17%">Basis</th></tr></thead>
      <tbody>${flags.map((f) => `<tr><td><strong>${esc(f.drug)}</strong></td><td>${esc(f.flag)}</td>
        <td>${f.verified ? `<span class="badge ok">FDA drug label</span>` : `<span class="badge unlikely">AI knowledge</span>`}</td></tr>`).join("")}</tbody></table>` : ""),
    section("Clinical findings extracted", Object.keys(entitiesByCategory).length
      ? `<table><tbody>${Object.entries(entitiesByCategory).map(([cat, words]) =>
          `<tr><td style="width:22%"><strong>${esc(capitalise(humanize(cat)))}</strong></td><td class="chips">${[...words].map((w) => `<span>${esc(w)}</span>`).join("")}</td></tr>`).join("")}</tbody></table>`
      : ""),
    section("Linked scans", scansTable(scans)),
    section("References consulted", sources.length
      ? `<ul>${sources.map((name) => `<li>${esc(name)}</li>`).join("")}</ul>`
      : ""),
    `<div class="signature"><div>Reviewing clinician</div><div>Signature</div><div>Date</div></div>`,
  ].join("");
}

function patientBody(view, scans) {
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
    section("Looking after yourself", selfCare.length ? `<ul>${selfCare.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : ""),
    section("About your medicines", meds.length
      ? `<table><thead><tr><th style="width:25%">Medicine</th><th>Note</th></tr></thead>
         <tbody>${meds.map((m) => `<tr><td><strong>${esc(m.drug)}</strong></td><td>${esc(m.note)}</td></tr>`).join("")}</tbody></table>`
      : ""),
    section("What the medical guidance says", para(ps.researchSummary)),
    section("Your scans", scansTable(scans)),
  ].join("");
}

// report: full report (plain object) for the doctor copy, or the patient view for the patient copy
function buildSessionReportHtml({ report, audience, patient, doctorName, scans }) {
  const p = patientInfo(patient);
  return document({
    title:       "Consultation Summary Report",
    audience,
    reportId:    report._id,
    generatedAt: report.generated_at,
    info: [
      ["Patient", p.name],
      ["Age / Sex", p.ageSex],
      ["Patient ID", p.id],
      ["Assessment date", formatDate(report.generated_at)],
      ["Consulting doctor", doctorName || "Not yet assigned"],
      ["Prepared by", "CureSense AI interview"],
    ],
    body: audience === "doctor" ? doctorBody(report, scans) : patientBody(report, scans),
    disclaimer: audience === "doctor"
      ? "This report was generated by an AI-assisted interview and clinical-guideline retrieval system. It is decision support only and does not constitute a diagnosis. All findings must be reviewed and confirmed by a licensed clinician."
      : "This summary was produced by CureSense's AI assistant from the answers you gave. It is not a diagnosis and does not replace a doctor. If your symptoms get worse, or you have chest pain, difficulty breathing, fainting or heavy bleeding, seek emergency care immediately.",
  });
}

module.exports = { buildSessionReportHtml };
