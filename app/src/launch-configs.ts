// Launch configurations: named, saved Run/Debug settings (arguments,
// environment variables, working directory). Pure helpers only — storage
// and UI wiring live in main.ts. Environment text is one KEY=VALUE per
// line, as in .env files and editor launch.json dialogs.

export interface LaunchConfig {
  id: string;
  name: string;
  args: string;
  env: Record<string, string>;
  cwd: string;
}

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

export interface ParsedLaunchEnv {
  env: Record<string, string>;
  invalid: string[];
}

export function parseLaunchEnv(text: string): ParsedLaunchEnv {
  const env: Record<string, string> = {};
  const invalid: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    const key = eq > 0 ? line.slice(0, eq).trim() : "";
    if (eq <= 0 || !ENV_KEY.test(key)) {
      invalid.push(line);
      continue;
    }
    env[key] = line.slice(eq + 1).trim();
  }
  return { env, invalid };
}

export function formatLaunchEnv(env: Record<string, string>): string {
  return Object.entries(env)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

/** Returns an error string, or null when the name is usable. */
export function validateLaunchConfigName(
  name: string,
  existing: readonly LaunchConfig[],
  excludeId?: string,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "A launch configuration needs a name.";
  if (trimmed.length > 80) return "Launch configuration names are limited to 80 characters.";
  const clash = existing.some(
    (config) => config.id !== excludeId && config.name.trim().toLowerCase() === trimmed.toLowerCase(),
  );
  return clash ? `A launch configuration named "${trimmed}" already exists.` : null;
}

/**
 * Resolves a configuration working directory to an absolute path.
 * Absolute values pass through; relative values join the workspace
 * root. Returns null when a relative value has no workspace to join.
 */
export function resolveLaunchCwd(workspaceRoot: string | null, cwd: string): string | null {
  const trimmed = cwd.trim();
  if (!trimmed) return null;
  if (/^[A-Za-z]:[\\/]/.test(trimmed) || trimmed.startsWith("/") || trimmed.startsWith("\\\\")) {
    return trimmed;
  }
  if (!workspaceRoot) return null;
  const separator = workspaceRoot.includes("\\") && !workspaceRoot.includes("/") ? "\\" : "/";
  const root = workspaceRoot.endsWith(separator)
    ? workspaceRoot.slice(0, -1)
    : workspaceRoot;
  const relative = trimmed.split(/[\\/]/).join(separator);
  return `${root}${separator}${relative}`;
}

/** Defensive parse of persisted JSON into launch configs. */
export function sanitizeLaunchConfigs(value: unknown): LaunchConfig[] {
  if (!Array.isArray(value)) return [];
  const configs: LaunchConfig[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    if (typeof record.id !== "string" || typeof record.name !== "string") continue;
    const env: Record<string, string> = {};
    if (record.env && typeof record.env === "object") {
      for (const [key, entry] of Object.entries(record.env as Record<string, unknown>)) {
        if (ENV_KEY.test(key) && typeof entry === "string") env[key] = entry;
      }
    }
    configs.push({
      id: record.id,
      name: record.name.slice(0, 80),
      args: typeof record.args === "string" ? record.args.slice(0, 4096) : "",
      env,
      cwd: typeof record.cwd === "string" ? record.cwd.slice(0, 1024) : "",
    });
  }
  return configs;
}
