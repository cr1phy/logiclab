import { useSyncExternalStore } from "react";
import type { MessageKey } from "./i18n";

/**
 * Every action that can be bound to keys. Bindings are strings like "Mod+Shift+L":
 * `Mod` is ⌘ on macOS and Ctrl elsewhere, `Ctrl` is the real Control key on macOS,
 * keys are named after the physical key (event.code), so they work in any keyboard layout.
 */
export const ACTIONS = {
	"undo": { group: "edit", label: "action.undo", keys: ["Mod+Z"] },
	"redo": { group: "edit", label: "action.redo", keys: ["Mod+Shift+Z", "Mod+Y"] },
	"delete": { group: "edit", label: "action.delete", keys: ["Delete", "Backspace"] },
	"select-all": { group: "edit", label: "action.selectAll", keys: ["Mod+A"] },
	"deselect": { group: "edit", label: "action.deselect", keys: ["Escape"] },
	"copy": { group: "edit", label: "action.copy", keys: ["Mod+C"] },
	"cut": { group: "edit", label: "action.cut", keys: ["Mod+X"] },
	"paste": { group: "edit", label: "action.paste", keys: ["Mod+V"] },
	"duplicate": { group: "edit", label: "action.duplicate", keys: ["Mod+D"] },
	"clear": { group: "edit", label: "action.clear", keys: ["Mod+Shift+Backspace"] },

	"add-menu": { group: "add", label: "action.addMenu", keys: ["Shift+A"] },
	"add.INPUT": { group: "add", label: "gate.INPUT", keys: ["I"] },
	"add.OUTPUT": { group: "add", label: "gate.OUTPUT", keys: ["O"] },
	"add.NOT": { group: "add", label: "gate.NOT", keys: ["N"] },
	"add.AND": { group: "add", label: "gate.AND", keys: ["A"] },
	"add.OR": { group: "add", label: "gate.OR", keys: ["R"] },
	"add.XOR": { group: "add", label: "gate.XOR", keys: ["X"] },
	"add.NAND": { group: "add", label: "gate.NAND", keys: ["Shift+A"] },
	"add.NOR": { group: "add", label: "gate.NOR", keys: ["Shift+R"] },
	"add.XNOR": { group: "add", label: "gate.XNOR", keys: ["Shift+X"] },

	"toggle-mode": { group: "view", label: "lv.mode", keys: ["Mod+M"] },
	"check-level": { group: "view", label: "lv.check", keys: ["Mod+Enter"] },
	"level-hint": { group: "view", label: "lv.hint", keys: ["Mod+Alt+H"] },
	"levels-list": { group: "view", label: "lv.list", keys: ["Mod+Alt+L"] },
	"toggle-results": { group: "view", label: "action.results", keys: ["Mod+B"] },
	"toggle-theme": { group: "view", label: "action.theme", keys: ["Mod+Shift+L"] },
	"toggle-hints": { group: "view", label: "action.hints", keys: ["Mod+Shift+H"] },
	"zoom-in": { group: "view", label: "zoom.in", keys: ["Mod+="] },
	"zoom-out": { group: "view", label: "zoom.out", keys: ["Mod+-"] },
	"zoom-reset": { group: "view", label: "zoom.reset", keys: ["Mod+0"] },
	"zoom-fit": { group: "view", label: "zoom.fit", keys: ["Mod+1"] },
	"settings": { group: "view", label: "action.settings", keys: ["Mod+,"] },
	"shortcuts": { group: "view", label: "action.shortcuts", keys: ["Mod+/"] },
} satisfies Record<string, { group: "edit" | "add" | "view"; label: MessageKey; keys: string[] }>;

export type ActionId = keyof typeof ACTIONS;
export const ACTION_IDS = Object.keys(ACTIONS) as ActionId[];
/** Keys of the add menu are only active while the menu is open (Shift+A there means NAND). */
export const isAddKey = (id: ActionId) => id.startsWith("add.");

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);

const CODE_NAMES: Record<string, string> = {
	Equal: "=", Minus: "-", Slash: "/", Backslash: "\\", Comma: ",", Period: ".", Semicolon: ";", Quote: "'", Backquote: "`",
	BracketLeft: "[", BracketRight: "]", NumpadAdd: "=", NumpadSubtract: "-", NumpadEnter: "Enter",
};
const MODIFIER_CODES = new Set(["ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock", "Fn"]);

/** Name of the physical key: "A", "1", "=", "Backspace", "ArrowUp", "F5"…; null for a bare modifier. */
export function keyName(code: string): string | null {
	if (MODIFIER_CODES.has(code)) return null;
	if (code.startsWith("Key")) return code.slice(3);
	if (code.startsWith("Digit")) return code.slice(5);
	if (code.startsWith("Numpad") && /\d$/.test(code)) return code.slice(6);
	return CODE_NAMES[code] ?? code;
}

/** The binding string of a key press, e.g. "Mod+Shift+L"; null for a bare modifier. */
export function bindingOf(event: Pick<KeyboardEvent, "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">): string | null {
	const key = keyName(event.code);
	if (!key) return null;
	const parts: string[] = [];
	if (isMac ? event.metaKey : event.ctrlKey) parts.push("Mod");
	if (isMac && event.ctrlKey) parts.push("Ctrl");
	if (event.altKey) parts.push("Alt");
	if (event.shiftKey) parts.push("Shift");
	parts.push(key);
	return parts.join("+");
}

const MAC_SYMBOLS: Record<string, string> = { Mod: "⌘", Ctrl: "⌃", Alt: "⌥", Shift: "⇧" };
/** nano-style: ^ is Ctrl, M- is Alt (Meta). */
const NANO_SYMBOLS: Record<string, string> = { Mod: "^", Ctrl: "^", Alt: "M-", Shift: "⇧" };
const KEY_SYMBOLS: Record<string, string> = {
	Backspace: "⌫", Delete: "Del", Escape: "Esc", Enter: "↩", Space: "Space", Tab: "Tab",
	ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
};

/** Compact label of a binding: "⌘⇧L" on macOS, "^⇧L" elsewhere (nano style). */
export function formatBinding(binding: string) {
	const parts = binding.split("+");
	// "Mod++" style bindings do not occur: "=" is used for the plus key.
	const key = parts.pop() ?? "";
	const symbols = isMac ? MAC_SYMBOLS : NANO_SYMBOLS;
	return parts.map((part) => symbols[part] ?? part).join("") + (KEY_SYMBOLS[key] ?? key);
}

const ACCELERATOR_KEYS: Record<string, string> = { "=": "Equal", "-": "Minus", "/": "Slash", ",": "Comma", ".": "Period", Escape: "Escape" };

/** Accelerator string for the native menu (Tauri/muda syntax), e.g. "CmdOrCtrl+Shift+L". */
export function toAccelerator(binding: string) {
	return binding.split("+").map((part) => part === "Mod" ? "CmdOrCtrl" : part === "Ctrl" ? "Ctrl" : ACCELERATOR_KEYS[part] ?? part).join("+");
}

// ---- store: user overrides of the default bindings, kept in localStorage ----

const STORAGE_KEY = "logiclab-keymap";
type Overrides = Partial<Record<ActionId, string[]>>;

function loadOverrides(): Overrides {
	try {
		const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}");
		if (typeof parsed !== "object" || parsed === null) return {};
		return Object.fromEntries(Object.entries(parsed).filter(([id, keys]) =>
			id in ACTIONS && Array.isArray(keys) && keys.every((key) => typeof key === "string"))) as Overrides;
	} catch {
		return {};
	}
}

let overrides: Overrides = loadOverrides();
let snapshot = build();
const listeners = new Set<() => void>();

function build(): Record<ActionId, string[]> {
	return Object.fromEntries(ACTION_IDS.map((id) => [id, overrides[id] ?? ACTIONS[id].keys])) as Record<ActionId, string[]>;
}

function save(next: Overrides) {
	overrides = next;
	snapshot = build();
	try { localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides)); } catch { /* storage unavailable */ }
	listeners.forEach((listener) => listener());
}

export function getKeymap() {
	return snapshot;
}

/** Actions in the same scope cannot share a key: the add menu has its own scope. */
const sameScope = (a: ActionId, b: ActionId) => isAddKey(a) === isAddKey(b);

/**
 * Binds `binding` to `id`, replacing the binding `replace` if given (otherwise adding it).
 * The key is taken away from other actions of the same scope; returns those actions.
 */
export function setBinding(id: ActionId, binding: string, replace?: string): ActionId[] {
	const next: Overrides = { ...overrides };
	const takenFrom: ActionId[] = [];
	for (const other of ACTION_IDS) {
		if (other === id || !sameScope(other, id) || !snapshot[other].includes(binding)) continue;
		next[other] = snapshot[other].filter((key) => key !== binding);
		takenFrom.push(other);
	}
	const own = snapshot[id].filter((key) => key !== binding);
	const index = replace === undefined ? -1 : own.indexOf(replace);
	if (index >= 0) own[index] = binding;
	else own.push(binding);
	next[id] = own;
	save(next);
	return takenFrom;
}

export function removeBinding(id: ActionId, binding: string) {
	save({ ...overrides, [id]: snapshot[id].filter((key) => key !== binding) });
}

export function resetBindings(id?: ActionId) {
	if (!id) return save({});
	const next = { ...overrides };
	delete next[id];
	save(next);
}

export const isDefault = (id: ActionId) => overrides[id] === undefined;

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

/** Current bindings of every action; re-renders when they change. */
export function useKeymap() {
	return useSyncExternalStore(subscribe, getKeymap, getKeymap);
}

/** First binding of an action, formatted for display (empty when unbound). */
export function hintFor(keymap: Record<ActionId, string[]>, id: ActionId) {
	const first = keymap[id][0];
	return first ? formatBinding(first) : "";
}
