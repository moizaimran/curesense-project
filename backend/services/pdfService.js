// =============================================================================
// Backend/services/pdfService.js — HTML → PDF with headless Chrome (Puppeteer)
//
// One browser is shared and reused; each render gets its own page. Pages run
// with JavaScript off and every network request blocked (images are embedded as
// data: URIs), so report text from patients or the AI can't make Chrome fetch
// anything.
// =============================================================================
const puppeteer = require("puppeteer");
const logger    = require("../utils/logger");

const MAX_PARALLEL_RENDERS = 2;
const RENDER_TIMEOUT_MS    = 30_000;

let browserPromise = null;
let active = 0;
const waiting = [];

function getBrowser() {
  // Puppeteer's own signal handlers close Chrome but keep Node alive, which
  // blocks restarts; server.js closes the browser and exits instead.
  // Inside a standard Docker container Chrome can't start its own sandbox; the
  // image sets PDF_CHROME_NO_SANDBOX=true. Acceptable here because pages run
  // with JavaScript off and every network request blocked (see above).
  const args = process.env.PDF_CHROME_NO_SANDBOX === "true" ? ["--no-sandbox", "--disable-setuid-sandbox"] : [];
  browserPromise ??= puppeteer.launch({
    headless: true, args, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
  }).then((browser) => {
    browser.on("disconnected", () => { browserPromise = null; });
    return browser;
  }).catch((err) => {
    browserPromise = null;
    throw err;
  });
  return browserPromise;
}

async function withSlot(fn) {
  if (active >= MAX_PARALLEL_RENDERS) await new Promise((resolve) => waiting.push(resolve));
  active += 1;
  try {
    return await fn();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

// footerText is plain text (escaped here); page numbers are added by Chrome.
async function renderPdf(html, { footerText = "" } = {}) {
  return withSlot(async () => {
    const browser = await getBrowser();
    const page = await browser.newPage();
    try {
      page.setDefaultTimeout(RENDER_TIMEOUT_MS);
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        if (req.url().startsWith("data:")) req.continue();
        else req.abort();
      });
      await page.setContent(html, { waitUntil: "load" });
      const pdf = await page.pdf({
        format:              "A4",
        printBackground:     true,
        margin:              { top: "16mm", bottom: "18mm", left: "14mm", right: "14mm" },
        displayHeaderFooter: true,
        headerTemplate:      "<span></span>",
        footerTemplate: `
          <div style="width:100%;font-family:Helvetica,Arial,sans-serif;font-size:7.5px;color:#64748b;
                      padding:0 14mm;display:flex;justify-content:space-between;">
            <span>${escapeFooter(footerText)}</span>
            <span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span>
          </div>`,
      });
      return Buffer.from(pdf);
    } catch (err) {
      logger.error({ err: err?.message }, "PDF render failed");
      throw err;
    } finally {
      await page.close().catch(() => {});
    }
  });
}

function escapeFooter(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

async function closeBrowser() {
  const pending = browserPromise;
  browserPromise = null;
  if (pending) await (await pending.catch(() => null))?.close().catch(() => {});
}

module.exports = { renderPdf, closeBrowser };
