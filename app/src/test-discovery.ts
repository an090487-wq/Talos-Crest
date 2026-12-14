// Test discovery parsers for the Test Explorer. Pure text-in/data-out
// functions over the list output of each ecosystem's test runner, so the
// discovery rules are unit-testable without a toolchain present. Running
// tests themselves goes through the backend's bounded project runner.

export interface TestRunSpec {
  program: string;
  args: string[];
}

export interface DiscoveredTest {
  id: string;
  label: string;
  run: TestRunSpec;
}

export interface DiscoveredFile {
  ecosystem: string;
  file: string;
  tests: DiscoveredTest[];
  /** Whole-file run, when the ecosystem supports addressing it directly. */
  runAll: TestRunSpec | null;
}

function groupByFile(
  ecosystem: string,
  entries: { file: string; test: DiscoveredTest; runAll: TestRunSpec | null }[],
): DiscoveredFile[] {
  const files: DiscoveredFile[] = [];
  const byFile = new Map<string, DiscoveredFile>();
  for (const entry of entries) {
    let file = byFile.get(entry.file);
    if (!file) {
      file = { ecosystem, file: entry.file, tests: [], runAll: entry.runAll };
      byFile.set(entry.file, file);
      files.push(file);
    }
    file.tests.push(entry.test);
  }
  return files;
}

/** `pytest --collect-only -q` node ids, one per line: `path::Class::test`. */
export function parsePytestCollect(output: string): DiscoveredFile[] {
  const entries: { file: string; test: DiscoveredTest; runAll: TestRunSpec | null }[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!/^[\w./-]+\.py::\S+$/.test(line)) continue;
    const file = line.slice(0, line.indexOf("::"));
    const label = line.slice(line.lastIndexOf("::") + 2);
    entries.push({
      file,
      test: {
        id: line,
        label,
        run: { program: "python3", args: ["-m", "pytest", "-q", line] },
      },
      runAll: { program: "python3", args: ["-m", "pytest", "-q", file] },
    });
  }
  return groupByFile("pytest", entries);
}

/** `cargo test -- --list` output with `Running …` section headers. */
export function parseCargoList(output: string): DiscoveredFile[] {
  const entries: { file: string; test: DiscoveredTest; runAll: TestRunSpec | null }[] = [];
  let currentFile: string | null = null;
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    const header = /^Running (?:unittests|tests) (\S+)/.exec(line) ?? /^Running (\S+\.rs) \(/.exec(line);
    if (header) {
      currentFile = header[1];
      continue;
    }
    const testLine = /^(\S+): test$/.exec(line);
    if (!testLine || !currentFile) continue;
    const name = testLine[1];
    entries.push({
      file: currentFile,
      test: {
        id: name,
        label: name,
        run: { program: "cargo", args: ["test", "--quiet", name] },
      },
      runAll: null,
    });
  }
  return groupByFile("cargo", entries);
}

/** `go test -list '.*' ./...` output: bare test names, then an `ok pkg` line per package. */
export function parseGoList(output: string): DiscoveredFile[] {
  const entries: { file: string; test: DiscoveredTest; runAll: TestRunSpec | null }[] = [];
  let pending: string[] = [];
  const flush = (pkg: string) => {
    for (const name of pending) {
      entries.push({
        file: pkg,
        test: {
          id: `${pkg}::${name}`,
          label: name,
          run: { program: "go", args: ["test", "-run", `^${name}$`, pkg] },
        },
        runAll: { program: "go", args: ["test", pkg] },
      });
    }
    pending = [];
  };
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (/^(Test|Fuzz)[A-Z]\w*$/.test(line) || /^Test\w+$/.test(line)) {
      pending.push(line);
      continue;
    }
    const okLine = /^(?:ok|FAIL)\s+(\S+)/.exec(line);
    if (okLine && pending.length) flush(okLine[1]);
  }
  return groupByFile("go", entries);
}

/** `jest --listTests` prints one absolute test-file path per line. */
export function parseJestList(output: string, root: string): DiscoveredFile[] {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  const files: DiscoveredFile[] = [];
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || !line.includes("/") || !/\.(test|spec)\.[tj]sx?$/.test(line)) continue;
    const relative = line.startsWith(prefix) ? line.slice(prefix.length) : line;
    const run: TestRunSpec = { program: "npm", args: ["exec", "--", "jest", relative] };
    files.push({
      ecosystem: "jest",
      file: relative,
      tests: [{ id: relative, label: relative.split("/").pop() ?? relative, run }],
      runAll: run,
    });
  }
  return files;
}

export type TestStatus = "pass" | "fail";

/**
 * Extracts per-test outcomes from a run's combined output. Only failures
 * are named by most runners on success paths, so callers combine this
 * with the exit code for single-test runs.
 */
export function parseTestOutcomes(ecosystem: string, output: string): Map<string, TestStatus> {
  const outcomes = new Map<string, TestStatus>();
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (ecosystem === "pytest") {
      const failed = /^FAILED (\S+)/.exec(line);
      if (failed) outcomes.set(failed[1], "fail");
    } else if (ecosystem === "cargo") {
      const failed = /^test (\S+) \.\.\. FAILED$/.exec(line);
      if (failed) outcomes.set(failed[1], "fail");
      const passed = /^test (\S+) \.\.\. ok$/.exec(line);
      if (passed) outcomes.set(passed[1], "pass");
    } else if (ecosystem === "go") {
      const failed = /^--- FAIL: (\w+)/.exec(line);
      if (failed) outcomes.set(failed[1], "fail");
      const passed = /^--- PASS: (\w+)/.exec(line);
      if (passed) outcomes.set(passed[1], "pass");
    } else if (ecosystem === "jest") {
      const suite = /^(PASS|FAIL)\s+(\S+)/.exec(line);
      if (suite) outcomes.set(suite[2], suite[1] === "PASS" ? "pass" : "fail");
    }
  }
  return outcomes;
}
