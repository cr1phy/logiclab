import { useEffect, useRef, useState } from "react";
import { syncNativeMenu } from "../hooks/useAppCommands";
import { LANGS, setLang, useI18n } from "../i18n";
import type { Lang, MessageKey } from "../i18n";
import { ACTIONS, ACTION_IDS, bindingOf, formatBinding, isDefault, isMac, removeBinding, resetBindings, setBinding, useKeymap } from "../keymap";
import type { ActionId } from "../keymap";

export type SettingsSection = "general" | "keys";

type Props = {
	onReset: () => void;
	open: boolean;
	section: SettingsSection;
	onSection: (section: SettingsSection) => void;
	onClose: () => void;
	isDark: boolean;
	onToggleTheme: () => void;
	hintsVisible: boolean;
	onToggleHints: () => void;
};

const GROUPS: { id: "edit" | "add" | "view"; title: MessageKey }[] = [
	{ id: "edit", title: "settings.groupEdit" },
	{ id: "add", title: "settings.groupAdd" },
	{ id: "view", title: "settings.groupView" },
];

/** Gestures that are not key bindings: shown for reference, not editable. */
const GESTURES: [string, MessageKey][] = [
	["Space + 🖱", "hint.pan"],
	["🖱 ⇧", "hint.addToSelection"],
	[`${isMac ? "⌘" : "^"} + 🖱 / pinch`, "hint.zoom"],
];

/** Settings: language, theme, hint bar, and the key map with rebinding. */
export function SettingsDialog({ onReset, open, section, onSection, onClose, isDark, onToggleTheme, hintsVisible, onToggleHints }: Props) {
	const { t, lang } = useI18n();
	const keymap = useKeymap();
	const ref = useRef<HTMLDialogElement | null>(null);
	/** Action waiting for a key press; `replace` is the binding being changed (none = adding one). */
	const [capture, setCapture] = useState<{ id: ActionId; replace?: string } | null>(null);
	const [note, setNote] = useState<string | null>(null);

	useEffect(() => {
		const dialog = ref.current;
		if (!dialog) return;
		if (open && !dialog.open) dialog.showModal();
		if (!open && dialog.open) dialog.close();
	}, [open]);

	// While capturing, the next key combination goes to the binding (Esc cancels).
	useEffect(() => {
		if (!capture) return;
		function onKey(event: KeyboardEvent) {
			event.preventDefault();
			event.stopImmediatePropagation();
			if (event.code === "Escape" && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) return setCapture(null);
			const binding = bindingOf(event);
			if (!binding) return;
			const takenFrom = setBinding(capture!.id, binding, capture!.replace);
			setNote(takenFrom.length ? t("settings.taken", { key: formatBinding(binding), actions: takenFrom.map((id) => t(ACTIONS[id].label)).join(", ") }) : null);
			setCapture(null);
		}
		window.addEventListener("keydown", onKey, { capture: true });
		return () => window.removeEventListener("keydown", onKey, { capture: true });
	}, [capture, t]);

	// The native menu shows the current bindings.
	useEffect(() => { syncNativeMenu(); }, [keymap]);

	function chooseLang(next: Lang) {
		setLang(next);
		syncNativeMenu();
	}

	return (
		<dialog ref={ref} className="app-dialog settings-dialog" aria-labelledby="settings-title"
			onClose={() => { setCapture(null); setNote(null); onClose(); }}
			onClick={(event) => { if (event.target === ref.current) onClose(); }}>
			<div className="dialog-body">
				<div className="dialog-head">
					<h2 id="settings-title" className="dialog-title">{t("settings.title")}</h2>
					<button className="tool-button icon-button" type="button" aria-label={t("shortcuts.close")} onClick={onClose}>×</button>
				</div>

				<div className="segmented" role="tablist">
					{(["general", "keys"] as SettingsSection[]).map((id) => (
						<button key={id} type="button" role="tab" aria-selected={section === id} className={section === id ? "is-active" : ""} onClick={() => onSection(id)}>
							{t(id === "general" ? "settings.general" : "settings.keys")}
						</button>
					))}
				</div>

				{section === "general" ? (
					<div className="settings-list">
						<div className="settings-row">
							<span>{t("settings.language")}</span>
							<div className="segmented small">
								{LANGS.map((code) => (
									<button key={code} type="button" className={lang === code ? "is-active" : ""} onClick={() => chooseLang(code)}>{code === "ru" ? "Русский" : "English"}</button>
								))}
							</div>
						</div>
						<div className="settings-row">
							<span>{t("settings.theme")}</span>
							<div className="segmented small">
								<button type="button" className={isDark ? "is-active" : ""} onClick={() => { if (!isDark) onToggleTheme(); }}>{t("settings.dark")}</button>
								<button type="button" className={!isDark ? "is-active" : ""} onClick={() => { if (isDark) onToggleTheme(); }}>{t("settings.light")}</button>
							</div>
						</div>
						<button className="tool-button" onClick={onReset}>{t("lv.resetAll")}</button>
						<label className="settings-row">
							<span>{t("settings.hints")}</span>
							<input type="checkbox" className="switch" checked={hintsVisible} onChange={onToggleHints} />
						</label>
					</div>
				) : (
					<div className="keymap">
						{note && <p className="keymap-note">{note}</p>}
						{GROUPS.map((group) => (
							<section key={group.id}>
								<h3 className="panel-title">{t(group.title)}</h3>
								{ACTION_IDS.filter((id) => ACTIONS[id].group === group.id).map((id) => (
									<div className="keymap-row" key={id}>
										<span className="keymap-label">{t(ACTIONS[id].label)}</span>
										<span className="keymap-keys">
											{keymap[id].map((binding) => (
												<span className="keymap-chip" key={binding}>
													<button type="button" className={capture?.id === id && capture.replace === binding ? "is-capturing" : ""}
														title={t("settings.change")} onClick={() => setCapture({ id, replace: binding })}>
														{capture?.id === id && capture.replace === binding ? t("settings.press") : formatBinding(binding)}
													</button>
													<button type="button" className="keymap-remove" aria-label={t("settings.remove")} title={t("settings.remove")} onClick={() => removeBinding(id, binding)}>×</button>
												</span>
											))}
											{capture?.id === id && capture.replace === undefined
												? <span className="keymap-chip"><button type="button" className="is-capturing">{t("settings.press")}</button></span>
												: <button type="button" className="keymap-add" title={t("settings.add")} aria-label={t("settings.add")} onClick={() => setCapture({ id })}>+</button>}
											{!isDefault(id) && <button type="button" className="keymap-reset" title={t("settings.reset")} aria-label={t("settings.reset")} onClick={() => resetBindings(id)}>↺</button>}
										</span>
									</div>
								))}
							</section>
						))}
						<section>
							<h3 className="panel-title">{t("settings.gestures")}</h3>
							{GESTURES.map(([keys, label]) => (
								<div className="keymap-row" key={label}><span className="keymap-label">{t(label)}</span><span className="keymap-keys"><kbd>{keys}</kbd></span></div>
							))}
						</section>
						<button type="button" className="tool-button" onClick={() => { resetBindings(); setNote(null); }}>{t("settings.resetAll")}</button>
					</div>
				)}
			</div>
		</dialog>
	);
}
