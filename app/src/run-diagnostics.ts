// Structured diagnostics parsed from compiler/interpreter output (Run and
// Build channels). Pure text analysis: no DOM, no Tauri, unit-testable.
// Talos runs single files, so most diagnostics point at the current file;
// paths are preserved as printed so the Problems panel can display them.

export interface ParsedDiagnostic {
  path: string | null;
  line: number;
  column: number;
  severity: "error" | "warning" | "info";
  message: string;
}

const MAX_DIAGNOSTICS = 100;

function severityOf(word: string): "error" | "warning" | "info" {
  const lower = word.toLowerCase();
  if (lower.startsWith("error") || lower.startsWith("fatal")) return "error";
  if (lower.startsWith("warn")) return "warning";
  return "info";
}

// path:line:col: severity: message   (gcc, clang, go, rustc --message-format short)
const AT_LOCATION = /^(.+?):(\d+):(\d+):\s+((?:fatal\s+)?error|warning|warn|note|information|help):\s*(.+)$/;
// path:line: severity: message       (javac, some linters)
const AT_LINE = /^(.+?):(\d+):\s+((?:fatal\s+)?error|warning|warn):\s*(.+)$/;
// Rust long format: "error[E0308]: message" / "warning: message", then
// a following "  --> path:line:col" location line.
const RUST_HEADLINE = /^(error|warning)(?:\[[^\]]+\])?:\s*(.+)$/;
const RUST_LOCATION = /^\s*-->\s+(.+):(\d+):(\d+)\s*$/;
// Python traceback frame.
const PY_FRAME = /^\s*File "([^"]+)", line (\d+)/;

export function parseCompilerDiagnostics(text: string): ParsedDiagnostic[] {
  if (!text.trim()) return [];
  const lines = text.split(/\r?\n/);
  const found: ParsedDiagnostic[] = [];
  const seen = new Set<string>();
  const push = (diagnostic: ParsedDiagnostic) => {
    const key = `${diagnostic.path ?? ""}:${diagnostic.line}:${diagnostic.column}:${diagnostic.severity}:${diagnostic.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (found.length < MAX_DIAGNOSTICS) found.push(diagnostic);
  };

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];

    const located = AT_LOCATION.exec(line);
    if (located) {
      push({
        path: located[1].trim(),
        line: Number.parseInt(located[2], 10),
        column: Number.parseInt(located[3], 10),
        severity: severityOf(located[4]),
        message: located[5].trim(),
      });
      continue;
    }

    const rustHeadline = RUST_HEADLINE.exec(line);
    if (rustHeadline) {
      // Find the --> location within the next few lines (before the next
      // headline). Without one, the diagnostic still belongs in Problems
      // as a line-less (line 1) entry with its message intact.
      let placed = false;
      for (let look = index + 1; look < Math.min(lines.length, index + 6); look++) {
        if (RUST_HEADLINE.test(lines[look])) break;
        const location = RUST_LOCATION.exec(lines[look]);
        if (location) {
          push({
            path: location[1].trim(),
            line: Number.parseInt(location[2], 10),
            column: Number.parseInt(location[3], 10),
            severity: severityOf(rustHeadline[1]),
            message: rustHeadline[2].trim(),
          });
          placed = true;
          break;
        }
      }
      if (!placed) {
        push({
          path: null,
          line: 1,
          column: 1,
          severity: severityOf(rustHeadline[1]),
          message: rustHeadline[2].trim(),
        });
      }
      continue;
    }

    const pythonFrame = PY_FRAME.exec(line);
    if (pythonFrame) {
      // The exception line follows the frame (after the source excerpt and
      // the caret line). Attach the first "NameError: message"-shaped line.
      let message = "Python exception";
      for (let look = index + 1; look < Math.min(lines.length, index + 5); look++) {
        const candidate = lines[look].trim();
        if (/^[A-Za-z_][\w.]*(Error|Exception|Warning|Interrupt|Exit|Failure)\b/.test(candidate) || /:\s/.test(candidate) && /^[A-Z]/.test(candidate)) {
          message = candidate;
          break;
        }
      }
      push({
        path: pythonFrame[1],
        line: Number.parseInt(pythonFrame[2], 10),
        column: 1,
        severity: "error",
        message,
      });
      continue;
    }

    const atLine = AT_LINE.exec(line);
    if (atLine) {
      push({
        path: atLine[1].trim(),
        line: Number.parseInt(atLine[2], 10),
        column: 1,
        severity: severityOf(atLine[3]),
        message: atLine[4].trim(),
      });
    }
  }

  return found;
}
