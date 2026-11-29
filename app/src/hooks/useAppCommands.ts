import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getLang, setLang } from "../i18n";
import type { Lang } from "../i18n";
import { ACTION_IDS, bindingOf, getKeymap, isAddKey, toAccelerator } from "../keymap";
import type { ActionId } from "../keymap";
import { coreAvailable } from "../lib/core";

/** A handler may return false to say "nothing to do here" (the key then keeps its default behaviour). */
export type Handlers = Partial<Record<ActionId, () => boolean | void>>;

/** Actions that have an item in the native menu (keep in sync with `build_menu` in `src-tauri/src/lib.rs`). */
const MENU_ACTIONS: ActionId[] = [
	"toggle-mode", "check-level", "level-hint", "levels-list", "undo", "redo", "duplicate", "select-all", "clear", "toggle-results", "toggle-theme", "toggle-hints",
	"zoom-in", "zoom-out", "zoom-reset", "zoom-fit", "settings", "shortcuts",
];

/** A menu item and its key press can both arrive for one press (Windows/Linux): the one from the other source is ignored. */
const DEDUPE_MS = 150;

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;
const dialogOpen = () => document.querySelector("dialog[open]") !== null;

/**
 * Rebuilds the native menu in the current language with the current key bindings.
 * Only bindings with a modifier are shown there: a plain key in the menu would be taken away from text fields.
 */
export function syncNativeMenu(lang: Lang = getLang()) {
	if (!coreAvailable) return;
	const keymap = getKeymap();
	const shortcuts = Object.fromEntries(MENU_ACTIONS.flatMap((id) => {
		const binding = keymap[id].find((key) => /(^|\+)(Mod|Ctrl|Alt)\+/.test(key));
		return binding ? [[id, toAccelerator(binding)]] : [];
	}));
	invoke("update_menu", { lang, shortcuts }).catch(() => { /* older backend */ });
}

/**
 * Runs app actions from three sources: key presses (through the key map), the native menu,
 * and the system clipboard events that the macOS Edit menu sends (Cut / Copy / Paste).
 */
export function useAppCommands(handlers: Handlers) {
	const ref = useRef(handlers);
	useEffect(() => { ref.current = handlers; });

	useEffect(() => {
		const lastRun = new Map<ActionId, { at: number; source: "key" | "menu" }>();
		function run(id: ActionId, source: "key" | "menu") {
			const now = performance.now();
			const last = lastRun.get(id);
			// Repeated presses of the same key are real; only a key + menu pair for one press is a duplicate.
			if (last && last.source !== source && now - last.at < DEDUPE_MS) return true;
			const handler = ref.current[id];
			if (!handler) return false;
			const handled = handler() !== false;
			if (handled) lastRun.set(id, { at: now, source });
			return handled;
		}

		function onKeyDown(event: KeyboardEvent) {
			if (event.defaultPrevented || isTyping(event.target) || dialogOpen()) return;
			const binding = bindingOf(event);
			if (!binding) return;
			const keymap = getKeymap();
			const id = ACTION_IDS.find((action) => !isAddKey(action) && keymap[action].includes(binding));
			if (id && run(id, "key")) event.preventDefault();
		}

		function clipboardEvent(id: ActionId) {
			return (event: ClipboardEvent) => {
				if (isTyping(event.target) || dialogOpen()) return;
				if (run(id, "menu")) event.preventDefault();
			};
		}
		const onCopy = clipboardEvent("copy");
		const onCut = clipboardEvent("cut");
		const onPaste = clipboardEvent("paste");

		window.addEventListener("keydown", onKeyDown);
		document.addEventListener("copy", onCopy);
		document.addEventListener("cut", onCut);
		document.addEventListener("paste", onPaste);

		let unlisten: Promise<() => void> | null = null;
		if (coreAvailable) {
			syncNativeMenu();
			unlisten = listen<string>("menu", (event) => {
				const id = event.payload;
				if (id === "lang-ru" || id === "lang-en") {
					const lang = id.slice(5) as Lang;
					setLang(lang);
					syncNativeMenu(lang);
				} else if ((ACTION_IDS as string[]).includes(id)) {
					if (dialogOpen() || isTyping(document.activeElement)) return;
					run(id as ActionId, "menu");
				}
			});
		}
		return () => {
			window.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("copy", onCopy);
			document.removeEventListener("cut", onCut);
			document.removeEventListener("paste", onPaste);
			unlisten?.then((stop) => stop());
		};
	}, []);
}
