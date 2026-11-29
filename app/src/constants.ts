import type { GateDefinition } from "./types";

export const STORAGE_KEY = "logic-studio-workspace-v2";

export const gateItems: GateDefinition[] = [
	{ kind: "INPUT", name: "Вход", symbol: "A", inputs: 0 },
	{ kind: "OUTPUT", name: "Выход", symbol: "F", inputs: 1 },
	{ kind: "NOT", name: "NOT", symbol: "¬", inputs: 1 },
	{ kind: "AND", name: "AND", symbol: "∧", inputs: 2 },
	{ kind: "OR", name: "OR", symbol: "∨", inputs: 2 },
	{ kind: "XOR", name: "XOR", symbol: "⊕", inputs: 2 },
	{ kind: "NAND", name: "NAND", symbol: "⊼", inputs: 2 },
	{ kind: "NOR", name: "NOR", symbol: "⊽", inputs: 2 },
	{ kind: "XNOR", name: "XNOR", symbol: "⊙", inputs: 2 },
];

/** Canvas grid step. Gate sizes and pin offsets are multiples of it, so pins of snapped gates sit on grid lines. */
export const GRID = 20;
export const NODE_WIDTH = 120;
export const NODE_HEIGHT = 80;
/** Inputs and outputs (terminals). */
export const TERMINAL_WIDTH = 80;
export const TERMINAL_HEIGHT = 40;
