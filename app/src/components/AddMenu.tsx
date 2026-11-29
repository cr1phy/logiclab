import { useEffect, useRef } from "react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n";
import { bindingOf, formatBinding, useKeymap } from "../keymap";
import type { ActionId } from "../keymap";
import type { GateDefinition, Point } from "../types";
import { GateGlyph } from "./GateGlyph";

type Props = {
	/** Where it opens: the pointer, relative to the canvas. */
	position: Point;
	/** Canvas size, to keep the menu inside it. */
	area: { width: number; height: number };
	items: GateDefinition[];
	onPick: (definition: GateDefinition) => void;
	onClose: () => void;
};

const WIDTH = 230;
const ROW = 36;

/**
 * Shift+A: a menu of elements at the pointer (as in Blender). Each item has its own key;
 * pressing it (or clicking) adds the element where the menu was opened.
 */
export function AddMenu({ position, area, items, onPick, onClose }: Props) {
	const { t } = useI18n();
	const keymap = useKeymap();
	const ref = useRef<HTMLDivElement | null>(null);
	const latest = useRef({ items, onPick, onClose, keymap });
	useEffect(() => { latest.current = { items, onPick, onClose, keymap }; });

	// While open the menu owns the keyboard: its keys run before the global shortcuts.
	useEffect(() => {
		function onKey(event: KeyboardEvent) {
			const { items: list, onPick: pick, onClose: close, keymap: keys } = latest.current;
			if (event.code === "Escape") {
				event.preventDefault();
				event.stopImmediatePropagation();
				return close();
			}
			const binding = bindingOf(event);
			if (!binding) return;
			const hit = list.find((item) => keys[`add.${item.kind}` as ActionId]?.includes(binding));
			event.preventDefault();
			event.stopImmediatePropagation();
			if (hit) pick(hit);
		}
		function onDown(event: PointerEvent) {
			if (!ref.current?.contains(event.target as Node)) latest.current.onClose();
		}
		window.addEventListener("keydown", onKey, { capture: true });
		window.addEventListener("pointerdown", onDown, { capture: true });
		return () => {
			window.removeEventListener("keydown", onKey, { capture: true });
			window.removeEventListener("pointerdown", onDown, { capture: true });
		};
	}, []);

	const height = items.length * ROW + 2 * 28 + 16;
	const left = Math.max(8, Math.min(position.x, area.width - WIDTH - 8));
	const top = Math.max(8, Math.min(position.y, area.height - height - 8));
	const terminals = items.filter((item) => item.kind === "INPUT" || item.kind === "OUTPUT");
	const gates = items.filter((item) => item.kind !== "INPUT" && item.kind !== "OUTPUT");

	const row = (item: GateDefinition) => {
		const key = keymap[`add.${item.kind}` as ActionId]?.[0];
		return (
			<button key={item.kind} type="button" role="menuitem" className="add-menu-item" onClick={() => onPick(item)}>
				<span className="add-menu-symbol">{item.kind === "INPUT" || item.kind === "OUTPUT" ? item.symbol : <GateGlyph kind={item.kind} />}</span>
				<span className="add-menu-name">{t(`gate.${item.kind}` as MessageKey)}</span>
				{key && <kbd>{formatBinding(key)}</kbd>}
			</button>
		);
	};

	return (
		<div ref={ref} className="canvas-overlay add-menu" role="menu" aria-label={t("action.addMenu")} style={{ left, top, width: WIDTH }}>
			{terminals.length > 0 && <div className="add-menu-title">{t("palette.signals")}</div>}
			{terminals.map(row)}
			<div className="add-menu-title">{t("palette.gates")}</div>
			{gates.map(row)}
		</div>
	);
}
