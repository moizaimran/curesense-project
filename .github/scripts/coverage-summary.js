// Writes a coverage table for one part of the project to the GitHub job summary.
// Usage (from that part's folder): node ../.github/scripts/coverage-summary.js "<Title>"
const fs = require("fs");
const title = process.argv[2] || "Coverage";
const file = "coverage/coverage-summary.json";
if (!fs.existsSync(file)) {
  console.log(`No ${file}; skipping summary.`);
  process.exit(0);
}
const t = JSON.parse(fs.readFileSync(file, "utf8")).total;
const rows = ["statements", "branches", "functions", "lines"]
  .map((k) => `| ${k} | ${t[k].pct}% | ${t[k].covered} / ${t[k].total} |`);
const md = [`### ${title} — test coverage`, "", "| | covered | |", "|---|---|---|", ...rows, ""].join("\n");
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n");
console.log(md);
