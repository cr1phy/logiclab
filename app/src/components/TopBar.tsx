import { useI18n } from "../i18n";
import { hintFor, useKeymap } from "../keymap";

type Props = {
	levels: boolean; toggleMode: () => void; fromSandbox: () => void; lobby: boolean;
	isDark: boolean;
	onToggleTheme: () => void;
	canClear: boolean;
	onClear: () => void;
	resultsOpen: boolean;
	onToggleResults: () => void;
	onOpenSettings: () => void;
};

function GearIcon() {
	return (
		<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
			<circle cx="12" cy="12" r="3.2" />
			<path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
		</svg>
	);
}

/**
 * Single thin toolbar with the main actions. On macOS it doubles as the window's title bar
 * (`data-tauri-drag-region` lets it move the window). Circuit stats live in a badge on the canvas.
 */
export function TopBar({ levels, toggleMode, fromSandbox, lobby, isDark, onToggleTheme, canClear, onClear, resultsOpen, onToggleResults, onOpenSettings }: Props) {
	const { t } = useI18n();
	const keymap = useKeymap();
	const themeLabel = t(isDark ? "theme.light" : "theme.dark");
	const withKey = (text: string, id: Parameters<typeof hintFor>[1]) => hintFor(keymap, id) ? `${text} (${hintFor(keymap, id)})` : text;
	return (
		<header className="topbar" data-tauri-drag-region>
			<div className="segmented small"><button className={!levels ? "is-active" : ""} aria-pressed={!levels} onClick={() => levels && toggleMode()}>{t("lv.sandbox")}</button>
				<button className={levels ? "is-active" : ""} aria-pressed={levels} onClick={() => !levels && toggleMode()}>{t("lv.levels")}</button></div>
			<div className="topbar-actions" data-tauri-drag-region>
				{!levels && <button className="tool-button" onClick={fromSandbox}>{t("lv.from")}</button>}
				{!lobby && <><button className="tool-button clear-button" type="button" onClick={onClear} disabled={!canClear}
					title={withKey(t("action.clear"), "clear")}>{t("toolbar.clear")}</button>
				<span className="topbar-sep" aria-hidden="true" />
				<button className={`tool-button ${resultsOpen ? "is-active" : ""}`} type="button" onClick={onToggleResults} aria-pressed={resultsOpen}
					title={withKey(t(resultsOpen ? "toolbar.resultsHide" : "toolbar.resultsShow"), "toggle-results")}>{t("toolbar.results")}</button></>}
				<button className="tool-button icon-button theme-button" type="button" onClick={onToggleTheme} aria-label={themeLabel}
					title={withKey(themeLabel, "toggle-theme")}>{isDark ? "☀" : "☾"}</button>
				<button className="tool-button icon-button" type="button" onClick={onOpenSettings} aria-label={t("action.settings")}
					title={withKey(t("action.settings"), "settings")}><GearIcon /></button>
			</div>
		</header>
	);
}
