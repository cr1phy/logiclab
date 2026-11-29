import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n";
import { formatBinding, useKeymap } from "../keymap";
import type { ActionId } from "../keymap";

/** What the user is doing right now; the bar shows the keys that matter for it. */
export type HintContext = "level" | "idle" | "selection" | "wire-selected" | "wire" | "band" | "pan" | "add";

/** A hint is an action (its current key is looked up) or a fixed key/gesture with a label. */
type Hint = { action: ActionId; label?: MessageKey } | { key: MessageKey | string; label: MessageKey; raw?: boolean };

const HINTS: Record<HintContext, Hint[]> = {
	level: [{ action: "check-level", label: "lv.check" }, { action: "level-hint", label: "lv.hint" }, { action: "levels-list", label: "lv.list" }, { action: "add-menu" }],
	idle: [
		{ action: "add-menu" },
		{ key: "hint.drag", label: "hint.select" },
		{ key: "hint.spaceDrag", label: "hint.pan" },
		{ action: "select-all" },
		{ action: "undo" },
		{ action: "zoom-fit" },
		{ action: "shortcuts", label: "hint.allKeys" },
	],
	selection: [
		{ action: "delete" },
		{ key: "hint.drag", label: "hint.move" },
		{ action: "duplicate" },
		{ action: "copy" },
		{ action: "cut" },
		{ key: "⇧", label: "hint.addToSelection", raw: true },
		{ action: "deselect" },
	],
	"wire-selected": [
		{ action: "delete", label: "hint.deleteWire" },
		{ action: "deselect" },
		{ action: "undo" },
	],
	wire: [
		{ key: "hint.release", label: "hint.connect" },
		{ action: "deselect", label: "hint.cancel" },
	],
	band: [
		{ key: "⇧", label: "hint.addToSelection", raw: true },
		{ key: "hint.release", label: "hint.selectInside" },
	],
	pan: [
		{ key: "hint.drag", label: "hint.pan" },
		{ key: "hint.wheel", label: "hint.zoom" },
	],
	add: [
		{ key: "hint.letter", label: "hint.addElement" },
		{ key: "Esc", label: "hint.close", raw: true },
	],
};

/** nano-style strip at the bottom of the canvas: inverted key chips with what they do. */
export function HintBar({ context }: { context: HintContext }) {
	const { t } = useI18n();
	const keymap = useKeymap();
	const items = HINTS[context].flatMap((hint) => {
		if ("action" in hint) {
			const binding = keymap[hint.action][0];
			if (!binding) return [];
			return [{ key: formatBinding(binding), label: t(hint.label ?? actionLabel(hint.action)), gesture: false }];
		}
		return [{ key: hint.raw ? hint.key : t(hint.key as MessageKey), label: t(hint.label), gesture: !hint.raw }];
	});
	return (
		<div className="canvas-overlay hint-bar" aria-live="polite">
			{items.map(({ key, label, gesture }) => (
				<span className="hint" key={`${key}-${label}`}><kbd className={gesture ? "gesture" : ""}>{key}</kbd>{label}</span>
			))}
		</div>
	);
}

const ACTION_HINT_LABELS: Partial<Record<ActionId, MessageKey>> = {
	"add-menu": "hint.add", "select-all": "hint.selectAll", "undo": "hint.undo", "zoom-fit": "hint.fit",
	"delete": "hint.delete", "duplicate": "hint.duplicate", "copy": "hint.copy", "cut": "hint.cut", "deselect": "hint.deselect",
};
const actionLabel = (id: ActionId): MessageKey => ACTION_HINT_LABELS[id] ?? "hint.allKeys";
