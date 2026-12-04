// =============================================================================
// Backend/services/reportPdf/layout.js — shared look of every CureSense PDF
//
// All text passes through esc(): report content comes from patients and the AI,
// so it must never be interpreted as HTML.
// =============================================================================

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Paragraph text with line breaks kept
function para(text) {
  const clean = String(text ?? "").trim();
  if (!clean) return "";
  return clean.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
}

function formatDate(date, { time = false } = {}) {
  if (!date) return "—";
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    timeZone: "Asia/Karachi", day: "2-digit", month: "short", year: "numeric",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : {}),
  }) + (time ? " PKT" : "");
}

function ageFrom(dob) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) age -= 1;
  return age >= 0 ? age : null;
}

function shortId(id) {
  return String(id ?? "").slice(-8).toUpperCase();
}

const LOGO = `
<svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
  <rect width="24" height="24" rx="6" fill="#1d4ed8"/>
  <path d="M4 12.5h3.2l1.6-3.6 2.6 7.2 2-5.1 1.3 1.5H20" fill="none" stroke="#fff" stroke-width="1.8"
        stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const CSS = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #0f172a;
         font-size: 10.5px; line-height: 1.5; -webkit-print-color-adjust: exact; }
  header { display: flex; justify-content: space-between; align-items: flex-start;
           border-bottom: 2px solid #1d4ed8; padding-bottom: 10px; margin-bottom: 14px; }
  .brand { display: flex; gap: 10px; align-items: center; }
  .brand-name { font-size: 18px; font-weight: 800; letter-spacing: -0.3px; color: #1e3a8a; }
  .brand-tag { font-size: 9px; color: #64748b; }
  .doc-title { text-align: right; }
  .doc-title h1 { margin: 0; font-size: 15px; color: #0f172a; }
  .doc-title .audience { display: inline-block; margin-top: 3px; padding: 2px 8px; border-radius: 10px;
                         font-size: 8.5px; font-weight: 700; letter-spacing: 0.4px; text-transform: uppercase; }
  .audience.doctor  { background: #e0e7ff; color: #3730a3; }
  .audience.patient { background: #dcfce7; color: #166534; }
  .meta { font-size: 9px; color: #475569; margin-top: 4px; }
  .info { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px 16px; background: #f8fafc;
          border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 14px; }
  .info .label { font-size: 8px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; }
  .info .value { font-size: 10.5px; font-weight: 600; }
  section { margin-bottom: 14px; }
  h2 { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.6px; color: #1e3a8a; margin: 0 0 6px;
       padding-bottom: 3px; border-bottom: 1px solid #e2e8f0; break-after: avoid; }
  thead { display: table-header-group; }
  .signature, .disclaimer, .figure, table.keep, .scan { break-inside: avoid; }
  .scan { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; }
  .scan-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 6px; }
  .scan-title { font-weight: 700; font-size: 10.5px; }
  .scan-body { display: flex; gap: 12px; align-items: flex-start; }
  .scan-body img { width: 42%; max-height: 260px; object-fit: contain; border: 1px solid #cbd5e1;
                   border-radius: 6px; background: #0f172a; }
  .scan-text { flex: 1; }
  .scan-text p, .scan-text li { font-size: 9.8px; }
  .kv td:first-child { width: 26%; font-weight: 700; color: #334155; }
  .transcript .turn { margin-bottom: 7px; break-inside: avoid; }
  .transcript .who { font-size: 8.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.4px; }
  .transcript .patient { color: #1d4ed8; }
  .transcript .ai { color: #64748b; }
  .appendix { break-before: page; }
  .shots { display: flex; flex-wrap: wrap; gap: 10px; }
  .shots figure { margin: 0; width: calc(50% - 5px); break-inside: avoid; }
  .shots img { width: 100%; max-height: 240px; object-fit: contain; border: 1px solid #cbd5e1; border-radius: 6px; }
  .shots figcaption { font-size: 8.5px; color: #64748b; margin-top: 2px; }
  p { margin: 0 0 6px; }
  table { width: 100%; border-collapse: collapse; font-size: 9.8px; }
  th { text-align: left; background: #f1f5f9; color: #334155; font-weight: 700; padding: 5px 6px;
       border-bottom: 1px solid #cbd5e1; }
  td { padding: 5px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tr { break-inside: avoid; }
  ul { margin: 0; padding-left: 16px; }
  li { margin-bottom: 3px; }
  .badge { display: inline-block; padding: 1px 7px; border-radius: 9px; font-size: 8.5px; font-weight: 700; white-space: nowrap; }
  .likely   { background: #fee2e2; color: #991b1b; }
  .possible { background: #fef3c7; color: #92400e; }
  .unlikely { background: #e2e8f0; color: #475569; }
  .ok       { background: #dcfce7; color: #166534; }
  .warn     { background: #fee2e2; color: #991b1b; }
  .muted    { color: #64748b; }
  .alert { border: 1.5px solid #dc2626; background: #fef2f2; color: #7f1d1d; border-radius: 8px;
           padding: 9px 12px; margin-bottom: 14px; }
  .alert strong { display: block; font-size: 11px; margin-bottom: 2px; }
  .chips span { display: inline-block; background: #eef2ff; color: #3730a3; border-radius: 9px;
                padding: 1px 7px; margin: 0 4px 4px 0; font-size: 9px; }
  .figure { text-align: center; margin: 6px 0 10px; }
  .figure img { max-width: 100%; max-height: 330px; border: 1px solid #cbd5e1; border-radius: 6px; }
  .figure .caption { font-size: 8.5px; color: #64748b; margin-top: 3px; }
  .signature { display: flex; gap: 30px; margin-top: 22px; }
  .signature div { flex: 1; border-top: 1px solid #94a3b8; padding-top: 3px; font-size: 9px; color: #475569; }
  .disclaimer { margin-top: 16px; padding: 8px 10px; border-left: 3px solid #94a3b8; background: #f8fafc;
                font-size: 8.8px; color: #475569; }
`;

// info: array of [label, value] pairs shown in the patient panel
function document({ title, audience, reportId, generatedAt, info, body, disclaimer }) {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head>
<body>
  <header>
    <div class="brand">${LOGO}
      <div><div class="brand-name">CureSense</div><div class="brand-tag">AI-assisted clinical decision support</div></div>
    </div>
    <div class="doc-title">
      <h1>${esc(title)}</h1>
      ${audience ? `<span class="audience ${esc(audience)}">${audience === "doctor" ? "Clinician copy" : "Patient copy"}</span>` : ""}
      <div class="meta">Report ID ${esc(shortId(reportId))} · Generated ${esc(formatDate(generatedAt, { time: true }))}</div>
    </div>
  </header>
  <div class="info">
    ${info.map(([label, value]) => `<div><div class="label">${esc(label)}</div><div class="value">${esc(value || "—")}</div></div>`).join("")}
  </div>
  ${body}
  <div class="disclaimer">${esc(disclaimer)}</div>
</body></html>`;
}

function section(title, content) {
  if (!content || !String(content).trim()) return "";
  return `<section><h2>${esc(title)}</h2>${content}</section>`;
}

function patientInfo(patient) {
  const age = ageFrom(patient?.dob);
  const sex = patient?.gender ? patient.gender[0].toUpperCase() + patient.gender.slice(1) : "";
  return {
    name:   patient?.name || "—",
    ageSex: [age != null ? `${age} yrs` : "", sex].filter(Boolean).join(" · ") || "—",
    id:     patient?._id ? shortId(patient._id) : "—",
  };
}

module.exports = { esc, para, formatDate, ageFrom, shortId, document, section, patientInfo };
