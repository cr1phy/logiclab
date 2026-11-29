import { useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import "./levels/levels.css";
import { LevelTask, Modal, type TaskActions } from "./components/LevelTask";
import { LevelList } from "./components/LevelList";
import { LevelEditor } from "./components/LevelEditor";
import { useLevels } from "./hooks/useLevels";
import type { Levels } from "./hooks/useLevels";
import type { Workspace, Doc } from "./hooks/useWorkspace";
import { expandedRows, customId, logicKinds, startDoc } from "./lib/levels";
import type { ReadyLevel } from "./lib/levels";
import { progress, initialLevelDoc, lockedIds, patchProgress, toStart } from "./lib/levelProgress";
import { Canvas } from "./components/Canvas";
import type { CanvasHandle } from "./components/Canvas";
import { FormulaPanel } from "./components/FormulaPanel";
import { SettingsDialog } from "./components/SettingsDialog";
import type { SettingsSection } from "./components/SettingsDialog";
import { Sidebar } from "./components/Sidebar";
import { Toasts } from "./components/Toasts";
import { TopBar } from "./components/TopBar";
import { TruthPanel } from "./components/TruthPanel";
import { useAppCommands } from "./hooks/useAppCommands";
import { useCamera } from "./hooks/useCamera";
import { useSimplifications } from "./hooks/useSimplifications";
import { useToasts } from "./hooks/useToasts";
import { useTruthTables } from "./hooks/useTruthTables";
import { useWorkspace } from "./hooks/useWorkspace";
import { useI18n } from "./i18n";
import { hintFor, isMac, useKeymap } from "./keymap";
import { coreAvailable } from "./lib/core";
import type { NormalForm } from "./lib/core";
import { buildExpressionData, collectHighlight, computeSignals, currentRow } from "./lib/expression";
import { gatesBounds } from "./lib/geometry";
import type { GateDefinition, Point } from "./types";

/** On macOS the window has no title bar of its own: the toolbar takes its place (see `tauri.conf.json`). */
const macTitleBar = coreAvailable && isMac;
const HINTS_KEY = "logiclab-hints";
const noOutputs: ReturnType<typeof buildExpressionData>["outputs"] = [];
const FORM_KEY = "logiclab-normal-form";

function loadForm(): NormalForm {
	try { return localStorage.getItem(FORM_KEY) === "dnf" ? "dnf" : "cnf"; } catch { return "cnf"; }
}

function loadHintsVisible() {
	try { return localStorage.getItem(HINTS_KEY) !== "0"; } catch { return true; }
}

function App() {
	const sandbox = useWorkspace();
	const toast = useToasts();
	const levels = useLevels(toast.show);
	const common = { levels, toast, sandbox };
	return levels.active && levels.mode ? <Game key={levels.active.level.id + levels.revision} ready={levels.active} {...common} /> : <Scene workspace={sandbox} {...common} />;
}
type Common = { levels: Levels; toast: ReturnType<typeof useToasts>; sandbox: Workspace; };
function Game({ ready, ...common }: Common & { ready: ReadyLevel; }) {
	const testing = !!common.levels.editor;
	const [session] = useState(() => ({
		initial: { ...initialLevelDoc(ready.level, testing), hints: testing ? 0 : progress(ready.level.id).hints }, allowed: ready.level.constraints.allowedGates, locked: lockedIds(ready.level),
		persist: (doc: Doc) => { if (!testing) patchProgress(ready.level.id, { draft: toStart(doc), hints: doc.hints ?? 0 }); },
	}));
	const workspace = useWorkspace(session);
	return <Scene {...common} workspace={workspace} />;
}
function Scene({ levels, toast, sandbox, workspace }: Common & { workspace: Workspace; }) {
	const playing = levels.mode && levels.active;
	const lobby = levels.mode && !playing;
	const { placedGates, connections, selectedOutputId } = workspace;
	const { isDark } = sandbox;
	const canvasRef = useRef<HTMLDivElement | null>(null);
	const taskActions = useRef<TaskActions>(null);
	const canvasHandle = useRef<CanvasHandle | null>(null);
	const [resultsOpen, setResultsOpen] = useState(true);
	const [settings, setSettings] = useState<{ open: boolean; section: SettingsSection; }>({ open: false, section: "general" });
	const [hintsVisible, setHintsVisible] = useState(loadHintsVisible);
	const [form, setForm] = useState<NormalForm>(loadForm);
	const [expandedId, setExpandedId] = useState<number | null>(null);
	const camera = useCamera();
	const { t } = useI18n();
	const keymap = useKeymap();
	const { toasts, show: showToast, dismiss: dismissToast } = toast;

	useEffect(() => {
		try {
			localStorage.setItem(HINTS_KEY, hintsVisible ? "1" : "0");
			localStorage.setItem(FORM_KEY, form);
		} catch { /* storage unavailable */ }
	}, [hintsVisible, form]);

	// A toast's "Undo" may be pressed long after it appeared: it must call the current undo, not the one of that render.
	const undoRef = useRef(workspace.undo);
	useEffect(() => { undoRef.current = workspace.undo; });

	/** The visible part of the canvas in world coordinates: new gates are placed there. */
	function visibleArea() {
		const { x, y, zoom } = camera.camera;
		return { x: -x / zoom, y: -y / zoom, width: (canvasRef.current?.clientWidth ?? 760) / zoom };
	}
	const addGate = (definition: GateDefinition, at?: Point | null) => workspace.addGate(definition, visibleArea(), at);

	function clear() {
		if (playing) return taskActions.current?.restart();
		if (!workspace.clearWorkspace()) return false;
		showToast({ text: t("toast.cleared"), action: { label: t("toast.undo"), hint: hintFor(keymap, "undo"), run: () => undoRef.current() } });
	}

	useAppCommands({
		...(lobby ? {} : {
			"undo": workspace.undo,
			"redo": workspace.redo,
			"delete": () => workspace.selectedIds.size > 0 || workspace.selectedWireId !== null ? workspace.deleteSelection() : false,
			"select-all": workspace.selectAll,
			"deselect": () => { if (workspace.wireDraft) workspace.cancelWire(); else workspace.clearSelection(); },
			"copy": workspace.copySelection,
			"cut": workspace.cutSelection,
			"paste": () => workspace.paste(canvasHandle.current?.pointerWorld()),
			"duplicate": workspace.duplicateSelection,
			"clear": clear,
			"add-menu": () => canvasHandle.current?.openAddMenu(),
			"toggle-results": () => setResultsOpen((open) => !open),

			"toggle-hints": () => setHintsVisible((visible) => !visible),
			"zoom-in": camera.zoomIn,
			"zoom-out": camera.zoomOut,
			"zoom-reset": camera.resetZoom,
			"zoom-fit": () => camera.fit(gatesBounds(placedGates)),
		}),
		"check-level": () => { if (!playing) return false; taskActions.current?.check(); },
		"levels-list": () => { if (playing) taskActions.current?.list(); else if (levels.mode) levels.list(); else return false; },
		"level-hint": () => { if (!playing) return false; taskActions.current?.hint(); },
		"toggle-mode": levels.toggle,
		"toggle-theme": sandbox.toggleTheme,
		"settings": () => setSettings({ open: true, section: "general" }),
		"shortcuts": () => setSettings({ open: true, section: "keys" }),
	});

	const expressionData = useMemo(() => buildExpressionData(placedGates, connections), [placedGates, connections]);
	const highlight = useMemo(() => collectHighlight(selectedOutputId, connections), [selectedOutputId, connections]);
	const signals = useMemo(() => computeSignals(placedGates, connections), [placedGates, connections]);
	const { outputs } = expressionData;
	const tables = useTruthTables(outputs);
	const simplifications = useSimplifications(levels.mode ? noOutputs : outputs, form);
	// The derivation widens the results panel; it closes when its output goes away.
	const expanded = outputs.some((output) => output.gate.id === expandedId) ? expandedId : null;

	// The value of an output is read from its truth table, so in the desktop app it comes from the core.
	// Without a table the editor's own value is shown, unless the core rejected the formula.
	const outputValues = useMemo(() => new Map(outputs.map((output) => {
		const table = tables.get(output.gate.id);
		const value = table?.status === "ready" ? table.rows[currentRow(output.inputs)] ?? null
			: table?.status === "error" && table.fromCore ? null
				: output.expr.value;
		return [output.gate.id, value];
	})), [outputs, tables]);

	const shownOutput = outputs.find((output) => output.gate.id === selectedOutputId) ?? outputs[0] ?? null;

	function fromSandbox() {
		const inputs = placedGates.filter(g => g.kind === "INPUT").map(g => g.variable);
		const targets = outputs.filter(o => o.gate.kind === "OUTPUT");
		const rows: Record<string, string> = Object.create(null);
		if (!inputs.length || inputs.length > 12 || !targets.length) return showToast({ text: t("lv.fromError") });
		for (const output of targets) {
			const bits = expandedRows(inputs, output, tables.get(output.gate.id));
			if (!bits) return showToast({ text: t("lv.fromError") });
			rows[output.gate.variable] = bits;
		}
		levels.edit({
			format: "logiclab-level", version: 1, id: customId(), kind: "table", title: { ru: "" }, description: { ru: "" }, inputs,
			outputs: targets.map(o => o.gate.variable), target: { table: rows }, constraints: { allowedGates: [...logicKinds], maxGates: null },
			stars: { gates: placedGates.length - inputs.length - targets.length }, hints: [], start: null
		}, toStart(workspace));
	}
	const group = playing && (playing.level.id.startsWith("basics-") ? levels.builtins : levels.custom);
	const next = group && playing && group[group.findIndex(r => r.level.id === playing.level.id) + 1];

	return (
		<main className={`app-shell ${isDark ? "dark-theme" : "light-theme"} ${macTitleBar ? "mac-title-bar" : ""}`}>
			<TopBar levels={levels.mode} toggleMode={levels.toggle} fromSandbox={fromSandbox} lobby={!!lobby} isDark={isDark} onToggleTheme={sandbox.toggleTheme} canClear={placedGates.length > 0} onClear={clear}
				resultsOpen={resultsOpen} onToggleResults={() => setResultsOpen((open) => !open)}
				onOpenSettings={() => setSettings({ open: true, section: "general" })} />

			{levels.conflict && <Modal title={t("lv.conflict")} close={() => levels.setConflict(null)} actions={<>
				<button autoFocus onClick={() => levels.setConflict(null)}>{t("lv.cancel")}</button>
				<button className="modal-replace" onClick={() => levels.install(levels.conflict!.incoming, true)}>{t("lv.replace")}</button>
				<button className="modal-primary" onClick={() => levels.install(levels.conflict!.incoming, false)}>{t("lv.copy")}</button>
			</>}><p>{t("lv.conflictHelp")}</p></Modal>}
			{lobby ? levels.editor ? <LevelEditor initial={levels.editor.level} start={levels.editor.start} cancel={levels.list} test={r => { levels.edit(r.level, levels.editor!.start); levels.setActive(r); }} /> :
				<LevelList levels={levels} report={text => showToast({ text })} /> :
				<section className={`editor-layout ${resultsOpen ? "with-results" : ""} ${resultsOpen && expanded !== null ? "wide-results" : ""}`}>
					<Sidebar allowed={workspace.allowed} onAddGate={(definition) => addGate(definition)} />

					<div className="canvas-frame">
						<Canvas canvasRef={canvasRef} handle={canvasHandle} workspace={workspace} camera={camera} highlight={highlight}
							outputValues={outputValues} signals={signals} hintsVisible={hintsVisible} onAdd={addGate} />

					</div>

					{/* Always mounted so it can slide in and out; `inert` keeps a closed panel out of the tab order. */}
					<aside className={`results-panel ${resultsOpen ? "is-open" : ""}`} aria-label={t("results.label")} inert={!resultsOpen}>
						<div className="results-inner">
							{playing ? <LevelTask actions={taskActions} ready={playing} workspace={workspace} outputs={outputs} tables={tables} testing={!!levels.editor}
								list={() => levels.editor ? levels.setActive(null) : levels.list()} next={next ? () => levels.setActive(next) : undefined}
								save={() => levels.save(playing)} reset={() => {
									const previous = workspace.doc;
									workspace.replaceDoc({ ...startDoc(playing.level), attempt: crypto.randomUUID() }); workspace.clearSelection(); workspace.cancelWire();
									showToast({ text: t("lv.reset"), action: { label: t("toast.undo"), run: () => { workspace.replaceDoc(previous); if (!levels.editor) patchProgress(playing.level.id, { draft: toStart(previous), hints: previous.hints ?? 0 }); } } });
								}} /> : <><FormulaPanel outputs={outputs} values={outputValues} selectedOutputId={selectedOutputId} onToggleOutput={workspace.toggleOutput}
									simplifications={simplifications} form={form} onForm={setForm} expandedId={expanded} onExpand={setExpandedId} />
								<TruthPanel output={shownOutput} table={shownOutput ? tables.get(shownOutput.gate.id) : undefined} /></>}
						</div>
					</aside>
				</section>}
			<Toasts toasts={toasts} onDismiss={dismissToast} />
			<SettingsDialog onReset={() => { levels.resetAll(); setSettings({ open: false, section: "general" }); }} open={settings.open} section={settings.section} onSection={(section) => setSettings({ open: true, section })}
				onClose={() => setSettings((current) => ({ ...current, open: false }))}
				isDark={isDark} onToggleTheme={sandbox.toggleTheme} hintsVisible={hintsVisible} onToggleHints={() => setHintsVisible((visible) => !visible)} />
		</main>
	);
}

export default App;
