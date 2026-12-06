export function maskSecret(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length <= 8) return "***";
  return `${trimmed.slice(0, 4)}…${trimmed.slice(-4)}`;
}

export function lineForOffset(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < offset && i < text.length; i += 1) {
    if (text[i] === "\n") { line += 1; col = 1; } else { col += 1; }
  }
  return { line, column: col };
}

export function makeId(parts: (string | number | null | undefined)[]): string {
  return parts.map((p) => String(p ?? "")).join(":");
}
