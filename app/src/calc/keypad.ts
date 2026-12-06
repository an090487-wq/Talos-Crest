// Pure keypad visibility rules for Talos Calc.
//
// The keypad mixes controls that are valid in both modes (digits, + - * /,
// parentheses, equals, clear, backspace) with controls owned by a single mode.
// Keeping this rule in one pure function makes it testable and prevents a
// mode switch from hiding the buttons the user needs to type an expression.

import type { CalcMode, IntegerBase } from "./expression";

/**
 * Returns true when a keypad button should be visible for the current state.
 *
 * `group` is the value of `data-calc-group`; ungrouped buttons form the basic
 * keypad and are always available. `label` is the button text, used to show the
 * hexadecimal A–F keys only when the number base is 16.
 */
export function calcButtonVisible(
  group: string | undefined,
  label: string,
  mode: CalcMode,
  base: IntegerBase,
): boolean {
  if (group === "functions" || group === "scientific") return mode === "scientific";
  if (group === "bitwise") {
    const hexDigit = /^[A-F]$/.test(label.trim());
    return mode === "programmer" && (!hexDigit || base === 16);
  }
  // Ungrouped controls are the basic keypad: always visible in every mode.
  return true;
}
