import { invoke } from "@tauri-apps/api/core";
import type { SentinelFinding } from "../types";
import { parseNpmAudit } from "./npmAudit";
import { parseCargoAudit } from "./cargoAudit";
import { parseGitleaks } from "./gitleaks";
import { parseOsvScanner } from "./osvScanner";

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
  id: "npm_audit" | "cargo_audit" | "gitleaks" | "osv_scanner";
  name: string;
  installHelp: string;
  platforms: string;
}

export const ADAPTERS: Adapter[] = [
  { id: "npm_audit", name: "npm audit", installHelp: "Install Node.js/npm and run in a folder with package.json.", platforms: "Windows/Linux/macOS (where npm is installed)" },
  { id: "cargo_audit", name: "cargo-audit", installHelp: "Install with `cargo install cargo-audit`.", platforms: "Windows/Linux/macOS (Rust toolchain)" },
  { id: "gitleaks", name: "Gitleaks", installHelp: "Install gitleaks binary and ensure it is on PATH.", platforms: "Windows/Linux/macOS" },
  { id: "osv_scanner", name: "OSV-Scanner", installHelp: "Install osv-scanner binary and ensure it is on PATH.", platforms: "Windows/Linux/macOS" },
];

export async function detectAdapter(id: Adapter["id"]): Promise<ToolResult> {
  return invoke<ToolResult>("sentinel_tool_version", { tool: id });
}

export async function runAdapter(id: Adapter["id"], cwd: string): Promise<ToolResult> {
  return invoke<ToolResult>("sentinel_run_tool", { tool: id, cwd });
}

export { parseNpmAudit } from "./npmAudit";
export { parseCargoAudit } from "./cargoAudit";
export { parseGitleaks } from "./gitleaks";
export { parseOsvScanner } from "./osvScanner";

export function parseAdapterFindings(id: Adapter["id"], stdout: string): SentinelFinding[] {
  if (id === "npm_audit") return parseNpmAudit(stdout);
  if (id === "cargo_audit") return parseCargoAudit(stdout);
  if (id === "gitleaks") return parseGitleaks(stdout);
  if (id === "osv_scanner") return parseOsvScanner(stdout);
  return [];
}
