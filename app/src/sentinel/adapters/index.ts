import { invoke } from "@tauri-apps/api/core";
import type { SentinelFinding } from "../types";
import { parseNpmAudit } from "./npmAudit";
import { parseCargoAudit } from "./cargoAudit";
import { parseGitleaks } from "./gitleaks";
import { parseOsvScanner } from "./osvScanner";
import { parseSemgrep } from "./semgrepAdapter";
import { parseTrivy } from "./trivyAdapter";
import { parseBandit } from "./banditAdapter";
import { parsePipAudit } from "./pipAuditAdapter";

export interface ToolResult {
  tool: string;
  available: boolean;
  version: string | null;
  exit_code: number | null;
  stdout: string;
  stderr: string;
  timed_out: boolean;
  note: string | null;
}

export interface Adapter {
  id: "npm_audit" | "cargo_audit" | "gitleaks" | "osv_scanner" | "semgrep" | "trivy" | "bandit" | "pip_audit";
  name: string;
  installHelp: string;
  platforms: string;
}

export const ADAPTERS: Adapter[] = [
  { id: "npm_audit", name: "npm audit", installHelp: "Install Node.js/npm and run in a folder with package.json.", platforms: "Windows/Linux/macOS (where npm is installed)" },
  { id: "cargo_audit", name: "cargo-audit", installHelp: "Install with `cargo install cargo-audit`.", platforms: "Windows/Linux/macOS (Rust toolchain)" },
  { id: "gitleaks", name: "Gitleaks", installHelp: "Install gitleaks binary and ensure it is on PATH.", platforms: "Windows/Linux/macOS" },
  { id: "osv_scanner", name: "OSV-Scanner", installHelp: "Install osv-scanner binary and ensure it is on PATH.", platforms: "Windows/Linux/macOS" },
  { id: "semgrep", name: "Semgrep", installHelp: "Install with `pip install semgrep` or download binary.", platforms: "Windows/Linux/macOS (where Python/pip is available)" },
  { id: "trivy", name: "Trivy", installHelp: "Install with `pip install trivy` or download binary.", platforms: "Windows/Linux/macOS (where Python/pip is available)" },
  { id: "bandit", name: "Bandit", installHelp: "Install with `pip install bandit`.", platforms: "Windows/Linux/macOS (where Python is available)" },
  { id: "pip_audit", name: "pip-audit", installHelp: "Run `pip audit` in a virtual environment.", platforms: "Windows/Linux/macOS (where Python/pip is available)" },
];

export async function detectAdapter(id: Adapter["id"]): Promise<ToolResult> {
  return invoke<ToolResult>("sentinel_tool_version", { tool: id });
}

export async function runAdapter(id: Adapter["id"], cwd: string): Promise<ToolResult> {
  return invoke<ToolResult>("sentinel_run_tool", { tool: id, cwd });
}

export function parseAdapterFindings(id: Adapter["id"], stdout: string): SentinelFinding[] {
  if (id === "npm_audit") return parseNpmAudit(stdout);
  if (id === "cargo_audit") return parseCargoAudit(stdout);
  if (id === "gitleaks") return parseGitleaks(stdout);
  if (id === "osv_scanner") return parseOsvScanner(stdout);
  if (id === "semgrep") return parseSemgrep(stdout);
  if (id === "trivy") return parseTrivy(stdout);
  if (id === "bandit") return parseBandit(stdout);
  if (id === "pip_audit") return parsePipAudit(stdout);
  return [];
}
