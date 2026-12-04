// =============================================================================
// Backend/services/reportPdf/prescription.js — doctor's prescription PDF
//
// Laid out like a prescription pad: doctor letterhead, patient strip, ℞ table,
// advice, tests, follow-up and a signature block. Everything comes from the
// prescription's frozen snapshot, so the PDF matches what was issued.
// Contains only what the doctor wrote — no AI content.
// =============================================================================
const { esc, formatDate } = require("./layout");

const TIMING = {
  after_meal: "After meals", before_meal: "Before meals", with_meal: "With meals",
  empty_stomach: "Empty stomach", bedtime: "At bedtime", as_needed: "When required",
};

const CSS = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; color: #0f172a; font-size: 10.5px;
         line-height: 1.5; -webkit-print-color-adjust: exact; }
  .letterhead { display: flex; justify-content: space-between; align-items: flex-start; padding-bottom: 10px;
                border-bottom: 3px solid #1d4ed8; }
  .doctor-name { font-size: 20px; font-weight: 800; color: #1e3a8a; letter-spacing: -0.3px; }
  .doctor-meta { font-size: 10px; color: #334155; margin-top: 2px; }
  .doctor-meta strong { color: #0f172a; }
  .clinic { text-align: right; font-size: 10px; color: #334155; max-width: 45%; }
  .clinic .name { font-size: 12px; font-weight: 700; color: #0f172a; }
  .patient { display: grid; grid-template-columns: 2.2fr 1fr 1fr 1.4fr; gap: 6px 14px; margin: 12px 0 4px;
             padding: 9px 12px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; }
  .patient .label { font-size: 8px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; }
  .patient .value { font-size: 11px; font-weight: 700; }
  .diagnosis { margin: 12px 0 4px; font-size: 11px; }
  .diagnosis .label { font-size: 8.5px; text-transform: uppercase; letter-spacing: 0.5px; color: #64748b; display: block; }
  .rx { font-family: Georgia, "Times New Roman", serif; font-size: 34px; font-weight: 700; color: #1d4ed8; margin: 10px 0 2px; line-height: 1; }
  table { width: 100%; border-collapse: collapse; font-size: 10px; }
  th { text-align: left; background: #eff6ff; color: #1e3a8a; font-weight: 700; padding: 6px; border-bottom: 1.5px solid #bfdbfe; }
  td { padding: 7px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  tr { break-inside: avoid; }
  .med { font-weight: 700; font-size: 11px; }
  .sub { color: #64748b; font-size: 9.5px; }
  .dose { font-weight: 700; font-size: 11.5px; letter-spacing: 0.5px; }
  .legend { font-size: 8.5px; color: #64748b; margin-top: 4px; }
  h2 { font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.6px; color: #1e3a8a; margin: 14px 0 5px;
       padding-bottom: 2px; border-bottom: 1px solid #e2e8f0; break-after: avoid; }
  p { margin: 0 0 5px; }
  ul { margin: 0; padding-left: 16px; }
  .signature { display: flex; justify-content: flex-end; margin-top: 34px; break-inside: avoid; }
  .signature .box { width: 46%; border-top: 1px solid #0f172a; padding-top: 5px; text-align: center; }
  .signature .name { font-weight: 700; font-size: 11px; }
  .signature .meta { font-size: 9px; color: #475569; }
  .issued { margin-top: 18px; font-size: 8.5px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 6px; }
  .superseded { position: fixed; top: 40%; left: 0; right: 0; text-align: center; transform: rotate(-24deg);
                font-size: 64px; font-weight: 900; color: rgba(220, 38, 38, 0.14); letter-spacing: 6px; }
  .superseded-note { border: 1.5px solid #dc2626; background: #fef2f2; color: #7f1d1d; border-radius: 8px;
                     padding: 7px 10px; margin-top: 10px; font-size: 10px; }
`;

// "1+0+1", "½+0+½" style schedules (morning + afternoon + night)
const PLUS_DOSE = /^\s*[\d½¼.]+\s*\+\s*[\d½¼.]+/;

function capitalise(text) {
  return text ? String(text)[0].toUpperCase() + String(text).slice(1) : "";
}

function buildPrescriptionHtml(rx) {
  const d = rx.snapshot?.doctor || {};
  const p = rx.snapshot?.patient || {};
  const items = rx.items || [];
  const tests = (rx.tests || []).filter(Boolean);
  const superseded = rx.status === "superseded";
  const ageSex = [p.age != null ? `${p.age} yrs` : "", capitalise(p.gender)].filter(Boolean).join(" / ") || "—";
  const usesPlusDose = items.some((i) => PLUS_DOSE.test(i.dose || ""));

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Prescription ${esc(rx.rx_number)}</title><style>${CSS}</style></head>
<body>
  ${superseded ? `<div class="superseded">SUPERSEDED</div>` : ""}
  <div class="letterhead">
    <div>
      <div class="doctor-name">${esc(d.name || "Doctor")}</div>
      <div class="doctor-meta">${esc([d.degrees, d.specialty].filter(Boolean).join(" — "))}</div>
      ${d.pmdc_number ? `<div class="doctor-meta"><strong>PMDC Reg. No.</strong> ${esc(d.pmdc_number)}</div>` : ""}
    </div>
    <div class="clinic">
      ${d.clinic ? `<div class="name">${esc(d.clinic)}</div>` : ""}
      ${d.address ? `<div>${esc(d.address)}</div>` : ""}
      ${d.phone ? `<div>Phone: ${esc(d.phone)}</div>` : ""}
    </div>
  </div>

  <div class="patient">
    <div><div class="label">Patient</div><div class="value">${esc(p.name || "—")}</div></div>
    <div><div class="label">Age / Sex</div><div class="value">${esc(ageSex)}</div></div>
    <div><div class="label">Date</div><div class="value">${esc(formatDate(rx.issued_at))}</div></div>
    <div><div class="label">Prescription No.</div><div class="value">${esc(rx.rx_number)}${rx.version > 1 ? ` (v${esc(rx.version)})` : ""}</div></div>
  </div>

  ${superseded ? `<div class="superseded-note"><strong>This version has been replaced.</strong> The doctor issued an updated prescription — please use the latest version.</div>` : ""}

  ${rx.diagnosis ? `<div class="diagnosis"><span class="label">Diagnosis</span><strong>${esc(rx.diagnosis)}</strong></div>` : ""}

  <div class="rx">&#8478;</div>
  <table>
    <thead><tr><th style="width:4%">#</th><th style="width:34%">Medicine</th><th style="width:13%">Dose</th><th style="width:15%">When</th><th style="width:12%">Duration</th><th>Instructions</th></tr></thead>
    <tbody>${items.map((item, i) => `
      <tr>
        <td>${i + 1}</td>
        <td><div class="med">${esc(item.medicine)}${item.strength ? ` ${esc(item.strength)}` : ""}</div>${item.form ? `<div class="sub">${esc(item.form)}</div>` : ""}</td>
        <td${PLUS_DOSE.test(item.dose || "") ? ' class="dose"' : ""}>${esc(item.dose || "—")}</td>
        <td>${esc(TIMING[item.timing] || "—")}</td>
        <td>${esc(item.duration || "—")}</td>
        <td>${esc(item.instructions || "")}</td>
      </tr>`).join("")}</tbody>
  </table>
  ${usesPlusDose ? `<div class="legend">Dose format: morning + afternoon + night (e.g. 1+0+1 = one in the morning and one at night).</div>` : ""}

  ${rx.advice ? `<h2>Advice</h2><p>${esc(rx.advice).replace(/\n/g, "<br>")}</p>` : ""}
  ${tests.length ? `<h2>Tests advised</h2><ul>${tests.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
  ${rx.follow_up_date ? `<h2>Follow-up</h2><p>Please return for follow-up on <strong>${esc(formatDate(rx.follow_up_date))}</strong>.</p>` : ""}

  <div class="signature">
    <div class="box">
      <div class="name">${esc(d.name || "")}</div>
      ${d.pmdc_number ? `<div class="meta">PMDC Reg. No. ${esc(d.pmdc_number)}</div>` : ""}
      <div class="meta">Digitally issued via CureSense on ${esc(formatDate(rx.issued_at, { time: true }))}</div>
    </div>
  </div>

  <div class="issued">
    This prescription was issued electronically by the doctor named above through CureSense after a consultation.
    Prescription ${esc(rx.rx_number)}, version ${esc(rx.version)}. Take medicines exactly as directed and contact your doctor if you have side effects.
  </div>
</body></html>`;
}

module.exports = { buildPrescriptionHtml };
