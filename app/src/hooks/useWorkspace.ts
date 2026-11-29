import { useEffect, useState } from "react";
import type { MessageKey } from "../i18n";
import { findFreeSlot, gateHeight, gateWidth, gatesBounds, snapToGrid } from "../lib/geometry";
import { wouldCreateCycle } from "../lib/graph";
import { freeInputName, terminalName } from "../lib/names";
import { loadWorkspace, saveWorkspace } from "../lib/storage";
import type { Connection, GateDefinition, PlacedGate, Point, WireDraft } from "../types";
import { GRID } from "../constants";
import { reducedMotion } from "./useCamera";

/** The circuit itself: what undo/redo restores and what is saved. */
export type Doc = { attempt?: string; hints?: number; placedGates: PlacedGate[]; connections: Connection[]; nextId: number; nextWireId: number; nextVariable: number };
/** Gates and wires copied with ⌘C, positions as they were. */
export type Clipboard = { gates: PlacedGate[]; wires: Connection[] };

const HISTORY_LIMIT = 200;
/** How long deleted gates and wires fade out, ms. */
const LEAVE_MS = 160;
/** Each paste without a pointer position lands this much further from the original. */
const PASTE_OFFSET = 2 * GRID;

/** Shared between windows of the session (and kept when the circuit is cleared). */
let clipboard: Clipboard | null = null;

/**
 * All editor state and the actions that change it: the circuit (with undo/redo history),
 * the selection, the wire being drawn, theme, and "ghosts" of just-deleted elements that
 * are still fading out on the canvas.
 */
export function useWorkspace(session?: { initial: Doc; allowed: GateDefinition["kind"][]; locked: Set<number>; persist: (doc: Doc) => void }) {
	const [initial] = useState(loadWorkspace);
	const [doc, setDoc] = useState<Doc>(() => session?.initial ?? ({
		placedGates: initial.placedGates ?? [], connections: initial.connections ?? [],
		nextId: initial.nextId ?? 1, nextWireId: initial.nextWireId ?? 1, nextVariable: initial.nextVariable ?? 0,
	}));
	const [history, setHistory] = useState<{ past: Doc[]; future: Doc[] }>({ past: [], future: [] });
	const [isDark, setIsDark] = useState(initial.isDark ?? false);
	const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
	const [selectedWireId, setSelectedWireId] = useState<number | null>(null);
	const [selectedOutputId, setSelectedOutputId] = useState<number | null>(null);
	const [wireDraft, setWireDraft] = useState<WireDraft | null>(null);
	/** Message shown over the canvas, as a translation key. */
	const [notice, setNotice] = useState<MessageKey | null>(null);
	const [ghosts, setGhosts] = useState<{ gates: PlacedGate[]; wires: Connection[] }>({ gates: [], wires: [] });
	const [pasteCount, setPasteCount] = useState(0);
	const { placedGates, connections } = doc;

	useEffect(() => {
		if (session) session.persist(doc);
		else saveWorkspace({ version: 2, ...doc, isDark });
	}, [doc, isDark, session]);

	// A rejection message fades on its own; the hint shown while a wire is being drawn stays.
	useEffect(() => {
		if (!notice || wireDraft) return;
		const timer = window.setTimeout(() => setNotice(null), 4000);
		return () => window.clearTimeout(timer);
	}, [notice, wireDraft]);

	/** Applies a change to the circuit as one undoable step. */
	function commit(next: Doc) {
		setHistory((current) => ({ past: [...current.past.slice(1 - HISTORY_LIMIT), doc], future: [] }));
		setDoc(next);
	}

	/** Records the current circuit before a gesture (dragging) that changes it in many small steps. */
	function beginGesture() {
		setHistory((current) => ({ past: [...current.past.slice(1 - HISTORY_LIMIT), doc], future: [] }));
	}

	/** Drops selection state that points at elements which no longer exist. */
	function pruneSelection(next: Doc) {
		const ids = new Set(next.placedGates.map((gate) => gate.id));
		setSelectedIds((current) => new Set([...current].filter((id) => ids.has(id))));
		setSelectedWireId((current) => current !== null && next.connections.some((wire) => wire.id === current) ? current : null);
		setSelectedOutputId((current) => current !== null && ids.has(current) ? current : null);
	}

	function undo() {
		const previous = history.past.at(-1);
		if (!previous) return false;
		setHistory({ past: history.past.slice(0, -1), future: [doc, ...history.future] });
		setDoc(previous);
		pruneSelection(previous);
		setWireDraft(null);
		return true;
	}

	function redo() {
		const next = history.future[0];
		if (!next) return false;
		setHistory({ past: [...history.past, doc], future: history.future.slice(1) });
		setDoc(next);
		pruneSelection(next);
		return true;
	}

	/** Shows deleted elements fading out for a moment; purely visual, the circuit has already changed. */
	function leave(gates: PlacedGate[], wires: Connection[]) {
		if (reducedMotion() || (gates.length === 0 && wires.length === 0)) return;
		setGhosts((current) => ({ gates: [...current.gates, ...gates], wires: [...current.wires, ...wires] }));
		const gateIds = new Set(gates.map((gate) => gate.id));
		const wireIds = new Set(wires.map((wire) => wire.id));
		window.setTimeout(() => setGhosts((current) => ({
			gates: current.gates.filter((gate) => !gateIds.has(gate.id)),
			wires: current.wires.filter((wire) => !wireIds.has(wire.id)),
		})), LEAVE_MS);
	}

	/** New gate with the next free id and terminal name; an empty circuit numbers from scratch (A, B, …). */
	function createGate(definition: GateDefinition, position: Point, base: Doc): [PlacedGate, Doc] {
		const fresh = base.placedGates.length === 0;
		const id = fresh ? 1 : base.nextId;
		// Inputs take the next unused name: after A, B the next is C even if C was pasted in already.
		const input = definition.kind === "INPUT" ? freeInputName(fresh ? 0 : base.nextVariable, base.placedGates) : null;
		const variable = input ? input.name : terminalName(definition, 0, base.placedGates);
		const gate = { ...definition, id, variable, value: false, ...position };
		return [gate, {
			...base,
			placedGates: [...base.placedGates, gate],
			nextId: id + 1,
			nextVariable: input ? input.index + 1 : fresh ? 0 : base.nextVariable,
			nextWireId: fresh ? 1 : base.nextWireId,
		}];
	}

	/**
	 * Adds a gate centred on `at` (world coordinates, e.g. the pointer), or in the first free
	 * cell of the visible area `view` when there is no point. The new gate becomes the selection.
	 */
	function addGate(definition: GateDefinition, view: { x: number; y: number; width: number }, at?: Point | null) {
		if (session && !session.allowed.includes(definition.kind)) return;
		const position = at
			? { x: snapToGrid(at.x - gateWidth(definition.kind) / 2), y: snapToGrid(at.y - gateHeight(definition.kind) / 2) }
			: findFreeSlot(placedGates, definition, view.width, view);
		const [gate, next] = createGate(definition, position, doc);
		commit(next);
		setSelectedIds(new Set([gate.id]));
		setSelectedWireId(null);
		setNotice(null);
	}

	/** Removes gates (and every wire touching them) plus the given wires, as one step. */
	function removeElements(gateIds: Set<number>, wireIds: Set<number> = new Set()) {
		gateIds = new Set([...gateIds].filter(id => !session?.locked.has(id)));
		if (gateIds.size === 0 && wireIds.size === 0) return;
		const gone = (wire: Connection) => wireIds.has(wire.id) || gateIds.has(wire.from) || gateIds.has(wire.to);
		leave(placedGates.filter((gate) => gateIds.has(gate.id)), connections.filter(gone));
		const next = { ...doc, placedGates: placedGates.filter((gate) => !gateIds.has(gate.id)), connections: connections.filter((wire) => !gone(wire)) };
		commit(next);
		pruneSelection(next);
		setSelectedIds(new Set());
		setSelectedWireId(null);
		setWireDraft((current) => current && gateIds.has(current.from) ? null : current);
		setNotice(null);
	}

	const removeGate = (id: number) => removeElements(new Set([id]));
	const removeConnection = (id: number) => removeElements(new Set(), new Set([id]));
	const deleteSelection = () => removeElements(selectedIds, selectedWireId === null ? new Set() : new Set([selectedWireId]));

	/** Moves gates during a drag (not recorded: `beginGesture` saved the state before it). */
	function moveGates(positions: Map<number, Point>) {
		setDoc((current) => ({ ...current, placedGates: current.placedGates.map((gate) => {
			const position = positions.get(gate.id);
			return position ? { ...gate, ...position } : gate;
		}) }));
	}

	function toggleInput(id: number) {
		commit({ ...doc, placedGates: placedGates.map((gate) => gate.id === id ? { ...gate, value: !gate.value } : gate) });
	}

	/** Selects a gate; with `additive` (Shift) it is added to or removed from the selection. */
	function selectGate(id: number, additive = false) {
		setSelectedWireId(null);
		setSelectedIds((current) => {
			if (!additive) return current.has(id) && current.size === 1 ? current : new Set([id]);
			const next = new Set(current);
			if (next.has(id)) next.delete(id);
			else next.add(id);
			return next;
		});
	}

	function selectGates(ids: Iterable<number>, additive = false) {
		setSelectedWireId(null);
		setSelectedIds((current) => new Set([...(additive ? current : []), ...ids]));
	}

	function selectAll() {
		selectGates(placedGates.map((gate) => gate.id));
	}

	function selectWire(id: number) {
		setSelectedWireId(id);
		setSelectedIds(new Set());
	}

	function clearSelection() {
		setSelectedIds(new Set());
		setSelectedWireId(null);
	}

	function toggleOutput(id: number) {
		setSelectedOutputId((current) => current === id ? null : id);
		clearSelection();
	}

	/** Starts drawing a wire from a gate's output. Returns false if the gate has no output. */
	function startWire(from: number, point: Point) {
		const source = placedGates.find((gate) => gate.id === from);
		if (!source || source.kind === "OUTPUT") return false;
		setWireDraft({ from, ...point });
		setNotice("wire.hint");
		return true;
	}

	function moveWire(point: Point) {
		setWireDraft((current) => current ? { ...current, ...point } : current);
	}

	function rejectWire(reason: MessageKey) {
		setNotice(reason);
		setWireDraft(null);
	}

	/** Drops the wire being drawn onto input pin `input` of gate `to`. */
	function finishWire(to: number, input: number) {
		if (!wireDraft) return;
		const from = wireDraft.from;
		const source = placedGates.find((gate) => gate.id === from);
		const target = placedGates.find((gate) => gate.id === to);
		if (!source || !target || source.kind === "OUTPUT" || target.kind === "INPUT" || input < 0 || input >= target.inputs) {
			return rejectWire("wire.invalid");
		}
		if (from === to) return rejectWire("wire.self");
		if (wouldCreateCycle(connections, from, to)) return rejectWire("wire.cycle");
		// A pin holds one wire: the new wire replaces whatever was connected there.
		commit({
			...doc,
			connections: [...connections.filter((wire) => !(wire.to === to && wire.input === input)), { id: doc.nextWireId, from, to, input }],
			nextWireId: doc.nextWireId + 1,
		});
		setSelectedWireId(null);
		setWireDraft(null);
		setNotice(null);
	}

	function cancelWire() {
		setWireDraft(null);
		setNotice(null);
	}

	/** Empties the circuit at once (undoable); returns false when it was already empty. */
	function clearWorkspace() {
		if (session) { commit(session.initial); clearSelection(); cancelWire(); return true; }
		if (placedGates.length === 0) return false;
		leave(placedGates, connections);
		commit({ ...doc, placedGates: [], connections: [] });
		clearSelection();
		setSelectedOutputId(null);
		setWireDraft(null);
		setNotice(null);
		return true;
	}

	/** Copies the selected gates and the wires between them. Returns false when nothing is selected. */
	function copySelection() {
		const gates = placedGates.filter((gate) => selectedIds.has(gate.id));
		if (gates.length === 0) return false;
		clipboard = { gates, wires: connections.filter((wire) => selectedIds.has(wire.from) && selectedIds.has(wire.to)) };
		setPasteCount(0);
		return true;
	}

	function cutSelection() {
		if (!copySelection()) return false;
		deleteSelection();
		return true;
	}

	/**
	 * Pastes `data` (default: the clipboard) with its top-left corner at `at`, or offset from
	 * where it was copied. Pasted inputs and outputs get fresh names; the pasted gates become the selection.
	 */
	function paste(at?: Point | null, data: Clipboard | null = clipboard) {
		if (!data || data.gates.length === 0) return false;
		if (session && data.gates.some(g => !session.allowed.includes(g.kind))) return false;
		const bounds = gatesBounds(data.gates)!;
		const step = pasteCount + 1;
		const dx = at ? snapToGrid(at.x) - bounds.x : PASTE_OFFSET * step;
		const dy = at ? snapToGrid(at.y) - bounds.y : PASTE_OFFSET * step;
		let next = doc;
		const newIds = new Map<number, number>();
		for (const original of data.gates) {
			const { kind, name, symbol, inputs } = original;
			const [gate, after] = createGate({ kind, name, symbol, inputs }, { x: original.x + dx, y: original.y + dy }, next);
			gate.value = original.value;
			newIds.set(original.id, gate.id);
			next = after;
		}
		const wires = data.wires.map((wire, index) => ({ ...wire, id: next.nextWireId + index, from: newIds.get(wire.from)!, to: newIds.get(wire.to)! }));
		commit({ ...next, connections: [...next.connections, ...wires], nextWireId: next.nextWireId + wires.length });
		selectGates(newIds.values());
		if (!at) setPasteCount(step);
		return true;
	}

	function duplicateSelection() {
		const gates = placedGates.filter((gate) => selectedIds.has(gate.id));
		if (gates.length === 0) return false;
		return paste(null, { gates, wires: connections.filter((wire) => selectedIds.has(wire.from) && selectedIds.has(wire.to)) });
	}

	/** Undoing a circuit edit cannot unsee a hint. History from another attempt keeps its own hints. */
	function revealHint() {
		const hints = (doc.hints ?? 0) + 1;
		const update = (entry: Doc) => entry.attempt === doc.attempt ? { ...entry, hints } : entry;
		setDoc(update);
		setHistory(h => ({ past: h.past.map(update), future: h.future.map(update) }));
	}

	function toggleTheme() {
		setIsDark((current) => !current);
	}

	const liveIds = new Set(placedGates.map((gate) => gate.id));
	const liveWireIds = new Set(connections.map((wire) => wire.id));

	return {
		hints: doc.hints ?? 0, revealHint, doc, allowed: session?.allowed, locked: session?.locked, replaceDoc: commit, placedGates, connections, isDark, selectedIds, selectedWireId, selectedOutputId, wireDraft, notice,
		/** Elements fading out after deletion (minus any that undo brought back). */
		ghosts: { gates: ghosts.gates.filter((gate) => !liveIds.has(gate.id)), wires: ghosts.wires.filter((wire) => !liveWireIds.has(wire.id)) },
		canUndo: history.past.length > 0, canRedo: history.future.length > 0,
		hasClipboard: clipboard !== null,
		undo, redo, beginGesture,
		addGate, removeGate, removeConnection, deleteSelection, moveGates, toggleInput,
		selectGate, selectGates, selectAll, selectWire, clearSelection, toggleOutput,
		startWire, moveWire, finishWire, cancelWire,
		clearWorkspace, copySelection, cutSelection, paste, duplicateSelection, toggleTheme,
	};
}

export type Workspace = ReturnType<typeof useWorkspace>;
