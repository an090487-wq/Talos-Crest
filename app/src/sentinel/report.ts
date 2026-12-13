import type { SentinelReport } from "./types";

// Existing JSON export
export function reportToJson(report: SentinelReport): string {
  return JSON.stringify({
    generatedAt: new Date().toISOString(),
    notice: "Talos Sentinel report. Local static analysis only; not a guarantee of security. Secrets are masked.",
    score: report.score,
    coverage: report.coverage,
    findings: report.findings.map((f) => ({
      ...f,
      evidence: f.evidence,
    })),
  }, null, 2);
}

// Existing HTML export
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

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}

// Minimal PDF export. Returns raw bytes (never a data-URI string), with each
// line as its own text-showing operation and xref offsets measured from the
// actual object positions, so strict readers accept the file as-is.
export function reportToPdfBytes(report: SentinelReport): Uint8Array<ArrayBuffer> {
  const ascii = (value: string): string =>
    value.replace(/[^\x20-\x7E]/g, (ch) => (ch === "\n" ? "\n" : "?"));
  const lines: string[] = [
    "Talos Sentinel Report",
    `Score: ${report.score.score}/100 (${report.score.label})`,
    report.score.explanation,
    `Coverage: ${report.coverage.filesAnalyzed}/${report.coverage.filesDiscovered} analyzed`,
    `Limitations: ${report.coverage.limitations.join(", ")}`,
    `Findings: ${report.findings.length}`,
    "No raw secrets or source code included.",
  ].flatMap((line) => ascii(line).split("\n"));

  const escapePdfString = (line: string): string =>
    line.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const contentStream = [
    "BT",
    "/F1 12 Tf",
    "72 750 Td",
    "14 TL",
    ...lines.map((line, index) => `${index > 0 ? "T* " : ""}(${escapePdfString(line)}) Tj`),
    "ET",
  ].join("\n");

  // All content is ASCII after sanitization, so string length == byte length.
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >>",
    `<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return new TextEncoder().encode(pdf);
}
