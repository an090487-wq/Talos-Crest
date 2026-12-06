import type { SentinelReport } from "./types";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}

export function reportToJson(report: SentinelReport): string {
  return JSON.stringify({
    generatedAt: new Date().toISOString(),
    notice: "Talos Sentinel report. Local static analysis only; not a guarantee of security. Secrets are masked.",
    score: report.score,
    coverage: report.coverage,
    findings: report.findings.map((f) => ({
      ...f,
      // Evidence is already masked by rules; keep field but never include raw secrets.
      evidence: f.evidence,
    })),
  }, null, 2);
}

export function reportToHtml(report: SentinelReport): string {
  const rows = report.findings.map((f) => `<tr>
    <td>${escapeHtml(f.severity)}</td><td>${escapeHtml(f.confidence)}</td><td>${escapeHtml(f.category)}</td>
    <td>${escapeHtml(f.title)}</td><td>${escapeHtml(f.file ?? "")}${f.line ? ":" + f.line : ""}</td>
    <td>${escapeHtml(f.message)}</td><td>${escapeHtml(f.remediation)}</td><td>${escapeHtml(f.status)}</td>
  </tr>`).join("\n");
  const limitations = report.coverage.limitations.map((l) => `<li>${escapeHtml(l)}</li>`).join("");
  const scanners = report.coverage.scanners.map((s) => `<li>${escapeHtml(s.name)} — ${escapeHtml(s.status)} ${escapeHtml(s.version)}</li>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Talos Sentinel Report</title>
  <style>body{font-family:system-ui,sans-serif;margin:24px;color:#111}table{border-collapse:collapse;width:100%;font-size:12px}th,td{border:1px solid #ccc;padding:6px;vertical-align:top}th{background:#f5f5f5}.muted{color:#555}</style></head>
  <body>
  <h1>Talos Sentinel Report</h1>
  <p class="muted">Local static analysis only. Not a guarantee of security. Secrets are masked.</p>
  <p><strong>Score:</strong> ${report.score.score}/100 (${escapeHtml(report.score.label)})</p>
  <p>${escapeHtml(report.score.explanation)}</p>
  <h2>Coverage</h2>
  <p>Analyzed ${report.coverage.filesAnalyzed}/${report.coverage.filesDiscovered}, skipped ${report.coverage.filesSkipped}, failed ${report.coverage.filesFailed}. Timestamp: ${escapeHtml(report.coverage.timestamp)}</p>
  <ul>${scanners}</ul>
  <h2>Limitations</h2><ul>${limitations}</ul>
  <h2>Findings (${report.findings.length})</h2>
  <table><thead><tr><th>Severity</th><th>Confidence</th><th>Category</th><th>Title</th><th>Location</th><th>Message</th><th>Remediation</th><th>Status</th></tr></thead>
  <tbody>${rows || '<tr><td colspan="8">No findings in analyzed scope.</td></tr>'}</tbody></table>
  </body></html>`;
}
