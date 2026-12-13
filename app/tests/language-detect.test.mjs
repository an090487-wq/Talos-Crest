import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const appDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(resolve(appDir, "src/language-detect.ts"), "utf8");
const main = readFileSync(resolve(appDir, "src/main.ts"), "utf8");

const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const module = { exports: {} };
new Function("module", "exports", "require", compiled)(module, module.exports, () => {
  throw new Error("language-detect must stay dependency-free");
});
const { detectLanguageNameFromContent, refineLanguageByContent } = module.exports;

const samples = {
  Python: 'def greet(name):\n    print(name)\n\nif __name__ == "__main__":\n    greet("x")\n',
  JavaScript: "const x = 1;\nfunction foo(a) { return a + x; }\nconsole.log(foo(2));\n",
  TypeScript: 'interface User { name: string; age: number }\nconst u: User = { name: "a", age: 1 };\n',
  TSX: 'import React from "react";\nexport const App = (): React.FC => <div className="x">{1}</div>;\n',
  JSX: 'import React from "react";\nexport function App() { return <div>Hello</div>; }\n',
  HTML: "<!doctype html>\n<html><body><h1>Hi</h1></body></html>\n",
  XML: '<?xml version="1.0"?><root><item/></root>\n',
  CSS: "body { color: red; margin: 0; }\n.x { display: flex; }\n",
  SCSS: "$color: red;\n.a { color: $color; &:hover { color: blue; } }\n",
  JSON: '{"name":"x","items":[1,2,3]}\n',
  YAML: "name: test\nversion: 1\nitems:\n  - one\n  - two\n",
  TOML: '[package]\nname = "x"\nversion = "0.1.0"\n',
  "Properties files": "name=test\nversion=1\n",
  Rust: 'use std::io;\nfn main() {\n    println!("hi");\n}\n',
  Go: 'package main\n\nimport "fmt"\n\nfunc main() {\n    fmt.Println("hi")\n}\n',
  C: '#include <stdio.h>\nint main() { printf("hi"); return 0; }\n',
  "C++": '#include <iostream>\nint main() { std::cout << "hi"; }\n',
  "C#": "using System;\nnamespace Demo { public class A { public int X { get; set; } } }\n",
  Java: 'import java.util.*;\npublic class A { public static void main(String[] args) { System.out.println("hi"); } }\n',
  Kotlin: "fun main() {\n    val x: Int = 1\n    println(x)\n}\n",
  Swift: 'import Foundation\nfunc greet() -> String { return "hi" }\n',
  Scala: "object Main extends App {\n  val x: Int = 1\n  def foo(a: Int): Int = a + 1\n}\n",
  Dart: 'import "package:flutter/material.dart";\nvoid main() { runApp(App()); }\n',
  Ruby: "def greet(name)\n  puts name\nend\n",
  Crystal: 'require "json"\n\ndef foo(x : Int32)\n  puts x\nend\n',
  PHP: "<?php\nfunction greet($name) { echo $name; }\n",
  Shell: '#!/bin/bash\nset -e\nfor f in *.txt; do\n  echo "$f"\ndone\n',
  PowerShell: 'param($Name)\nWrite-Host "Hello $Name"\n',
  Lua: "local function greet(name)\n  print(name)\nend\n",
  Perl: "use strict;\nuse warnings;\nmy $x = 1;\nprint $x;\n",
  Haskell: 'module Main where\n\nimport Data.List\n\nmain :: IO ()\nmain = putStrLn "hi"\n',
  Erlang: "-module(demo).\n-export([main/0]).\nmain() -> ok.\n",
  Clojure: "(ns demo.core)\n(defn greet [name] (println name))\n",
  Scheme: "(define (square x) (* x x))\n(display (square 4))\n",
  "F#": 'open System\nlet mutable x = 1\nprintfn "hi"\n',
  OCaml: "let rec fact n = if n = 0 then 1 else n * fact (n - 1);;\n",
  R: "library(ggplot2)\nx <- c(1,2,3)\n",
  Julia: "function greet(name)\n    println(name)\nend\n",
  Octave: "function y = square(x)\n  % square a number\n  y = x * x;\nend\n",
  SQL: "SELECT id, name FROM users WHERE active = 1;\n",
  Dockerfile: 'FROM node:20\nWORKDIR /app\nCOPY . .\nRUN npm install\nCMD ["node", "index.js"]\n',
  Nginx: "server {\n  listen 80;\n  server_name example.com;\n  location / { proxy_pass http://localhost:3000; }\n}\n",
  CMake: "cmake_minimum_required(VERSION 3.10)\nproject(demo)\nadd_executable(demo main.cpp)\n",
  ProtoBuf: 'syntax = "proto3";\nmessage User { string name = 1; }\n',
  Markdown: "# Title\n\nSee [docs](https://example.com).\n\n- item\n",
  diff: "diff --git a/a.txt b/a.txt\n@@ -1 +1 @@\n-old\n+new\n",
  SystemVerilog: "module top(input clk);\nalways @(posedge clk) begin\nend\nendmodule\n",
  VHDL: "library ieee;\nentity top is\nend entity;\n",
  Gas: ".globl _start\n.text\n_start:\n  mov $1, %eax\n  ret\n",
  Fortran: 'program hello\n  implicit none\n  print *, "hi"\nend program hello\n',
  Pascal: "program Hello;\nbegin\n  writeln('Hi');\nend.\n",
  Elixir: 'defmodule Greeter do\n  def hello, do: IO.puts("hi")\nend\n',
  Zig: 'const std = @import("std");\npub fn main() !void {\n    std.debug.print("hi", .{});\n}\n',
  Nim: 'proc greet(name: string): string =\n  result = "Hello " & name\n\necho greet("x")\n',
  Tcl: 'proc greet {name} {\n    puts "hi $name"\n}\ngreet "x"\n',
  Racket: '#lang racket\n(define (square x) (* x x))\n(display (square 4))\n',
  Prolog: ":- module(demo, [greet/0]).\n\ngreet :- write('hi'), nl.\n",
  Cobol: '       IDENTIFICATION DIVISION.\n       PROGRAM-ID. HELLO.\n       PROCEDURE DIVISION.\n           DISPLAY "hi".\n',
  Solidity: '// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0;\ncontract Greetings {\n    function hello() public pure returns (string memory) { return "hi"; }\n}\n',
  Odin: 'package main\n\nimport "core:fmt"\n\nmain :: proc() {\n    fmt.println("hi")\n}\n',
  Hare: 'use fmt;\n\nexport fn main() void {\n    fmt::println("hi");\n};\n',
  Awk: 'BEGIN { print "hi" }\n{ print $1 }\n',
  Raku: 'sub MAIN() {\n    say "hi";\n}\n',
  Nushell: 'def greet [name: string] {\n    echo $"hi ($name)"\n}\n',
};

test("detects common source, markup, and data languages from content alone", () => {
  for (const [expected, sample] of Object.entries(samples)) {
    assert.equal(detectLanguageNameFromContent(sample), expected, expected);
  }
});

test("uses interpreter shebangs even without a filename extension", () => {
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env python3\nprint('hi')\n"), "Python");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env node\nconsole.log('hi');\n"), "JavaScript");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env zsh\nprint -r -- hi\n"), "Shell");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env ruby\nputs 'hi'\n"), "Ruby");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env elixir\nIO.puts(\"hi\")\n"), "Elixir");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env racket\n(display 1)\n"), "Racket");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env nu\necho hi\n"), "Nushell");
  assert.equal(detectLanguageNameFromContent("#!/usr/bin/env tclsh\nputs hi\n"), "Tcl");
});

test("reads fenced blocks, including untagged code, and falls back to Markdown for prose", () => {
  assert.equal(detectLanguageNameFromContent("```ts\nconst x: number = 1;\n```\n"), "TypeScript");
  assert.equal(detectLanguageNameFromContent("```go\npackage main\n```\n"), "Go");
  assert.equal(detectLanguageNameFromContent("```rscript\nx <- 1\n```\n"), "R");
  assert.equal(detectLanguageNameFromContent("```sqlite\nPRAGMA foreign_keys = ON;\n```\n"), "SQLite");
  assert.equal(detectLanguageNameFromContent("Here is the fix:\n```\nlet x = 1;\n```\n"), "JavaScript");
  assert.equal(detectLanguageNameFromContent("```\nJust an explanation.\n```\n"), "Markdown");
});

test("SQL dialects are highlighted with their concrete grammar", () => {
  assert.equal(
    detectLanguageNameFromContent("PRAGMA foreign_keys = ON;\nCREATE TABLE t (id INTEGER PRIMARY KEY AUTOINCREMENT);\n"),
    "SQLite"
  );
  assert.equal(
    detectLanguageNameFromContent("CREATE TABLE t (id INT AUTO_INCREMENT, name VARCHAR(40)) ENGINE=InnoDB;\n"),
    "MySQL"
  );
  assert.equal(
    detectLanguageNameFromContent("CREATE TABLE t (id SERIAL PRIMARY KEY, tags JSONB);\n"),
    "PostgreSQL"
  );
  assert.equal(
    detectLanguageNameFromContent("CREATE TABLE t (id NUMBER(10), name VARCHAR2(40));\n"),
    "PLSQL"
  );
  assert.equal(
    detectLanguageNameFromContent("CREATE TABLE t (id INT IDENTITY(1,1), name NVARCHAR(40));\n"),
    "MS SQL"
  );
  assert.equal(
    detectLanguageNameFromContent("WITH recent AS (SELECT id FROM users)\nSELECT * FROM recent;\n"),
    "SQL"
  );
});

test("HTML fragments are markup rather than JSX", () => {
  assert.equal(detectLanguageNameFromContent('<div class="x"><span>Hi</span></div>\n'), "HTML");
});

test("indented code and JSON with comments are not mistaken for YAML", () => {
  assert.equal(detectLanguageNameFromContent('const user = {\n  name: "Ada",\n  age: 42\n};\n'), "JavaScript");
  assert.equal(detectLanguageNameFromContent("body {\n  color: red;\n  margin: 0;\n}\n"), "CSS");
  assert.equal(detectLanguageNameFromContent("$c: red;\nbody {\n  color: $c;\n  margin: 0;\n}\n"), "SCSS");
  assert.equal(detectLanguageNameFromContent('{\n  // comment\n  "name": "Ada",\n  "age": 42,\n}\n'), "JSON");
  assert.equal(detectLanguageNameFromContent("items:\n  - one\n  - two\n"), "YAML");
});

test("ordinary prose and assembly are not mistaken for stylesheets", () => {
  assert.equal(detectLanguageNameFromContent("This is just an ordinary paragraph about nothing in particular."), null);
  assert.equal(detectLanguageNameFromContent(".globl _start\n.text\n_start:\n  mov $1, %eax\n  ret\n"), "Gas");
});

test("ambiguous header extensions can be refined to C++", () => {
  assert.equal(refineLanguageByContent("C", "#include <vector>\ntemplate <class T> void f() { std::vector<T> v; }\n"), "C++");
  assert.equal(refineLanguageByContent("C", "#include <stdio.h>\nint main(void) { return 0; }\n"), null);
  assert.equal(refineLanguageByContent("SQL", "PRAGMA foreign_keys = ON;\nSELECT 1;\n"), "SQLite");
  assert.equal(refineLanguageByContent("SQL", "SELECT * FROM users;\n"), null);
});

test("the editor auto-detects on activation, typing, and restore but respects a manual choice", () => {
  assert.match(main, /import \{ detectLanguageNameFromContent, refineLanguageByContent \} from "\.\/language-detect";/);
  assert.match(main, /if \(!tab\.languageName && !tab\.languageManual && tab\.state\.doc\.length > 0\) \{\s*void autoDetectLanguageIfNeeded\(tab\);/);
  assert.match(main, /if \(activeTab && !activeTab\.languageName && !activeTab\.languageManual && u\.state\.doc\.length > 8\) \{\s*scheduleLanguageDetect\(\);/);
  assert.match(main, /async function autoDetectLanguageIfNeeded\([\s\S]{0,100}if \(!tab \|\| tab\.languageManual\) return;/);
  assert.match(main, /LanguageDescription\.matchFilename\(languages, fileNameFromPath\(source\)\)/);
  assert.match(main, /await setLanguageByName\(name, activeTab, true\);/);
});
