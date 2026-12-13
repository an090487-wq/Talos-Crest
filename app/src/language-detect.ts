// Automatic language detection for files whose name or extension is not
// recognised by CodeMirror's language catalogue. The goal is that opening a
// file, restoring a tab, or pasting generated code never requires the user to
// pick a language mode by hand. Every branch here is deliberately cheap: it
// works on a bounded sample and only runs when the tab has no language yet.

const MAX_SAMPLE = 12_000;
const MAX_JSON = 2_000_000;

const FENCE_LANGUAGES: Record<string, string> = {
  awk: "Awk",
  bash: "Shell",
  c: "C",
  "c++": "C++",
  cbl: "Cobol",
  cc: "C++",
  clj: "Clojure",
  cljs: "Clojure",
  clojure: "Clojure",
  cmake: "CMake",
  cob: "Cobol",
  cobol: "Cobol",
  coffee: "CoffeeScript",
  coffeescript: "CoffeeScript",
  commonlisp: "Common Lisp",
  cpp: "C++",
  cr: "Crystal",
  crystal: "Crystal",
  cs: "C#",
  csharp: "C#",
  css: "CSS",
  cxx: "C++",
  d: "D",
  dart: "Dart",
  diff: "diff",
  dockerfile: "Dockerfile",
  erl: "Erlang",
  erlang: "Erlang",
  escript: "Erlang",
  ex: "Elixir",
  exs: "Elixir",
  elixir: "Elixir",
  f: "Fortran",
  f03: "Fortran",
  f08: "Fortran",
  f90: "Fortran",
  f95: "Fortran",
  fish: "Shell",
  for: "Fortran",
  fortran: "Fortran",
  fs: "F#",
  fsharp: "F#",
  fsx: "F#",
  go: "Go",
  golang: "Go",
  groovy: "Groovy",
  h: "C",
  ha: "Hare",
  hare: "Hare",
  haskell: "Haskell",
  hpp: "C++",
  hs: "Haskell",
  html: "HTML",
  ini: "Properties files",
  java: "Java",
  javascript: "JavaScript",
  jl: "Julia",
  js: "JavaScript",
  json: "JSON",
  json5: "JSON",
  jsonc: "JSON",
  jsx: "JSX",
  julia: "Julia",
  kt: "Kotlin",
  kotlin: "Kotlin",
  latex: "LaTeX",
  less: "LESS",
  lisp: "Common Lisp",
  lsp: "Common Lisp",
  cl: "Common Lisp",
  lua: "Lua",
  m: "Octave",
  markdown: "Markdown",
  md: "Markdown",
  ml: "OCaml",
  mli: "OCaml",
  nasm: "Gas",
  asm: "Gas",
  nginx: "Nginx",
  nim: "Nim",
  nu: "Nushell",
  nushell: "Nushell",
  ocaml: "OCaml",
  octave: "Octave",
  odin: "Odin",
  p6: "Raku",
  pas: "Pascal",
  pascal: "Pascal",
  patch: "diff",
  perl: "Perl",
  php: "PHP",
  pl: "Perl",
  powershell: "PowerShell",
  pro: "Prolog",
  prolog: "Prolog",
  proto: "ProtoBuf",
  protobuf: "ProtoBuf",
  ps1: "PowerShell",
  py: "Python",
  python: "Python",
  r: "R",
  racket: "Racket",
  raku: "Raku",
  rb: "Ruby",
  rkt: "Racket",
  rs: "Rust",
  rscript: "R",
  ruby: "Ruby",
  rust: "Rust",
  s: "Gas",
  sass: "Sass",
  sc: "Scala",
  scala: "Scala",
  scheme: "Scheme",
  scm: "Scheme",
  scss: "SCSS",
  sh: "Shell",
  shell: "Shell",
  sol: "Solidity",
  solidity: "Solidity",
  ss: "Scheme",
  sql: "SQL",
  sqlite: "SQLite",
  sqlite3: "SQLite",
  postgres: "PostgreSQL",
  postgresql: "PostgreSQL",
  psql: "PostgreSQL",
  plpgsql: "PostgreSQL",
  mysql: "MySQL",
  mariadb: "MariaDB SQL",
  plsql: "PLSQL",
  tsql: "MS SQL",
  mssql: "MS SQL",
  stylus: "Stylus",
  sv: "SystemVerilog",
  swift: "Swift",
  tcl: "Tcl",
  tex: "LaTeX",
  toml: "TOML",
  ts: "TypeScript",
  tsx: "TSX",
  typescript: "TypeScript",
  v: "SystemVerilog",
  vala: "Vala",
  verilog: "SystemVerilog",
  vb: "VB.NET",
  vhd: "VHDL",
  vhdl: "VHDL",
  vue: "Vue",
  wat: "WebAssembly",
  webassembly: "WebAssembly",
  xml: "XML",
  yaml: "YAML",
  yml: "YAML",
  zig: "Zig",
  zsh: "Shell",
};

const HTML_TAG = /<(?:!doctype|html|head|body|div|span|p|a|ul|ol|li|table|thead|tbody|tr|td|th|form|input|button|textarea|select|script|style|section|article|header|footer|nav|main|h[1-6]|img|br|hr|meta|link)\b[^>]*>/i;
const JS_SIGNAL = /\b(?:import|export|const|let|var|function|return|=>)\b/;

function detectShebang(firstLine: string): string | null {
  const match = firstLine.match(/^#!\s*(.+)$/);
  if (!match) return null;
  const line = match[1].toLowerCase();
  if (/\bpython(?:\d+(?:\.\d+)*)?\b/.test(line)) return "Python";
  if (/\b(?:node|deno|bun)\b/.test(line)) return "JavaScript";
  if (/\b(?:bash|zsh|ksh|dash|sh)\b/.test(line)) return "Shell";
  if (/\bruby\b/.test(line)) return "Ruby";
  if (/\bperl\b/.test(line)) return "Perl";
  if (/\bphp\b/.test(line)) return "PHP";
  if (/\blua\b/.test(line)) return "Lua";
  if (/\brscript\b/.test(line)) return "R";
  if (/\bjulia\b/.test(line)) return "Julia";
  if (/\b(?:pwsh|powershell)\b/.test(line)) return "PowerShell";
  if (/\bgroovy\b/.test(line)) return "Groovy";
  if (/\b(?:escript|erl)\b/.test(line)) return "Erlang";
  if (/\belixir\b/.test(line)) return "Elixir";
  if (/\bswift\b/.test(line)) return "Swift";
  if (/\bscala\b/.test(line)) return "Scala";
  if (/\bocaml\b/.test(line)) return "OCaml";
  if (/\b(?:runhaskell|runghc)\b/.test(line)) return "Haskell";
  if (/\bcrystal\b/.test(line)) return "Crystal";
  if (/\bdart\b/.test(line)) return "Dart";
  if (/\b(?:tclsh|wish)\b/.test(line)) return "Tcl";
  if (/\bracket\b/.test(line)) return "Racket";
  if (/\b(?:guile|scheme)\b/.test(line)) return "Scheme";
  if (/\b(?:clojure|bb)\b/.test(line)) return "Clojure";
  if (/\b(?:sbcl|clisp|ecl)\b/.test(line)) return "Common Lisp";
  if (/\b(?:raku|perl6)\b/.test(line)) return "Raku";
  if (/\bnu\b/.test(line)) return "Nushell";
  return null;
}

function detectFence(text: string, depth: number): string | null {
  const match = text.match(/^```([\w+#.-]*)[^\n]*\n([\s\S]*?)\n```/m)
    ?? text.match(/^~~~([\w+#.-]*)[^\n]*\n([\s\S]*?)\n~~~/m);
  if (!match) return null;
  const tag = match[1].trim().toLowerCase();
  const known = FENCE_LANGUAGES[tag];
  if (known) return known;
  const inner = match[2];
  if (inner.trim() && depth < 2) {
    const detected = detectLanguageNameFromContent(inner, depth + 1);
    if (detected) return detected;
  }
  return "Markdown";
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed || text.length > MAX_JSON) return undefined;
  if (!/^[\[{"'\d-]|^(?:true|false|null)\b/.test(trimmed)) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function looksLikeJsonWithComments(text: string): boolean {
  if (!/^[{[]/.test(text)) return false;
  if (!/"[^"\n]+"\s*:/.test(text)) return false;
  return /\/\/|\/\*|,\s*[}\]]/.test(text);
}

function looksLikeYaml(text: string): boolean {
  // Braces and line-ending semicolons are far more likely to be JavaScript,
  // CSS, or SCSS than YAML. Without this guard an indented object literal or a
  // multi-line rule gets highlighted as YAML.
  if (/[{}]/.test(text) || /;\s*$/m.test(text)) return false;
  const lines = text.split(/\r?\n/);
  const docMarker = /^\s*(?:---|\.\.\.)\s*$/m.test(text);
  const meaningful = lines
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#") && !/^(?:---|\.\.\.)$/.test(line));
  if (!meaningful.length) return false;
  const first = meaningful[0];
  const startsStructured =
    /^(?:[A-Za-z_][\w.-]*|"[^"]+"|'[^']+')\s*:/.test(first)
    || /^-\s+\S/.test(first)
    || docMarker;
  if (!startsStructured) return false;
  const keyLines = lines.filter((line) =>
    /^\s*(?:[A-Za-z_][\w.-]*|"[^"]+"|'[^']+')\s*:(?:[ \t]+|$)/.test(line)
    && !/^\s*(?:https?|ftp|file|mailto):/i.test(line)
  );
  const listLines = lines.filter((line) => /^\s*-\s+\S/.test(line));
  const nested = lines.some((line) => /^\s{2,}\S/.test(line));
  if (keyLines.length >= 1 && listLines.length >= 1 && nested) return true;
  if (keyLines.length >= 2 && (docMarker || nested || listLines.length > 0)) return true;
  if (keyLines.length >= 2 && /^\s*#/m.test(text)) return true;
  return docMarker && keyLines.length > 0;
}

function looksLikeProperties(text: string): boolean {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() && !/^\s*[#;!]/.test(line));
  if (lines.length < 2) return false;
  const assignments = lines.filter((line) => /^\s*[A-Za-z_][\w.-]*\s*=\s*\S/.test(line));
  if (assignments.length < 2) return false;
  return lines.every((line) =>
    /^\s*[A-Za-z_][\w.-]*\s*=\s*.*$/.test(line) || /^\s*[#;!]/.test(line)
  );
}

function looksLikeMarkdown(text: string): boolean {
  const headings = text.match(/^#{1,6}[ \t]+\S/gm)?.length ?? 0;
  const cue =
    /^```[\w+-]*[ \t]*$/m.test(text)
    || /!\[[^\]]*\]\([^)]+\)/.test(text)
    || /\]\([^)\s]+\)/.test(text)
    || /^\s*>\s+\S/m.test(text)
    || /^\s*[-*+]\s+\[[ xX]\]/m.test(text)
    || /\*\*[^*\n]+\*\*/.test(text);
  if (headings >= 1 && cue) return true;
  if (headings >= 2 && /^\s*[-*+]\s+\S/m.test(text)) return true;
  return false;
}

function looksLikeJsx(text: string): boolean {
  if (!JS_SIGNAL.test(text)) return false;
  return /<([A-Z][\w.]*|[a-z][\w-]*)(?:\s+[^<>]*)?\/>/.test(text)
    || /<([A-Z][\w.]*|[a-z][\w-]*)(?:\s+[^<>]*)?>[\s\S]*?<\/\1>/.test(text)
    || /<>\s*[\s\S]*?<\/>/.test(text);
}

function looksTypeScript(text: string): boolean {
  return /^\s*(?:export\s+)?(?:declare\s+)?interface\s+\w+/m.test(text)
    || /^\s*(?:export\s+)?type\s+\w+\s*=/m.test(text)
    || /^\s*(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+\w+\s*:\s*[A-Za-z_[{]/m.test(text)
    || /\b(?:function|const|let|var)\s+\w+\s*\([^)]*:\s*(?:string|number|boolean|void|unknown|any|never|object|bigint|symbol)\b/.test(text)
    || /\)\s*:\s*[A-Za-z_][\w.<>[\]| ]*\s*(?:=>|\{)/.test(text)
    || /\bReact\.(?:FC|Component|ReactNode|Props|CSSProperties)\b|\b(?:FC|ReactNode)\b\s*[=:<>]/.test(text)
    || /\b(?:string|number|boolean|unknown|any|never)\s*\[\]/.test(text)
    || /\bas\s+(?:const|string|number|boolean|unknown|any)\b/.test(text)
    || /^\s*(?:export\s+)?enum\s+\w+/m.test(text)
    || /\bimplements\s+\w+/.test(text)
    || /\b(?:private|public|protected|readonly)\s+\w+\s*:/.test(text)
    || /\bdeclare\s+(?:const|let|var|function|module|global)\b/.test(text)
    || /\bsatisfies\b/.test(text);
}

function looksLikeCFamily(text: string): string | null {
  // Java, C#, and Dart share braces and `Type name(...)` signatures with C.
  if (/^\s*import\s+(?:java|javax)\.[\w.*]+\s*;/m.test(text) || /\bSystem\.out\./.test(text)) return null;
  if (/^\s*using\s+System\b/m.test(text) || /\bConsole\.(?:Write|Read)/.test(text)) return null;
  if (/^\s*import\s+['"]/m.test(text)) return null;
  const hasInclude = /^#include\s*[<"]/m.test(text) || /^#define\s+\w+/m.test(text);
  const hasObjectiveC = /@(?:interface|implementation|protocol|property|synthesize|autoreleasepool)\b|#import\s*[<"]/m.test(text);
  const hasCpp = /\bstd::|\bcout\b|\bcin\b|\btemplate\s*<|\bnamespace\s+\w+|\bclass\s+\w+(?:\s*[:{])|\bpublic\s*:|\bprivate\s*:|\bprotected\s*:|\busing\s+namespace\b|\bnullptr\b|\bconstexpr\b/.test(text);
  if (hasObjectiveC) return hasCpp ? "Objective-C++" : "Objective-C";
  if (hasInclude || /\b(?:int|void|char|float|double|long|short|unsigned)\s+\w+\s*\([^;{}]*\)\s*\{/.test(text)) {
    return hasCpp ? "C++" : "C";
  }
  return null;
}

function looksLikeCSharp(text: string): boolean {
  if (/^\s*using\s+System(?:\.\w+)*\s*;/m.test(text) || /\bConsole\.(?:Write|Read)/.test(text)) return true;
  if (/\bget;\s*set;|\binit;\s*set;|\[(?:Serializable|SerializeField|Attribute)\b/.test(text)) return true;
  return /^\s*namespace\s+[\w.]+/m.test(text)
    && /\b(?:public|private|internal|protected)\s+(?:sealed\s+|static\s+|partial\s+|abstract\s+)*(?:class|interface|struct|record|enum)\b/.test(text);
}

function looksLikeJava(text: string): boolean {
  if (/^\s*import\s+java\.[\w.*]+\s*;/m.test(text) || /\bSystem\.out\.print/.test(text)) return true;
  if (/\bpublic\s+static\s+void\s+main\s*\(\s*String\s*\[\]/.test(text)) return true;
  return /^\s*package\s+[\w.]+\s*;/m.test(text)
    && /\b(?:public|private|protected)\s+(?:static\s+|final\s+|abstract\s+)*(?:class|interface|enum|record)\b/.test(text);
}

function looksLikeKotlin(text: string): boolean {
  if (/\bdata\s+class\b|\bcompanion\s+object\b|\bwhen\s*\(|\bfun\s+\w+\s*\(/.test(text)) return true;
  return /\b(?:val|var)\s+\w+\s*:\s*[A-Z]\w*/.test(text)
    && /\b(?:fun|object|class)\b/.test(text)
    && !/^\s*def\b/m.test(text)
    && !/\bfunc\b/.test(text);
}

function looksLikeSwift(text: string): boolean {
  if (/^\s*import\s+(?:Foundation|UIKit|SwiftUI|AppKit|Combine)\b/m.test(text)) return true;
  // A bare `func name() {` is also valid Go, so require a Swift-style return
  // arrow or typed parameter label rather than matching every brace body.
  if (/\bfunc\s+\w+\s*\([^)]*\)\s*->\s*[A-Za-z_[{(]/.test(text)) return true;
  if (/\bfunc\s+\w+\s*\([^)]*\b\w+\s*:\s*[A-Z]\w*/.test(text)) return true;
  if (/\bguard\s+let\b|\bif\s+let\b|\bstruct\s+\w+\s*:\s*View\b|@(?:State|Binding|Published|ObservedObject)\b/.test(text)) return true;
  return /\blet\s+\w+\s*:\s*[A-Z]\w*/.test(text) && /\b(?:func|struct|class|enum)\b/.test(text);
}

function looksLikeScala(text: string): boolean {
  if (/\bobject\s+\w+\s+extends\s+(?:App|Application)\b|^\s*def\s+\w+\s*\([^)]*\)\s*(?::\s*[\w[\], .]+)?\s*=/m.test(text)) return true;
  if (/\bcase\s+class\b|\btrait\s+\w+|\bimplicit\s+(?:val|def|class)\b/.test(text)) return true;
  return /\bval\s+\w+\s*:\s*(?:Int|String|Long|Double|Boolean|List|Seq|Map|Option)\b/.test(text)
    && /\b(?:def|object|class|trait)\b/.test(text);
}

function looksLikeDart(text: string): boolean {
  return /^\s*import\s+['"](?:package:|dart:)/m.test(text)
    || /\bvoid\s+main\s*\(/.test(text)
    || /@override\b|\b(?:Stateless|Stateful)Widget\b|\bWidget\s+build\s*\(/.test(text);
}

function looksLikeGroovy(text: string): boolean {
  if (/^\s*def\s+\w+\s*\([^)]*\)\s*\{/m.test(text)) return true;
  if (/\bdef\s+\w+/.test(text) && /\bprintln\b|\bclass\s+\w+\s*\{/.test(text)) return true;
  return /@Grab\b|\bpipeline\s*\{|\bnode\s*\{/.test(text);
}

function looksLikeVbNet(text: string): boolean {
  if (/^\s*Imports\s+System(?:\.\w+)*/m.test(text)) return true;
  return /^\s*(?:Module|Class)\s+\w+/m.test(text)
    && /\b(?:Sub|Function)\s+\w+\s*\(/.test(text)
    && /\bEnd\s+(?:Sub|Function|Module|Class)\b/.test(text);
}

function looksLikeVbScript(text: string): boolean {
  return /\b(?:WScript|CreateObject|MsgBox)\b|\bOn\s+Error\s+Resume\s+Next\b/i.test(text)
    && /\bDim\s+\w+/i.test(text);
}

function looksLikeRust(text: string): boolean {
  return /^\s*(?:pub\s+)?fn\s+\w+\s*\(/m.test(text)
    || /^\s*use\s+(?:std|crate|super|self)::/m.test(text)
    || /^\s*impl(?:<[^>]*>)?\s+\w+/m.test(text)
    || /^\s*let\s+mut\s+/m.test(text)
    || /^\s*#!\[|^\s*#\[derive\(/m.test(text)
    || /^\s*(?:pub\s+)?struct\s+\w+|^\s*(?:pub\s+)?enum\s+\w+/m.test(text);
}

function looksLikeGo(text: string): boolean {
  return /^\s*package\s+[a-z]\w*\s*$/m.test(text)
    || /^\s*func\s+(?:\([^)]*\)\s*)?\w+\s*\(/m.test(text)
    || /^\s*import\s*\(/m.test(text)
    || /\bgo\s+func\b/.test(text);
}

function looksLikeD(text: string): boolean {
  return /^\s*import\s+std(?:\.\w+)*\s*;/m.test(text)
    || /^\s*module\s+[\w.]+\s*;/m.test(text)
    || (/\bvoid\s+main\s*\(/.test(text) && /^\s*import\s+[\w.]+\s*;/m.test(text));
}

function looksLikePython(text: string): boolean {
  if (/if\s+__name__\s*==\s*['"]__main__['"]/.test(text)) return true;
  if (/^\s*from\s+__future__\s+import\b/m.test(text)) return true;
  if (/^\s*def\s+__\w+__\s*\(/m.test(text)) return true;
  const block = /^\s*(?:async\s+)?def\s+\w+\s*\([^)]*\)\s*(?:->\s*[^:]+)?:\s*$/m.test(text)
    || /^\s*class\s+\w+(?:\([^)]*\))?\s*:\s*$/m.test(text);
  if (block && !/;\s*$/m.test(text) && !/^\s*end\s*$/m.test(text)) return true;
  const imports = /^\s*from\s+[\w.]+\s+import\s+/m.test(text)
    || /^\s*import\s+[\w.]+(?:\s+as\s+\w+)?\s*$/m.test(text);
  const control = /^\s*(?:elif\s+.+:|else\s*:|except(?:\s+[^:]+)?\s*:|finally\s*:|with\s+.+:|try\s*:)/m.test(text);
  if (imports && control) return true;
  return imports && !/[;{}]/.test(text.slice(0, 500));
}

function looksLikeCrystal(text: string): boolean {
  if (!/\bdef\b/.test(text) || !/\bend\b/.test(text)) return false;
  return /^\s*require\s+["']/m.test(text)
    || /\b(?:property|getter|setter|record|macro|alias)\s+\w+/.test(text)
    || /\bdef\s+\w+\s*\([^)]*:\s*[A-Z]\w*/.test(text);
}

function looksLikeRuby(text: string): boolean {
  if (/^\s*def\s+[\w.]+[?!]?(?:\s*\([^)]*\))?\s*$/m.test(text) && /^\s*end\s*$/m.test(text)) return true;
  if (/\b(?:puts|require|attr_(?:accessor|reader|writer))\b/.test(text) && /^\s*end\s*$/m.test(text)) return true;
  return /\bdo\s*\|[^|]*\|/.test(text) && /^\s*end\s*$/m.test(text);
}

function looksLikePerl(text: string): boolean {
  return /^\s*use\s+(?:strict|warnings)\s*;/m.test(text)
    || /\bmy\s+[$@%]\w+/.test(text)
    || /^\s*sub\s+\w+\s*\{/m.test(text)
    || /=~\s*[mqs]?\//.test(text);
}

function looksLikeLua(text: string): boolean {
  if (/^\s*local\s+(?:function\s+)?\w+/m.test(text)) return true;
  return /\bfunction\s+[\w.:]*\s*\([^)]*\)/.test(text)
    && /\bend\b/.test(text)
    && /\b(?:nil|~=|require|math\.|table\.|io\.|string\.)\b/.test(text);
}

function looksLikePowerShell(text: string): boolean {
  return /^\s*param\s*\(/m.test(text)
    || /\b(?:Write-Host|Write-Output|Get-\w+|Set-\w+|New-\w+|Remove-\w+)\b/.test(text)
    || /\$env:\w+/i.test(text)
    || /^\s*function\s+[A-Za-z]+-[A-Za-z]+\b/m.test(text);
}

function looksLikeShell(text: string): boolean {
  const strong = /^\s*(?:fi|esac|done)\s*$/m.test(text)
    || /^\s*(?:if|while|until|for)\s+\[\[?\s/m.test(text)
    || /^\s*(?:export|local|readonly|declare)\s+\w+=/m.test(text)
    || /^\s*\w+\s*\(\)\s*\{/m.test(text);
  if (strong) return true;
  const cues = [
    /\$\{?\w+\}?/.test(text),
    /^\s*echo\s+/m.test(text),
    /^\s*(?:then|do)\s*$/m.test(text),
    /\/dev\/null|\|\s*(?:grep|awk|sed|sort|head|tail)\b/.test(text),
  ].filter(Boolean).length;
  return cues >= 2;
}

function looksLikeR(text: string): boolean {
  return /<-/.test(text)
    || /\b(?:library|require)\s*\(/.test(text)
    || /\b(?:data\.frame|ggplot|read\.csv|read\.table)\s*\(/.test(text)
    || /%>%/.test(text);
}

function looksLikeJulia(text: string): boolean {
  if (/\bmutable\s+struct\b|\busing\s+[A-Z]\w*/.test(text) && /\bend\b/.test(text)) return true;
  return /\bfunction\s+\w+\s*\([^)]*\)/.test(text)
    && /\bend\b/.test(text)
    && /::\s*\w+|println\s*\(/.test(text);
}

function looksLikeOctave(text: string): boolean {
  return /^\s*function\s+(?:(?:\[[^\]]*\]|\w+)\s*=\s*)?\w+\s*\(/m.test(text)
    && /\bend\b/.test(text)
    && /^\s*%/m.test(text);
}

function looksLikeHaskell(text: string): boolean {
  return /^\s*module\s+\w+.*\bwhere\b/m.test(text)
    || /^\s*import\s+(?:qualified\s+)?[A-Z]\w*/m.test(text)
    || /^\s*main\s*::\s*IO\b/m.test(text)
    || /\bdata\s+\w+(?:\s+\w+)*\s*=|\bderiving\b/.test(text);
}

function looksLikeErlang(text: string): boolean {
  return /^\s*-(?:module|export|behaviou?r|record)\s*\(/m.test(text);
}

function looksLikeClojure(text: string): boolean {
  return /^\s*\((?:ns|defn|defmacro|def|require)\s/m.test(text);
}

function looksLikeCommonLisp(text: string): boolean {
  return /^\s*\((?:defun|defmacro|defvar|defparameter|in-package)\s/m.test(text);
}

function looksLikeScheme(text: string): boolean {
  return /^\s*\((?:define|lambda|let|let\*|letrec)\s/m.test(text) || /^\s*#lang\s/m.test(text);
}

function looksLikeFSharp(text: string): boolean {
  return /\bprintfn\b|\|>|\blet\s+mutable\b/.test(text)
    || (/^\s*namespace\s+[A-Z]\w*/m.test(text) && /^\s*(?:open|module)\s+/m.test(text));
}

function looksLikeOCaml(text: string): boolean {
  if (/;;/.test(text) || /^\s*let\s+rec\b/m.test(text)) return true;
  if (/^\s*module\s+\w+\s*=\s*struct\b/m.test(text)) return true;
  return /^\s*(?:open|module)\s+[A-Z]\w*/m.test(text) && /\bmatch\b[\s\S]*\bwith\b/.test(text);
}

function looksLikeScss(text: string): boolean {
  if (!/\{/.test(text)) return false;
  return /\$[\w-]+\s*:\s*[^;\n]+;/.test(text)
    || /@(?:mixin|include|extend|if|for|each|while|function)\b/.test(text)
    || /%[\w-]+\s*\{/.test(text);
}

function looksLikeLess(text: string): boolean {
  if (!/\{/.test(text)) return false;
  return /@[\w-]+\s*:\s*[^;\n]+;/.test(text)
    || /@import\s*\(/.test(text)
    || (/\.[\w-]+\s*\([^)]*\)\s*;/.test(text) && /\{/.test(text));
}

function looksLikeSass(text: string): boolean {
  return !/\{/.test(text) && /\$[\w-]+\s*:\s*[^;\n]+$/m.test(text);
}

function looksLikeStylus(text: string): boolean {
  // Keep the colon on one line and require a value after it. Assembly labels
  // like `_start:` would otherwise look like stylus properties.
  const declarations = text.match(/^[ \t]*[A-Za-z-][\w-]*[ \t]*:[ \t]+[^;{}\n]+$/gm)?.length ?? 0;
  return !/\{/.test(text)
    && declarations > 0
    && !/^\s*(?:def|class|function|import|from)\b/m.test(text);
}

function looksLikeCss(text: string): boolean {
  const declarations = text.match(/[a-z-]+\s*:\s*[^;{}\n]+;/gm)?.length ?? 0;
  const selector = /^\s*(?:[.#]?[A-Za-z][\w-]*)(?:[\s>+~]+[.#]?[\w-]+)*\s*\{/m.test(text);
  if (selector && declarations >= 2) return true;
  return /^\s*@(?:media|import|font-face|keyframes|supports)\b/m.test(text) && /\{/.test(text);
}

function looksLikeVhdl(text: string): boolean {
  return /\blibrary\s+ieee\s*;/i.test(text)
    || /\bentity\s+\w+\s+is\b/i.test(text)
    || /\barchitecture\s+\w+\s+of\s+\w+\s+is\b/i.test(text);
}

function looksLikeVerilog(text: string): boolean {
  return (/^\s*module\s+\w+\s*(?:\(|;)/m.test(text) && /\bendmodule\b/.test(text))
    || /\balways\s*@\s*\(/.test(text)
    || /\bassign\s+\w+\s*=/.test(text);
}

function looksLikeGas(text: string): boolean {
  return /\.(?:globl|global|section|text|data)\b/.test(text)
    && /\b(?:mov|push|pop|call|ret|lea|jmp)\b/.test(text);
}

function looksLikeFortran(text: string): boolean {
  return /^\s*(?:program|subroutine|module)\s+\w+/im.test(text)
    && /\bimplicit\s+none\b/i.test(text);
}

function looksLikePascal(text: string): boolean {
  return /^\s*program\s+\w+\s*;/im.test(text)
    && /\bbegin\b/i.test(text)
    && /\bend\./i.test(text);
}

function looksLikeProlog(text: string): boolean {
  return /^\s*:-(?:\s*(?:module|dynamic|discontiguous|initialization)\b|\s*$)/m.test(text)
    || (/^\s*[a-z]\w*\s*\([^)]*\)\s*\.\s*$/m.test(text) && /\b(?:write|nl|member|append)\b/.test(text) && /:-/.test(text));
}

function looksLikeCobol(text: string): boolean {
  return /\bIDENTIFICATION\s+DIVISION\b/i.test(text)
    || (/\bPROGRAM-ID\s*\./i.test(text) && /\b(?:PROCEDURE|WORKING-STORAGE)\s+DIVISION\b/i.test(text));
}

function looksLikeSolidity(text: string): boolean {
  return /^\s*pragma\s+solidity\b/m.test(text)
    || (/\bcontract\s+\w+\s*(?:is\s+\w+\s*)?\{/.test(text) && /\bfunction\s+\w+\s*\([^)]*\)\s*(?:public|external|internal|private)\b/.test(text));
}

function looksLikeZig(text: string): boolean {
  return /@import\s*\(\s*["']std["']\s*\)/.test(text)
    || /\bpub\s+fn\s+main\s*\(\s*\)\s*![A-Za-z]/.test(text)
    || /\bstd\.debug\.print\s*\(/.test(text);
}

function looksLikeOdin(text: string): boolean {
  return /\bimport\s+["']core:[A-Za-z]/.test(text)
    || (/^\s*package\s+[a-z]\w*\s*$/m.test(text) && /\bfmt\.(?:println|printf|printfln)\s*\(/.test(text));
}

function looksLikeHare(text: string): boolean {
  // Hare imports are `use fmt;` (no `::` path segments like Rust's
  // `use std::io;`), and its entry point declares `void` or uses `:=`.
  return /^\s*use\s+(?![\w:]*::)[a-z][\w:]*\s*;/m.test(text)
    && (/\bfn\s+main\s*\(\s*\)\s*void\b/.test(text)
      || /\bfmt::/.test(text)
      || /\w+\s*:=\s*/.test(text));
}

function looksLikeElixir(text: string): boolean {
  return /\bdefmodule\s+[A-Z]\w*(?:\.[A-Z]\w*)*\s+do\b/.test(text)
    || /\bIO\.puts\s*\(/.test(text);
}

function looksLikeNim(text: string): boolean {
  return /^\s*(?:proc|func|iterator|template)\s+\w+\s*\([^)]*\)\s*(?::\s*[^=\n]+)?=\s*$/m.test(text)
    || (/^\s*import\s+(?:std\/)?[a-z]\w*/m.test(text) && /\becho\s+/.test(text) && /\b(?:proc|var|let|const)\b/.test(text));
}

function looksLikeTcl(text: string): boolean {
  return /^\s*proc\s+\w+\s*\{/.test(text)
    || (/^\s*set\s+\w+\s+\S/m.test(text) && /\bputs\s+(?:stdout\s+)?\$/.test(text));
}

function looksLikeRacket(text: string): boolean {
  return /^\s*#lang\s+racket\b/m.test(text);
}

function looksLikeAwk(text: string): boolean {
  return /^\s*BEGIN\s*\{/.test(text) && (/\$\d+\b/.test(text) || /\bprint\b/.test(text))
    || (/^\s*\/[^/\n]+\/\s*\{/.test(text) && /\$\d+\b/.test(text));
}

function looksLikeRaku(text: string): boolean {
  return /\bunit\s+sub\s+\w+/.test(text)
    || (/^\s*sub\s+MAIN\s*\(/m.test(text) && /\bsay\s+/.test(text));
}

function looksLikeNushell(text: string): boolean {
  return /^\s*def\s+[\w-]+\s*\[/m.test(text)
    || /\$env\.[A-Z_][A-Z0-9_]*\s*\|/.test(text);
}

function looksLikeSql(text: string): boolean {
  if (/^\s*SELECT\s+(?:\*|[\w."`]+(?:\s*,\s*[\w."`]+)*|(?:COUNT|SUM|AVG|MIN|MAX)\s*\([^)]*\))\s+FROM\b/im.test(text)) return true;
  if (/^\s*WITH\s+(?:RECURSIVE\s+)?\w+\s+AS\s*\(/im.test(text) && /\bSELECT\b/i.test(text)) return true;
  if (/^\s*INSERT\s+INTO\s+[\w."`]+/im.test(text)) return true;
  if (/^\s*UPDATE\s+[\w."`]+\s+SET\b/im.test(text)) return true;
  if (/^\s*DELETE\s+FROM\s+[\w."`]+/im.test(text)) return true;
  return /^\s*(?:CREATE|ALTER|DROP)\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|INDEX|DATABASE|SCHEMA|FUNCTION|PROCEDURE|TRIGGER)\b/im.test(text);
}

// SQL dialects share most keywords, so pick the strongest local marker instead
// of leaving every dialect on the generic SQL highlighter.
function detectSqlDialect(text: string): string {
  if (/\bPRAGMA\b|\bAUTOINCREMENT\b|\bWITHOUT\s+ROWID\b/i.test(text)) return "SQLite";
  if (/\bAUTO_INCREMENT\b|\bENGINE\s*=\s*\w+/i.test(text)) return "MySQL";
  if (/\bSERIAL\b|\bBIGSERIAL\b|\bRETURNING\b|\bILIKE\b|\bJSONB\b|\binformation_schema\b/i.test(text)) return "PostgreSQL";
  if (/\bVARCHAR2\b|\bROWNUM\b|\bDUAL\b|\bPL\/SQL\b/i.test(text)) return "PLSQL";
  if (/\bNVARCHAR\b|\bIDENTITY\s*\(|\bGO\s*$/im.test(text)) return "MS SQL";
  return "SQL";
}

function looksLikeJavaScript(text: string): boolean {
  return /^\s*(?:import\s+(?:[\w*{},\s]+\s+from\s+)?['"]|export\s+(?:default|const|let|var|function|class|\{)|const\s+\w+\s*=|let\s+\w+\s*=|var\s+\w+\s*=)/m.test(text)
    || /\bfunction\s+\w*\s*\([^)]*\)\s*\{/.test(text)
    || /=>\s*[{(\w'"]/.test(text)
    || /\bconsole\.(?:log|error|warn|info)\s*\(/.test(text)
    || /\b(?:document|window|globalThis)\.\w+/.test(text)
    || /\brequire\s*\(\s*['"]/.test(text)
    || /\bmodule\.exports\b/.test(text);
}

export function detectLanguageNameFromContent(input: string, depth = 0): string | null {
  const text = input.length > MAX_SAMPLE ? input.slice(0, MAX_SAMPLE) : input;
  const trimmed = text.replace(/^\uFEFF/, "").trimStart();
  if (!trimmed) return null;

  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? "";
  const shebang = detectShebang(firstLine);
  if (shebang) return shebang;

  const fence = detectFence(trimmed, depth);
  if (fence) return fence;

  if (/^<\?php\b/i.test(trimmed)) return "PHP";
  if (/^<!doctype\s+html\b/i.test(trimmed) || /^<html(?:\s|>)/i.test(trimmed)) return "HTML";
  if (/^<\?xml\b/i.test(trimmed) || /^<svg(?:\s|>)/i.test(trimmed) || /^<rss(?:\s|>)/i.test(trimmed)) return "XML";

  const json = parseJson(input);
  if (json !== undefined) {
    return json && typeof json === "object" && !Array.isArray(json) && "@context" in json
      ? "JSON-LD"
      : "JSON";
  }
  if (looksLikeJsonWithComments(trimmed)) return "JSON";

  if (/<template[\s>]/i.test(trimmed) && /\b(?:v-if|v-else|v-for|v-model|v-bind|v-on|:class|:style|@click)\b/.test(trimmed)) return "Vue";
  if (/<[a-z][\w-]*(?:\s+[^>]*)?>/i.test(trimmed)
    && /(?:\[\(?\w+\)?\]|\(\w+\)=|\*ng(?:If|For|Switch|Class))\s*=/.test(trimmed)) return "Angular Template";
  if (/{%\s*(?:extends|block|include|for|if)\b/.test(trimmed) || /\{\{\s*[\w.]+\s*\|/.test(trimmed)) return "Jinja";
  if (/{%\s*(?:assign|unless|case|when|capture)\b/.test(trimmed)) return "Liquid";

  if (HTML_TAG.test(trimmed) && (/<script[\s>]|<style[\s>]/i.test(trimmed) || !JS_SIGNAL.test(trimmed))) return "HTML";
  if (looksLikeJsx(trimmed)) return looksTypeScript(trimmed) ? "TSX" : "JSX";

  if (looksLikeMarkdown(text)) return "Markdown";

  if (/^\[\[?[A-Za-z0-9_.-]+\]\]?\s*$/m.test(trimmed) && /^\s*[A-Za-z0-9_.-]+\s*=\s*/m.test(trimmed)) return "TOML";
  if (looksLikeYaml(trimmed)) return "YAML";
  if (looksLikeProperties(trimmed)) return "Properties files";

  if (/^\s*(?:MATCH|OPTIONAL\s+MATCH)\s*\(/im.test(trimmed) && /\bRETURN\b/.test(trimmed)) return "Cypher";
  if (/^\s*PREFIX\s+\w+:\s*<[^>]+>/im.test(trimmed) && /\bSELECT\b/.test(trimmed)) return "SPARQL";
  if (looksLikeSql(trimmed)) return detectSqlDialect(trimmed);

  if (/^\s*syntax\s*=\s*["']proto[23]["']/im.test(trimmed) || /^\s*(?:message|service|enum)\s+\w+\s*\{/m.test(trimmed)) return "ProtoBuf";
  if (/^diff --git\b/m.test(trimmed) || /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(trimmed)) return "diff";
  if (/^(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+\S+\s+HTTP\/\d(?:\.\d)?\s*$/m.test(trimmed) || /^HTTP\/\d(?:\.\d)?\s+\d{3}\b/m.test(trimmed)) return "HTTP";
  if (/^\s*\(module\b/.test(trimmed) && /\(func\b/.test(trimmed)) return "WebAssembly";
  if (/^FROM\s+\S+/im.test(trimmed)) {
    if (/^\s*(?:RUN|COPY|ADD|CMD|ENTRYPOINT|ENV|ARG|WORKDIR|EXPOSE|VOLUME|USER)\s+\S+/m.test(trimmed)) return "Dockerfile";
  }
  if (/^\s*(?:server|events|http|location|upstream)\s*(?:[^\n{]*)\{/m.test(trimmed)
    && /\b(?:listen|server_name|proxy_pass)\b/.test(trimmed)) return "Nginx";
  if (/^\s*(?:cmake_minimum_required|project|add_executable|add_library|target_link_libraries|find_package)\s*\(/im.test(trimmed)) return "CMake";
  if (/^\s*(?:Feature|Scenario|Scenario Outline|Background)\s*:/m.test(trimmed)) return "Gherkin";
  if (/\\documentclass\b|\\begin\{(?:document|equation|align|itemize|enumerate)\}|\\usepackage\b/.test(trimmed)) return "LaTeX";
  if (/^\s*doctype\s+html\s*$/im.test(trimmed) && /^\s*(?:html|head|body)\s*$/im.test(trimmed)) return "Pug";

  // Strong, low-ambiguity markers first: these languages share `fn`/`package`
  // shapes with Rust and Go, so their distinctive syntax must win the order.
  if (looksLikeProlog(trimmed)) return "Prolog";
  if (looksLikeCobol(trimmed)) return "Cobol";
  if (looksLikeSolidity(trimmed)) return "Solidity";
  if (looksLikeZig(trimmed)) return "Zig";
  if (looksLikeOdin(trimmed)) return "Odin";
  if (looksLikeHare(trimmed)) return "Hare";

  const cFamily = looksLikeCFamily(trimmed);
  if (cFamily) return cFamily;

  if (looksLikeRust(trimmed)) return "Rust";
  // Swift and Go share `func name(...)`; Swift has stronger markers, so check
  // it first while Go keeps falling through to its package/import rules.
  if (looksLikeSwift(trimmed)) return "Swift";
  if (looksLikeGo(trimmed)) return "Go";
  if (looksLikeD(trimmed)) return "D";

  if (looksLikeCSharp(trimmed)) return "C#";
  if (looksLikeJava(trimmed)) return "Java";
  if (looksLikeScala(trimmed)) return "Scala";
  if (looksLikeKotlin(trimmed)) return "Kotlin";
  if (looksLikeDart(trimmed)) return "Dart";
  if (looksLikeGroovy(trimmed)) return "Groovy";
  if (looksLikeVbNet(trimmed)) return "VB.NET";
  if (looksLikeVbScript(trimmed)) return "VBScript";

  if (looksLikeHaskell(trimmed)) return "Haskell";
  // Elixir's `IO.puts`/`def ... end` shape is Ruby-like, so its unique
  // `defmodule ... do` marker must be checked before the Ruby detector.
  if (looksLikeElixir(trimmed)) return "Elixir";
  if (looksLikeNim(trimmed)) return "Nim";
  if (looksLikeTcl(trimmed)) return "Tcl";
  if (looksLikeAwk(trimmed)) return "Awk";
  if (looksLikeRaku(trimmed)) return "Raku";
  if (looksLikeNushell(trimmed)) return "Nushell";
  if (looksLikePython(trimmed)) return "Python";
  if (looksLikeCrystal(trimmed)) return "Crystal";
  if (looksLikeRuby(trimmed)) return "Ruby";
  if (looksLikePerl(trimmed)) return "Perl";
  if (looksLikeLua(trimmed)) return "Lua";
  if (looksLikePowerShell(trimmed)) return "PowerShell";
  if (looksLikeShell(trimmed)) return "Shell";
  if (looksLikeFSharp(trimmed)) return "F#";
  if (looksLikeOCaml(trimmed)) return "OCaml";
  if (looksLikeErlang(trimmed)) return "Erlang";
  if (looksLikeClojure(trimmed)) return "Clojure";
  if (looksLikeCommonLisp(trimmed)) return "Common Lisp";
  if (looksLikeRacket(trimmed)) return "Racket";
  if (looksLikeScheme(trimmed)) return "Scheme";
  if (looksLikeR(trimmed)) return "R";
  if (looksLikeJulia(trimmed)) return "Julia";
  if (looksLikeOctave(trimmed)) return "Octave";

  if (looksLikeScss(trimmed)) return "SCSS";
  if (looksLikeLess(trimmed)) return "LESS";
  if (looksLikeSass(trimmed)) return "Sass";
  if (looksLikeStylus(trimmed)) return "Stylus";
  if (looksLikeCss(trimmed)) return "CSS";

  if (looksLikeVhdl(trimmed)) return "VHDL";
  if (looksLikeVerilog(trimmed)) return "SystemVerilog";
  if (looksLikeGas(trimmed)) return "Gas";
  if (looksLikeFortran(trimmed)) return "Fortran";
  if (looksLikePascal(trimmed)) return "Pascal";

  if (looksTypeScript(trimmed)) return "TypeScript";
  if (looksLikeJavaScript(trimmed)) return "JavaScript";
  return null;
}

// Extensions whose catalogue entry is ambiguous. For example `.h` is mapped to
// C by CodeMirror, but a header full of `std::` and templates is C++.
export function refineLanguageByContent(name: string, input: string): string | null {
  const text = input.length > MAX_SAMPLE ? input.slice(0, MAX_SAMPLE) : input;
  const cpp = /\bstd::|\bcout\b|\bcin\b|\btemplate\s*</.test(text);
  if (name === "C" && cpp) return "C++";
  if (name === "Objective-C" && cpp) return "Objective-C++";
  if (name === "SQL") {
    const dialect = detectSqlDialect(text);
    return dialect === "SQL" ? null : dialect;
  }
  return null;
}
