import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import ts from "typescript";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function loadTsModules(entries) {
  // Transpile a small set of TS modules into a temp ESM dir so relative imports resolve.
  const dir = await mkdtemp(resolve(tmpdir(), "talos-sentinel-"));
  for (const [relPath, outName] of entries) {
    const source = await readFile(resolve(appDir, relPath), "utf8");
    let compiled = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ES2020, target: ts.ScriptTarget.ES2020 },
      fileName: outName,
    }).outputText;
    // Node ESM needs explicit extensions for relative imports.
    compiled = compiled.replace(/from\s+["'](\.\.?\/[^"']+)["']/g, (m, p) => p.endsWith('.js') ? m : `from "${p}.js"`);
    const outPath = resolve(dir, outName);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, compiled, "utf8");
  }
  const loaded = {};
  for (const [, outName] of entries) {
    loaded[outName] = await import(pathToFileURL(resolve(dir, outName)).href + `?t=${Date.now()}-${Math.random()}`);
  }
  return loaded;
}

const mods = await loadTsModules([
  ["src/sentinel/types.ts", "types.js"],
  ["src/sentinel/rules/mask.ts", "rules/mask.js"],
  ["src/sentinel/rules/secrets.ts", "rules/secrets.js"],
  ["src/sentinel/rules/code.ts", "rules/code.js"],
  ["src/sentinel/rules/config.ts", "rules/config.js"],
  ["src/sentinel/score.ts", "score.js"],
  ["src/sentinel/adapters/npmAudit.ts", "adapters/npmAudit.js"],
  ["src/sentinel/adapters/cargoAudit.ts", "adapters/cargoAudit.js"],
  ["src/sentinel/adapters/gitleaks.ts", "adapters/gitleaks.js"],
  ["src/sentinel/report.ts", "report.js"],
]);

const mask = mods["rules/mask.js"];
const secrets = mods["rules/secrets.js"];
const code = mods["rules/code.js"];
const config = mods["rules/config.js"];
const score = mods["score.js"];
const npmAudit = mods["adapters/npmAudit.js"];
const cargoAudit = mods["adapters/cargoAudit.js"];
const gitleaks = mods["adapters/gitleaks.js"];
const report = mods["report.js"];

test("maskSecret never returns the full secret", () => {
  assert.equal(mask.maskSecret("AKIA1234567890ABCD"), "AKIA…ABCD");
  assert.equal(mask.maskSecret("short"), "***");
});

test("secret scanner detects private keys and masks evidence", () => {
  const findings = secrets.scanSecrets("id_rsa", "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n");
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "critical");
  assert.match(findings[0].evidence, /…|KEY/);
  assert.doesNotMatch(findings[0].message, /BEGIN PRIVATE KEY-----\nabc/);
});

test("secret scanner ignores obvious placeholders", () => {
  const findings = secrets.scanSecrets(".env", 'API_KEY="your_api_key_here"');
  assert.equal(findings.length, 0);
});

test("code scanner flags command execution as potential", () => {
  const findings = code.scanCode("tool.ts", 'child_process.exec("ls " + userInput)');
  assert.ok(findings.some((f) => f.ruleId === "code.command-exec"));
  assert.equal(findings.find((f) => f.ruleId === "code.command-exec").confidence, "potential");
});

test("config scanner flags privileged docker compose", () => {
  const findings = config.scanConfig("docker-compose.yml", "services:\n  app:\n    privileged: true\n");
  assert.ok(findings.some((f) => f.ruleId === "config.compose-privileged"));
});

test("score is transparent and penalizes open findings", () => {
  const report = score.computeScore([
    { severity: "critical", confidence: "confirmed", status: "open" },
    { severity: "high", confidence: "potential", status: "open" },
  ], { filesDiscovered: 2, filesAnalyzed: 2, filesSkipped: 0, filesFailed: 0 });
  assert.equal(report.score, 68); // 100 - 25 - round(12*0.6)=7 => 68
  assert.equal(report.label, "Needs Improvement");
  assert.match(report.explanation, /not prove the project is secure/);
});

test("unscanned coverage does not become a perfect score by default when gaps exist", () => {
  const report = score.computeScore([], { filesDiscovered: 10, filesAnalyzed: 5, filesSkipped: 5, filesFailed: 0 });
  assert.equal(report.score, 92);
  assert.match(report.explanation, /coverage-risk/);
});

test("npm audit parser normalizes advisory findings", () => {
  const findings = npmAudit.parseNpmAudit(JSON.stringify({
    vulnerabilities: {
      lodash: {
        severity: "high",
        range: "<4.17.21",
        fix: { name: "lodash", version: "4.17.21" },
        via: [{ title: "Prototype Pollution", url: "https://example.test/advisory" }],
      },
    },
  }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].severity, "high");
  assert.equal(findings[0].category, "dependencies");
  assert.match(findings[0].remediation, /4\.17\.21/);
  assert.equal(findings[0].confidence, "confirmed");
});

test("cargo audit parser normalizes advisories", () => {
  const findings = cargoAudit.parseCargoAudit(JSON.stringify({
    vulnerabilities: { list: [{ advisory: { id: "RUSTSEC-0000-0000", title: "Bad", severity: "high", url: "https://example" }, package: { name: "foo", version: "1.0.0" }, versions: { patched: [">=1.1.0"] } }] }
  }));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].file, "Cargo.lock");
  assert.match(findings[0].remediation, /1\.1\.0/);
});

test("gitleaks parser masks secrets", () => {
  const findings = gitleaks.parseGitleaks(JSON.stringify([{ RuleID: "aws", Description: "AWS key", File: "a.txt", StartLine: 2, Secret: "AKIA1234567890ABCD" }]));
  assert.equal(findings.length, 1);
  assert.equal(findings[0].evidence, "AKIA…ABCD");
  assert.equal(findings[0].category, "secrets");
});

test("report export includes limitations and keeps masked evidence", () => {
  const json = report.reportToJson({
    score: { score: 90, label: "Excellent", breakdown: [], explanation: "ok" },
    coverage: { filesDiscovered: 1, filesAnalyzed: 1, filesSkipped: 0, filesFailed: 0, categories: {}, scanners: [], limitations: ["No CVE DB consulted."], timestamp: "2026-01-01T00:00:00Z" },
    findings: [{ id: "1", ruleId: "secret.test", title: "Secret", category: "secrets", severity: "high", confidence: "confirmed", file: "a.txt", line: 1, column: 1, message: "m", impact: "i", remediation: "r", evidence: "AKIA…ABCD", source: "local-rule", status: "open" }],
  });
  assert.match(json, /No CVE DB consulted/);
  assert.match(json, /AKIA…ABCD/);
  assert.doesNotMatch(json, /AKIA1234567890ABCD/);
});

test("PDF export is real bytes with measured xref offsets, not a data URI", () => {
  const bytes = report.reportToPdfBytes({
    score: { score: 42, label: "Poor (test)", breakdown: [], explanation: "because (parens) and \\ backslash" },
    coverage: { filesDiscovered: 3, filesAnalyzed: 2, filesSkipped: 1, filesFailed: 0, categories: {}, scanners: [], limitations: ["limitation (one)"], timestamp: "2026-01-01T00:00:00Z" },
    findings: [],
  });
  assert.ok(bytes instanceof Uint8Array);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.startsWith("%PDF-1.4"));
  assert.ok(text.trimEnd().endsWith("%%EOF"));
  // startxref points at the xref keyword.
  const startxref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(startxref, startxref + 4), "xref");
  // Every xref entry offset points at its object header.
  const xrefTable = text.slice(startxref).split("\n");
  const count = Number(xrefTable[1].split(" ")[1]);
  assert.equal(count, 6);
  for (let i = 1; i < count; i += 1) {
    const offset = Number(xrefTable[2 + i].slice(0, 10));
    assert.equal(text.slice(offset, offset + 8), `${i} 0 obj\n`, `object ${i} offset`);
  }
  // The declared stream length matches the actual stream bytes.
  const streamStart = text.indexOf("stream\n") + "stream\n".length;
  const streamEnd = text.indexOf("\nendstream");
  const declared = Number(text.match(/<< \/Length (\d+) >>/)[1]);
  assert.equal(declared, streamEnd - streamStart);
  assert.match(text, /\\\(parens\\\)/);
});

