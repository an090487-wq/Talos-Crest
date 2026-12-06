import { invoke } from "@tauri-apps/api/core";
import type { SentinelCoverage, SentinelFinding, SentinelReport } from "./types";
import { computeScore } from "./score";
import { scanSecrets } from "./rules/secrets";
import { scanCode } from "./rules/code";
import { scanConfig } from "./rules/config";
import { scanDependencyManifest } from "./rules/deps";
import { applySuppressions, recordHistory } from "./store";

export interface ScanInput {
  workspaceRoot: string | null;
  activeFile: string | null;
  activeText: string | null;
}

const MANIFEST_CANDIDATES = [
  "package.json",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "Cargo.toml",
  "Cargo.lock",
  "requirements.txt",
  "pyproject.toml",
  "go.mod",
  "go.sum",
  "Dockerfile",
  "docker-compose.yml",
  "compose.yml",
  ".env",
  ".env.local",
  ".env.example",
];

function joinPath(root: string, name: string): string {
  const sep = root.includes("\\") ? "\\" : "/";
  return root.replace(/[\\/]+$/, "") + sep + name;
}

function isTextCandidate(path: string): boolean {
  return /\.(?:[cm]?[jt]sx?|py|rs|go|java|php|rb|cs|sql|ya?ml|toml|json|md|env|txt|dockerfile|sh|ps1)$/i.test(path) || /(^|[\\/])(Dockerfile|\.env(\..*)?)$/.test(path);
}

async function listWorkspaceFiles(root: string): Promise<string[]> {
  try {
    const entries = await invoke<{ path: string; bytes: number }[]>("sentinel_list_files", { root, maxFiles: 250, maxBytes: 200000 });
    return entries.map((e) => e.path);
  } catch {
    return [];
  }
}

async function readText(path: string): Promise<string | null> {
  try {
    const value = await invoke<string>("read_file", { path });
    return typeof value === "string" ? value : null;
  } catch {
    return null;
  }
}

export async function runSentinelScan(input: ScanInput): Promise<SentinelReport> {
  const findings: SentinelFinding[] = [];
  let filesDiscovered = 0;
  let filesAnalyzed = 0;
  let filesSkipped = 0;
  let filesFailed = 0;
  const limitations: string[] = [
    "Local static analysis only. No external vulnerability/advisory database was consulted.",
    "Pattern-based findings may include false positives; some are marked 'potential'.",
    "No finding does not mean secure. Unscanned files are not analyzed.",
  ];

  const scanTextFile = (file: string, text: string) => {
    filesDiscovered += 1;
    filesAnalyzed += 1;
    findings.push(...scanSecrets(file, text));
    findings.push(...scanCode(file, text));
    findings.push(...scanConfig(file, text));
    findings.push(...scanDependencyManifest(file, text));
  };

  if (input.activeFile && input.activeText !== null) {
    scanTextFile(input.activeFile, input.activeText);
  } else if (input.activeFile) {
    filesDiscovered += 1;
    const text = await readText(input.activeFile);
    if (text === null) { filesFailed += 1; }
    else scanTextFile(input.activeFile, text);
  } else {
    limitations.push("No active file was open; active-editor scan was skipped.");
  }

  if (input.workspaceRoot) {
    // Always attempt known manifests/configs (even if walker misses them).
    for (const name of MANIFEST_CANDIDATES) {
      const path = joinPath(input.workspaceRoot, name);
      const text = await readText(path);
      if (text === null) continue;
      if (input.activeFile && path === input.activeFile) continue;
      if (!isTextCandidate(path) && !name.includes("lock") && name !== "Dockerfile") continue;
      scanTextFile(path, text);
    }

    const listed = await listWorkspaceFiles(input.workspaceRoot);
    if (listed.length === 0) {
      limitations.push("Workspace file listing unavailable or empty; scan fell back to manifests/configs only.");
    } else {
      const active = input.activeFile ?? "";
      for (const path of listed) {
        if (active && path === active) continue;
        // already scanned manifests above (best-effort dedupe by path)
        if (MANIFEST_CANDIDATES.some((n) => path.endsWith((input.workspaceRoot!.includes("\\") ? "\\" : "/") + n))) continue;
        const text = await readText(path);
        if (text === null) { filesDiscovered += 1; filesFailed += 1; continue; }
        scanTextFile(path, text);
      }
      if (listed.length >= 250) {
        limitations.push("Workspace scan was bounded to 250 text-like files (200 KB max each). Unscanned files are not analyzed.");
        filesSkipped += 1;
      }
    }
  } else {
    limitations.push("No workspace root selected; workspace manifest/config scan was skipped.");
    filesSkipped += 1;
  }

  // Deduplicate by id.
  const deduped = applySuppressions([...new Map(findings.map((f) => [f.id, f])).values()]);

  const coverage: SentinelCoverage = {
    filesDiscovered,
    filesAnalyzed,
    filesSkipped,
    filesFailed,
    categories: {
      "source-code": (input.activeFile || filesAnalyzed > 0) ? "analyzed" : "not-analyzed",
      secrets: filesAnalyzed > 0 ? "analyzed" : "not-analyzed",
      dependencies: input.workspaceRoot ? "analyzed" : "not-analyzed",
      configuration: (input.workspaceRoot || input.activeFile) ? "analyzed" : "not-analyzed",
      coverage: "analyzed",
    },
    scanners: [
      { name: "Talos Sentinel local rules", version: "builtin", status: "active" },
      { name: "OSV/CVE advisory database", version: "n/a", status: "missing" },
      { name: "Semgrep/Gitleaks/Trivy", version: "n/a", status: "missing" },
    ],
    limitations,
    timestamp: new Date().toISOString(),
  };

  const report = { score: computeScore(deduped, coverage), coverage, findings: deduped };
  recordHistory(report);
  return report;
}
