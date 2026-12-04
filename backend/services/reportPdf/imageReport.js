// =============================================================================
// Backend/services/reportPdf/imageReport.js — imaging / document analysis PDF
// =============================================================================
const { esc, para, formatDate, document, section, patientInfo } = require("./layout");

const STUDY = { xray: "X-ray", ct_mri: "CT / MRI", pdf: "Lab report / document" };
const MODEL = { "medgemma-1.5-4b": "MedGemma 1.5 (4B) medical imaging model", gpt: "GPT document analysis" };

// Correlation with the session report is free-form AI output: show text fields in order
function correlationHtml(correlation) {
  if (!correlation) return "";
  if (typeof correlation === "string") return para(correlation);
  return Object.entries(correlation)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .map(([k, v]) => {
      const label = k.replace(/_/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2");
      const value = Array.isArray(v)
        ? `<ul>${v.map((x) => `<li>${esc(typeof x === "object" ? JSON.stringify(x) : x)}</li>`).join("")}</ul>`
        : para(typeof v === "object" ? JSON.stringify(v) : String(v));
      return `<p><strong>${esc(label[0].toUpperCase() + label.slice(1))}</strong></p>${value}`;
    }).join("");
}

// imageDataUri: the stored image (X-ray, or CT/MRI 4-slice montage) or null
function buildImageReportHtml({ record, patient, imageDataUri, imageCaption }) {
  const r = record.analysis_result || {};
  const findings = (r.findings || []).filter(Boolean);
  const p = patientInfo(patient);
  const study = r.modality ? `${r.modality} scan` : (STUDY[record.upload_type] || record.upload_type);

  const result = record.flagged_abnormal
    ? `<div class="alert"><strong>Abnormal finding flagged</strong>The AI analysis flagged a possible abnormality. Please have this study reviewed by a doctor.</div>`
    : "";

  return document({
    title:       record.upload_type === "pdf" ? "Document Analysis Report" : "Imaging Analysis Report",
    reportId:    record._id,
    generatedAt: record.updatedAt || record.createdAt,
    info: [
      ["Patient", p.name],
      ["Age / Sex", p.ageSex],
      ["Patient ID", p.id],
      ["Study", study],
      ["Uploaded", formatDate(record.createdAt, { time: true })],
      ["File", record.original_filename || "—"],
    ],
    body: [
      result,
      imageDataUri
        ? `<div class="figure"><img src="${imageDataUri}" alt=""><div class="caption">${esc(imageCaption)}</div></div>`
        : "",
      section("Summary", para(r.summary)),
      section("Findings", findings.length ? `<ul>${findings.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>` : ""),
      section("Impression", r.impression ? `<p><strong>${esc(r.impression)}</strong></p>` : ""),
      section("Correlation with your consultation report", correlationHtml(record.clinical_correlation)),
      section("Analysis details", `<table class="keep"><tbody>
        <tr><td style="width:30%"><strong>Result</strong></td><td>${record.flagged_abnormal
          ? `<span class="badge warn">Abnormal finding flagged</span>` : `<span class="badge ok">No abnormality flagged</span>`}</td></tr>
        <tr><td><strong>Analysed by</strong></td><td>${esc(MODEL[record.model_used] || record.model_used || "—")}</td></tr>
        <tr><td><strong>Analysis completed</strong></td><td>${esc(formatDate(record.updatedAt, { time: true }))}</td></tr>
      </tbody></table>`),
    ].join(""),
    disclaimer: "This analysis was produced by an AI model and has not been reviewed by a radiologist. It is not a diagnosis and must not be used on its own to make treatment decisions. Please discuss these results with a licensed doctor.",
  });
}

module.exports = { buildImageReportHtml };
