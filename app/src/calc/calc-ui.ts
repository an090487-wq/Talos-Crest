// Dedicated Talos Calc interface. This module is dynamically imported only
// when the user opens the calculator, so it never touches the editor hot path.

import {
  availableUnits,
  convertUnit,
  evaluate,
  formatValue,
  unitsByGroup,
} from "./expression";
import type { CalcMode, IntegerBase } from "./expression";
import { calcButtonVisible } from "./keypad";
import { getWindowValue, setWindowValue } from "../window-state";

export interface CalcUiOptions {
  onInsertResult?: (value: string) => void;
}

interface HistoryEntry {
  expression: string;
  result: string;
}

interface CalcState {
  mode: CalcMode;
  bitWidth: number;
  base: IntegerBase;
  unsigned: boolean;
  angleUnit: "deg" | "rad";
  memory: string | null;
  history: HistoryEntry[];
  fromUnit: string;
  toUnit: string;
}

const STATE_KEY = "talos.calc.state";
const HISTORY_LIMIT = 40;
const $ = (id: string) => document.getElementById(id)!;

const defaultState: CalcState = {
  mode: "scientific",
  bitWidth: 32,
  base: 10,
  unsigned: false,
  angleUnit: "deg",
  memory: null,
  history: [],
  fromUnit: "km",
  toUnit: "m",
};

let options: CalcUiOptions = {};
let initialized = false;
let state = loadState();
let lastResult: number | bigint | null = null;
// -1 means "not browsing history"; 0 is the newest entry and higher indexes are
// older. historyDraft preserves whatever the user had typed before browsing.
let historyCursor = -1;
let historyDraft = "";

function loadState(): CalcState {
  try {
    const raw = getWindowValue(STATE_KEY);
    if (!raw) return { ...defaultState };
    const parsed = JSON.parse(raw) as Partial<CalcState>;
    const mode: CalcMode = parsed.mode === "programmer" ? "programmer" : "scientific";
    const bitWidth = [8, 16, 32, 64].includes(parsed.bitWidth ?? 0) ? parsed.bitWidth! : 32;
    const base = ([2, 8, 10, 16] as number[]).includes(parsed.base ?? 0) ? (parsed.base as IntegerBase) : 10;
    const units = availableUnits();
    const fromUnit = units.includes(parsed.fromUnit ?? "") ? parsed.fromUnit! : "km";
    const toUnit = units.includes(parsed.toUnit ?? "") ? parsed.toUnit! : "m";
    const history = Array.isArray(parsed.history)
      ? parsed.history
          .filter((entry): entry is HistoryEntry => typeof entry?.expression === "string" && typeof entry?.result === "string")
          .slice(0, HISTORY_LIMIT)
      : [];
    return {
      mode,
      bitWidth,
      base,
      unsigned: parsed.unsigned === true,
      angleUnit: parsed.angleUnit === "rad" ? "rad" : "deg",
      memory: typeof parsed.memory === "string" ? parsed.memory : null,
      history,
      fromUnit,
      toUnit,
    };
  } catch {
    return { ...defaultState };
  }
}

function saveState(): void {
  try {
    setWindowValue(STATE_KEY, JSON.stringify(state));
  } catch {
    // Persistence is best-effort; the calculator remains fully usable offline.
  }
}

function calcOptions() {
  return {
    bitWidth: state.bitWidth,
    base: state.base,
    unsigned: state.unsigned,
    angleUnit: state.angleUnit,
  };
}

function displayValue(): string {
  if (lastResult === null) return "0";
  try {
    return formatValue(lastResult, state.mode, calcOptions());
  } catch {
    return state.mode === "programmer" ? "Not a whole number" : "—";
  }
}

function expressionValue(): string | null {
  if (lastResult === null) {
    setStatus("Evaluate an expression first.", "error");
    return null;
  }
  try {
    return formatValue(lastResult, state.mode, calcOptions(), true);
  } catch (error) {
    setStatus(error instanceof Error ? error.message : "Result cannot be represented in this mode.", "error");
    return null;
  }
}

function expressionInput(): HTMLInputElement {
  return $("calc-expression") as HTMLInputElement;
}

function setStatus(text: string, level: "info" | "error" = "info"): void {
  const status = $("calc-status");
  status.textContent = text;
  status.dataset.level = level;
}

function renderResult(): void {
  $("calc-result").textContent = displayValue();
}

function renderMode(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-calc-mode]")) {
    const active = button.dataset.calcMode === state.mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  }
  $("calc-dialog").querySelector(".calc-programmer")?.classList.toggle("calc-hidden", state.mode !== "programmer");
  $("calc-dialog").querySelector(".calc-scientific-options")?.classList.toggle("calc-hidden", state.mode !== "scientific");
  // Every keypad button is considered, not just grouped ones: the basic
  // digits/operators/equals buttons are ungrouped and must stay visible.
  for (const button of $("calc-dialog").querySelectorAll<HTMLButtonElement>(".calc-keypad button")) {
    const visible = calcButtonVisible(
      button.dataset.calcGroup,
      button.textContent ?? "",
      state.mode,
      state.base,
    );
    button.classList.toggle("calc-hidden", !visible);
  }
  ($("calc-bit-width") as HTMLSelectElement).value = String(state.bitWidth);
  ($("calc-base") as HTMLSelectElement).value = String(state.base);
  ($("calc-unsigned") as HTMLInputElement).checked = state.unsigned;
  ($("calc-angle-unit") as HTMLSelectElement).value = state.angleUnit;
  renderResult();
}

function renderHistory(): void {
  const list = $("calc-history");
  list.replaceChildren();
  if (!state.history.length) {
    const empty = document.createElement("span");
    empty.className = "calc-history-empty";
    empty.textContent = "No evaluations yet.";
    list.appendChild(empty);
    return;
  }
  state.history.forEach((entry, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("role", "listitem");
    button.dataset.calcHistory = String(index);
    button.textContent = `${entry.expression} = ${entry.result}`;
    button.title = "Recall this expression";
    list.appendChild(button);
  });
}

function renderMemory(): void {
  $("calc-memory-value").textContent = state.memory ?? "0";
}

function remember(expression: string, result: string): void {
  // Evaluating always returns the user to the live input, so browsing state is
  // discarded even when the entry is a duplicate of the newest one.
  historyCursor = -1;
  historyDraft = "";
  if (state.history[0]?.expression === expression && state.history[0]?.result === result) return;
  state.history.unshift({ expression, result });
  state.history = state.history.slice(0, HISTORY_LIMIT);
  renderHistory();
  saveState();
}

function evaluateAndRender(): void {
  const input = expressionInput();
  const expression = input.value.trim();
  try {
    const result = evaluate(expression, state.mode, calcOptions());
    lastResult = result.value;
    const formatted = formatValue(result.value, state.mode, calcOptions());
    renderResult();
    setStatus(`${expression} = ${formatted}`);
    remember(expression, formatted);
    input.classList.remove("calc-invalid");
  } catch (error) {
    lastResult = null;
    renderResult();
    const message = error instanceof Error ? error.message : String(error);
    setStatus(message, "error");
    input.classList.add("calc-invalid");
  }
}

function insertText(text: string, caretOffset?: number): void {
  const input = expressionInput();
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  input.setRangeText(text, start, end, "end");
  const caret = caretOffset === undefined ? start + text.length : start + caretOffset;
  input.setSelectionRange(caret, caret);
  input.focus();
}

function insertHexDigit(digit: string): void {
  const input = expressionInput();
  const start = input.selectionStart ?? input.value.length;
  const end = input.selectionEnd ?? start;
  const before = input.value.slice(0, start);
  // Continue an open hex literal instead of producing invalid `0xA0xB`.
  const openHexLiteral = /(?:^|[+\-*/%&|^<>()~,\s])0[xX][0-9a-fA-F]*$/.test(before);
  if (openHexLiteral) {
    input.setRangeText(digit, start, end, "end");
    input.setSelectionRange(start + digit.length, start + digit.length);
  } else {
    insertText(`0x${digit}`);
  }
  input.focus();
}

function recallHistory(older: boolean): void {
  if (!state.history.length) return;
  // Starting a browse from the live input keeps whatever the user typed so
  // ArrowDown can restore it instead of clearing the field.
  if (historyCursor === -1) {
    if (!older) return;
    historyDraft = expressionInput().value;
  }
  const next = older ? historyCursor + 1 : historyCursor - 1;
  if (next < 0) {
    historyCursor = -1;
    expressionInput().value = historyDraft;
    historyDraft = "";
    setStatus("History closed. Back to your draft.");
    expressionInput().focus();
    return;
  }
  historyCursor = Math.min(state.history.length - 1, next);
  expressionInput().value = state.history[historyCursor].expression;
  setStatus(`History ${historyCursor + 1} of ${state.history.length}`);
  expressionInput().focus();
}

function populateUnits(): void {
  const grouped = unitsByGroup();
  const from = $("calc-unit-from") as HTMLSelectElement;
  const to = $("calc-unit-to") as HTMLSelectElement;
  for (const select of [from, to]) {
    select.replaceChildren();
    for (const [group, units] of Object.entries(grouped)) {
      const optgroup = document.createElement("optgroup");
      optgroup.label = group;
      for (const unit of units) {
        const option = document.createElement("option");
        option.value = unit;
        option.textContent = unit;
        optgroup.appendChild(option);
      }
      select.appendChild(optgroup);
    }
  }
  from.value = state.fromUnit;
  to.value = state.toUnit;
}

function runUnitConversion(): void {
  const raw = ($("calc-unit-value") as HTMLInputElement).value.trim();
  const result = $("calc-unit-result");
  if (!raw) {
    result.textContent = "";
    return;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    result.textContent = "Enter a number";
    return;
  }
  try {
    const converted = convertUnit(value, state.fromUnit, state.toUnit);
    result.textContent = formatValue(converted, "scientific");
  } catch (error) {
    result.textContent = error instanceof Error ? error.message : String(error);
  }
  saveState();
}

function applySettings(): void {
  const previousFrom = state.fromUnit;
  const previousTo = state.toUnit;
  state.bitWidth = Number(($("calc-bit-width") as HTMLSelectElement).value);
  state.base = Number(($("calc-base") as HTMLSelectElement).value) as IntegerBase;
  state.unsigned = ($("calc-unsigned") as HTMLInputElement).checked;
  state.angleUnit = ($("calc-angle-unit") as HTMLSelectElement).value === "rad" ? "rad" : "deg";
  state.fromUnit = ($("calc-unit-from") as HTMLSelectElement).value;
  state.toUnit = ($("calc-unit-to") as HTMLSelectElement).value;
  renderMode();
  if (state.fromUnit !== previousFrom || state.toUnit !== previousTo) runUnitConversion();
  saveState();
}

async function copyResult(): Promise<void> {
  const text = expressionValue();
  if (text === null) return;
  try {
    await navigator.clipboard.writeText(text);
    setStatus(`Copied ${text}`);
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const copied = document.execCommand("copy");
    field.remove();
    setStatus(copied ? `Copied ${text}` : "Clipboard is unavailable in this window.", copied ? "info" : "error");
  }
}

function insertResult(): void {
  const text = expressionValue();
  if (text === null) return;
  ($("calc-dialog") as HTMLDialogElement).close();
  options.onInsertResult?.(text);
}

function initialize(): void {
  if (initialized) return;
  initialized = true;

  $("calc-close").addEventListener("click", () => ($("calc-dialog") as HTMLDialogElement).close());
  $("calc-copy").addEventListener("click", () => void copyResult());
  $("calc-insert").addEventListener("click", insertResult);

  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-calc-mode]")) {
    button.addEventListener("click", () => {
      state.mode = button.dataset.calcMode === "programmer" ? "programmer" : "scientific";
      historyCursor = -1;
      historyDraft = "";
      renderMode();
      saveState();
      expressionInput().focus();
    });
  }

  const input = expressionInput();
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      evaluateAndRender();
    } else if (event.altKey && event.key === "ArrowUp") {
      event.preventDefault();
      recallHistory(true);
    } else if (event.altKey && event.key === "ArrowDown") {
      event.preventDefault();
      recallHistory(false);
    }
  });

  $("calc-dialog").querySelector(".calc-keypad")?.addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!button) return;
    const action = button.dataset.calcAction;
    if (action === "equals") return evaluateAndRender();
    if (action === "clear") {
      input.value = "";
      lastResult = null;
      renderResult();
      setStatus("Enter an expression, then press Enter or =.");
      input.focus();
      return;
    }
    if (action === "backspace") {
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? start;
      if (end > start) input.setRangeText("", start, end, "start");
      else if (start > 0) input.setRangeText("", start - 1, start, "start");
      input.focus();
      return;
    }
    const fn = button.dataset.calcFunction;
    const insert = button.dataset.calcInsert;
    const hexDigit = /^0x([0-9A-F])$/.exec(insert ?? "");
    if (fn) insertText(`${fn}()`, fn.length + 1);
    else if (hexDigit) insertHexDigit(hexDigit[1]);
    else if (insert) insertText(insert);
  });

  $("calc-history").addEventListener("click", (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("[data-calc-history]");
    if (!button) return;
    const index = Number(button.dataset.calcHistory);
    const entry = state.history[index];
    if (!entry) return;
    historyCursor = index;
    input.value = entry.expression;
    evaluateAndRender();
  });

  $("calc-mc").addEventListener("click", () => {
    state.memory = null;
    renderMemory();
    saveState();
  });
  $("calc-mr").addEventListener("click", () => {
    if (state.memory === null) {
      setStatus("Memory is empty.", "error");
      return;
    }
    insertText(state.memory);
  });
  $("calc-ms").addEventListener("click", () => {
    if (lastResult === null) return setStatus("Evaluate a value before storing it.", "error");
    state.memory = lastResult.toString();
    renderMemory();
    saveState();
  });
  $("calc-madd").addEventListener("click", () => void memoryAdd(1));
  $("calc-msub").addEventListener("click", () => void memoryAdd(-1));

  for (const id of ["calc-bit-width", "calc-base", "calc-unsigned", "calc-angle-unit", "calc-unit-from", "calc-unit-to"]) {
    $(id).addEventListener("change", applySettings);
  }
  $("calc-unit-run").addEventListener("click", runUnitConversion);
  $("calc-dialog").addEventListener("close", saveState);

  populateUnits();
  renderMode();
  renderHistory();
  renderMemory();
}

function memoryAdd(sign: 1 | -1): void {
  if (lastResult === null) {
    setStatus("Evaluate a value before updating memory.", "error");
    return;
  }
  try {
    if (state.mode === "scientific") {
      const current = state.memory === null ? 0 : Number(state.memory);
      const next = typeof lastResult === "bigint" ? Number(lastResult) : lastResult;
      if (!Number.isFinite(current) || !Number.isFinite(next)) throw new Error("non-finite memory value");
      state.memory = String(current + sign * next);
    } else {
      const current = state.memory === null ? 0n : BigInt(state.memory);
      const next = typeof lastResult === "bigint" ? lastResult : BigInt(lastResult);
      state.memory = (current + next * BigInt(sign)).toString();
    }
    renderMemory();
    saveState();
  } catch {
    setStatus(state.mode === "programmer"
      ? "Memory operations require whole-number results."
      : "Memory operations require finite numbers.", "error");
  }
}

export function openCalc(initialExpression?: string, nextOptions: CalcUiOptions = {}): void {
  options = { ...options, ...nextOptions };
  initialize();
  const dialog = $("calc-dialog") as HTMLDialogElement;
  if (!dialog.open) dialog.showModal();
  if (initialExpression !== undefined && initialExpression.trim()) {
    expressionInput().value = initialExpression.trim();
    evaluateAndRender();
  } else {
    // Reopening Calc should not bring back an invalid expression or error state.
    expressionInput().value = "";
    expressionInput().classList.remove("calc-invalid");
    lastResult = null;
    historyCursor = -1;
    historyDraft = "";
    renderResult();
    setStatus("Enter an expression, then press Enter or =.");
  }
  expressionInput().focus();
}
