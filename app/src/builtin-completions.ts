// Built-in completion candidates that need no language server: keyword and
// snippet starters per language family, plus document-word suggestions.
// The LSP source (when a server is installed) still wins on quality; these
// make Tab-to-accept useful everywhere, including exotic run languages.

import { snippetCompletion, type Completion } from "@codemirror/autocomplete";

interface SnippetSpec {
  label: string;
  detail: string;
  body: string;
}

const keyword = (word: string): Completion => ({ label: word, type: "keyword" });
const fn = (label: string, body: string): SnippetSpec => ({ label, detail: "snippet", body });

const PYTHON: Array<string | SnippetSpec> = [
  "import", "from", "def", "class", "return", "if", "else", "elif", "for", "while",
  "try", "except", "finally", "with", "as", "lambda", "yield", "raise", "assert",
  "pass", "break", "continue", "in", "is", "not", "and", "or", "None", "True", "False",
  "print", "len", "range", "str", "int", "float", "list", "dict", "set", "tuple",
  fn("main guard", 'if __name__ == "__main__":\n\t${0}'),
  fn("def function", "def ${1:name}(${2}):\n\t${0}"),
  fn("for loop", "for ${1:item} in ${2:iterable}:\n\t${0}"),
  fn("try/except", "try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${0}"),
];

const JS_LIKE: Array<string | SnippetSpec> = [
  "const", "let", "var", "function", "return", "if", "else", "for", "while", "new",
  "class", "extends", "import", "export", "default", "async", "await", "try", "catch",
  "throw", "typeof", "instanceof", "switch", "case", "break", "continue", "this",
  "console.log", "Math.floor", "JSON.parse", "JSON.stringify", "Array.isArray",
  fn("function", "function ${1:name}(${2}) {\n\t${0}\n}"),
  fn("arrow function", "const ${1:name} = (${2}) => {\n\t${0}\n};"),
  fn("for loop", "for (let ${1:i} = 0; ${1:i} < ${2:count}; ${1:i}++) {\n\t${0}\n}"),
  fn("try/catch", "try {\n\t${1}\n} catch (${2:error}) {\n\t${0}\n}"),
];

const RUST: Array<string | SnippetSpec> = [
  "fn", "let", "mut", "pub", "struct", "enum", "impl", "trait", "match", "use",
  "mod", "return", "if", "else", "for", "while", "loop", "break", "continue",
  "Some", "None", "Ok", "Err", "Result", "Option", "Vec", "String", "println!",
  "eprintln!", "format!", "vec!", "self", "Self", "crate", "const", "static",
  fn("main fn", "fn main() {\n\t${0}\n}"),
  fn("println macro", 'println!("${1:message}");'),
  fn("test fn", "#[test]\nfn ${1:test_name}() {\n\t${0}\n}"),
];

const GO: Array<string | SnippetSpec> = [
  "package", "import", "func", "var", "const", "type", "struct", "interface",
  "return", "if", "else", "for", "range", "go", "defer", "select", "case",
  "switch", "break", "continue", "map", "chan", "nil", "true", "false",
  "fmt.Println", "fmt.Printf",
  fn("main func", "func main() {\n\t${0}\n}"),
  fn("func", "func ${1:name}(${2}) {\n\t${0}\n}"),
];

const C_FAMILY: Array<string | SnippetSpec> = [
  "int", "void", "char", "float", "double", "long", "short", "unsigned", "const",
  "static", "struct", "class", "public", "private", "protected", "virtual",
  "return", "if", "else", "for", "while", "do", "switch", "case", "break",
  "continue", "sizeof", "typedef", "namespace", "using", "template", "new", "delete",
  "std::cout", "std::cin", "std::string", "std::vector", "printf", "scanf",
  "System.out.println",
  fn("main function", "int main(${1:int argc, char *argv[]}) {\n\t${0}\n\treturn 0;\n}"),
  fn("include guard style header", '#include <${1:stdio.h}>\n\n${0}'),
];

const SHELL: Array<string | SnippetSpec> = [
  "echo", "printf", "cd", "pwd", "ls", "mkdir", "rm", "cp", "mv", "touch", "cat",
  "grep", "sed", "awk", "sort", "head", "tail", "chmod", "export", "local",
  "source", "exit", "return", "shift", "test",
  fn("if statement", "if [ ${1:condition} ]; then\n\t${0}\nfi"),
  fn("for loop", "for ${1:item} in ${2:list}; do\n\t${0}\ndone"),
  fn("function", "${1:name}() {\n\t${0}\n}"),
];

const JVM: Array<string | SnippetSpec> = [
  "public", "private", "protected", "class", "interface", "extends", "implements",
  "static", "void", "int", "long", "double", "boolean", "String", "return", "if",
  "else", "for", "while", "new", "this", "super", "try", "catch", "throw", "throws",
  "final", "abstract", "enum", "package", "import", "val", "var", "fun", "object",
  "companion", "data",
  "System.out.println", "println",
  fn("main method", "public static void main(String[] args) {\n\t${0}\n}"),
  fn("psvm", "public static void main(String[] args) {\n\t${0}\n}"),
];

const WEB: Array<string | SnippetSpec> = [
  "div", "section", "article", "header", "footer", "main", "nav", "form", "input",
  "button", "table", "ul", "li", "a", "span", "p",
  fn("html skeleton", "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n\t<meta charset=\"UTF-8\" />\n\t<title>${1:Title}</title>\n</head>\n<body>\n\t${0}\n</body>\n</html>"),
  fn("div", "<div>\n\t${0}\n</div>"),
];

const BY_LANGUAGE: Array<{ match: RegExp; items: Array<string | SnippetSpec> }> = [
  { match: /python/, items: PYTHON },
  { match: /^(javascript|typescript|jsx|tsx)$/, items: JS_LIKE },
  { match: /rust/, items: RUST },
  { match: /^go$/, items: GO },
  { match: /^(c|c\+\+|objective-c|objective-c\+\+)$/, items: C_FAMILY },
  { match: /^(shell|bash|zsh|fish)$/, items: SHELL },
  { match: /^(java|kotlin|scala|groovy)$/, items: JVM },
  { match: /^html$/, items: WEB },
];

export function builtinCompletionsFor(languageName: string): Completion[] {
  const name = languageName.trim().toLowerCase();
  const entry = BY_LANGUAGE.find((candidate) => candidate.match.test(name));
  if (!entry) return [];
  return entry.items.map((item) =>
    typeof item === "string"
      ? keyword(item)
      : snippetCompletion(item.body, { label: item.label, detail: item.detail, type: "snippet" }),
  );
}

/** Words already in the document that match the typed prefix. Bounded to the
 *  text surrounding the cursor so huge files stay cheap. */
export function wordCompletions(text: string, prefix: string): string[] {
  if (prefix.length < 2) return [];
  const freq = new Map<string, number>();
  for (const match of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const word = match[0];
    if (word.length < 3 || word === prefix || !word.startsWith(prefix)) continue;
    freq.set(word, (freq.get(word) ?? 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 50)
    .map(([word]) => word);
}

export function wordCompletionOptions(text: string, prefix: string): Completion[] {
  return wordCompletions(text, prefix).map((word) => ({ label: word, type: "text" }));
}
