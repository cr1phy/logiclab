import { useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, Ref, RefObject } from "react";
import { GRID, gateItems } from "../constants";
import type { CameraApi } from "../hooks/useCamera";
import { useSmoothPositions } from "../hooks/useSmoothPositions";
import type { Workspace } from "../hooks/useWorkspace";
import { useI18n } from "../i18n";
import { gateHeight, gateWidth, gatesBounds, snapToGrid } from "../lib/geometry";
import type { GateDefinition, Highlight, PlacedGate, Point } from "../types";
import { AddMenu } from "./AddMenu";
import { ConnectionsLayer } from "./ConnectionsLayer";
import { GateNode } from "./GateNode";
import { HintBar } from "./HintBar";
import type { HintContext } from "./HintBar";
import { OffscreenMarkers } from "./OffscreenMarkers";
import { ZoomControls } from "./ZoomControls";

/** What the rest of the app can ask of the canvas (keyboard commands). */
export type CanvasHandle = {
	openAddMenu: () => void;
	/** The pointer in world coordinates, or null when it is not over the canvas. */
	pointerWorld: () => Point | null;
};

type Props = {
	canvasRef: RefObject<HTMLDivElement | null>;
	handle: Ref<CanvasHandle>;
	workspace: Workspace;
	camera: CameraApi;
	highlight: Highlight;
	/** Current value of each output by gate id; null when it cannot be computed yet. */
	outputValues: Map<number, boolean | null>;
	/** Signal on the output of every gate, for colouring wires. */
	signals: Map<number, boolean | null>;
	hintsVisible: boolean;
	/** Adds a gate centred on a world point (from the add menu). */
	onAdd: (definition: GateDefinition, at: Point) => void;
};

/** `toggle`: the drag started on an input's value box, so a release without movement flips the value. */
type GateDrag = { id: number; pointerId: number; startX: number; startY: number; origins: Map<number, Point>; moved: boolean; toggle: boolean };
type PanDrag = { pointerId: number; startX: number; startY: number; originX: number; originY: number; moved: boolean };
/** Rubber-band selection, in screen coordinates relative to the canvas. */
type Band = { pointerId: number; start: Point; current: Point; additive: boolean };

const MOVE_THRESHOLD = 4;
const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']") !== null;

/**
 * The drawing area: an infinite, pannable and zoomable grid holding gates and wires.
 * Dragging on empty space draws a selection rectangle; Space + drag, the middle button
 * or the wheel move the view.
 */
export function Canvas({ canvasRef, handle, workspace, camera, highlight, outputValues, signals, hintsVisible, onAdd }: Props) {
	const { t } = useI18n();
	const { placedGates, connections, selectedIds, selectedWireId, selectedOutputId, wireDraft, notice, ghosts } = workspace;
	const gateDrag = useRef<GateDrag | null>(null);
	const panDrag = useRef<PanDrag | null>(null);
	const pointer = useRef<Point | null>(null);
	const [band, setBand] = useState<Band | null>(null);
	const [panning, setPanning] = useState(false);
	const [spaceHeld, setSpaceHeld] = useState(false);
	const [addMenu, setAddMenu] = useState<{ screen: Point; world: Point } | null>(null);
	const shownGates = useSmoothPositions(placedGates);
	const { x, y, zoom } = camera.camera;

	/** Pointer position relative to the canvas element. */
	function local(clientX: number, clientY: number): Point {
		const rect = canvasRef.current?.getBoundingClientRect();
		return rect ? { x: clientX - rect.left, y: clientY - rect.top } : { x: 0, y: 0 };
	}
	const toWorld = (clientX: number, clientY: number) => camera.toWorld(local(clientX, clientY));

	// Imperative handle for keyboard commands (Shift+A, paste at the pointer).
	const cameraRef = useRef(camera);
	useEffect(() => { cameraRef.current = camera; });
	useImperativeHandle(handle, () => ({
		openAddMenu: () => {
			if (workspace.allowed?.length === 0) return;
			const element = canvasRef.current;
			const screen = pointer.current ?? { x: (element?.clientWidth ?? 0) / 2, y: (element?.clientHeight ?? 0) / 2 };
			setAddMenu({ screen, world: cameraRef.current.toWorld(screen) });
		},
		pointerWorld: () => pointer.current ? cameraRef.current.toWorld(pointer.current) : null,
	}), [canvasRef, workspace.allowed]);

	// Track the viewport size (for fitting, zoom anchors and off-screen markers).
	const { setViewport } = camera;
	useEffect(() => {
		const element = canvasRef.current;
		if (!element) return;
		const observer = new ResizeObserver(() => setViewport({ width: element.clientWidth, height: element.clientHeight }));
		observer.observe(element);
		return () => observer.disconnect();
	}, [canvasRef, setViewport]);

	// Holding Space turns dragging into panning (as in Figma); it must not press a focused button.
	useEffect(() => {
		function down(event: KeyboardEvent) {
			if (event.code !== "Space" || isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey) return;
			event.preventDefault();
			setSpaceHeld(true);
		}
		function up(event: KeyboardEvent) {
			if (event.code === "Space") setSpaceHeld(false);
		}
		const blur = () => setSpaceHeld(false);
		window.addEventListener("keydown", down);
		window.addEventListener("keyup", up);
		window.addEventListener("blur", blur);
		return () => {
			window.removeEventListener("keydown", down);
			window.removeEventListener("keyup", up);
			window.removeEventListener("blur", blur);
		};
	}, []);

	// Wheel: pan; Ctrl/⌘ + wheel or a trackpad pinch (which arrives as Ctrl + wheel): zoom at the pointer.
	// Registered natively because React's wheel listener is passive and cannot stop page zoom.
	useEffect(() => {
		const element = canvasRef.current;
		if (!element) return;
		function onWheel(event: WheelEvent) {
			if ((event.target as HTMLElement).closest(".add-menu")) return;
			event.preventDefault();
			const scale = event.deltaMode === 1 ? 16 : 1;
			const rect = element!.getBoundingClientRect();
			if (event.ctrlKey || event.metaKey) {
				const delta = Math.max(-60, Math.min(60, event.deltaY * scale));
				cameraRef.current.zoomAt({ x: event.clientX - rect.left, y: event.clientY - rect.top }, Math.exp(-delta * 0.0035));
			} else {
				cameraRef.current.set((current) => ({ ...current, x: current.x - event.deltaX * scale, y: current.y - event.deltaY * scale }));
			}
		}
		element.addEventListener("wheel", onWheel, { passive: false });
		return () => element.removeEventListener("wheel", onWheel);
	}, [canvasRef]);

	function startPan(event: ReactPointerEvent<HTMLElement>) {
		event.preventDefault();
		canvasRef.current?.setPointerCapture(event.pointerId);
		panDrag.current = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: x, originY: y, moved: false };
	}

	function startGateDrag(event: ReactPointerEvent<HTMLDivElement>, gate: PlacedGate) {
		const target = event.target as HTMLElement;
		if (event.button === 1 || (event.button === 0 && spaceHeld)) return startPan(event);
		if (event.button !== 0 || target.closest("button:not(.value-toggle), .port")) return;
		event.preventDefault();
		event.stopPropagation();
		(document.activeElement as HTMLElement | null)?.blur?.();
		if (event.shiftKey) return workspace.selectGate(gate.id, true);
		event.currentTarget.setPointerCapture(event.pointerId);
		// Dragging a selected gate moves the whole selection; any other gate is selected alone.
		const group = selectedIds.has(gate.id) ? selectedIds : new Set([gate.id]);
		if (!selectedIds.has(gate.id)) workspace.selectGate(gate.id);
		const origins = new Map(placedGates.filter((item) => group.has(item.id)).map((item) => [item.id, { x: item.x, y: item.y }]));
		gateDrag.current = { id: gate.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, origins, moved: false, toggle: target.closest(".value-toggle") !== null };
	}

	function moveGateDrag(event: ReactPointerEvent<HTMLDivElement>) {
		const drag = gateDrag.current;
		if (!drag || drag.pointerId !== event.pointerId) return;
		const dx = event.clientX - drag.startX;
		const dy = event.clientY - drag.startY;
		if (!drag.moved && Math.hypot(dx, dy) < MOVE_THRESHOLD) return;
		if (!drag.moved) workspace.beginGesture();
		drag.moved = true;
		const positions = new Map<number, Point>();
		drag.origins.forEach((origin, id) => positions.set(id, { x: snapToGrid(origin.x + dx / zoom), y: snapToGrid(origin.y + dy / zoom) }));
		workspace.moveGates(positions);
	}

	function stopGateDrag(event: ReactPointerEvent<HTMLDivElement>) {
		const drag = gateDrag.current;
		if (drag?.pointerId !== event.pointerId) return;
		gateDrag.current = null;
		if (drag.moved || event.type !== "pointerup") return;
		if (drag.toggle) workspace.toggleInput(drag.id);
		// A click (no drag) on a gate of a multiple selection selects just that gate.
		else if (drag.origins.size > 1) workspace.selectGate(drag.id);
	}

	function startWire(event: ReactPointerEvent<HTMLButtonElement>, gate: PlacedGate) {
		event.preventDefault();
		event.stopPropagation();
		if (!workspace.startWire(gate.id, toWorld(event.clientX, event.clientY))) return;
		// Capture on the canvas so the wire keeps following the pointer over other elements.
		canvasRef.current?.setPointerCapture(event.pointerId);
	}

	/** Empty space: left button draws a selection rectangle (or pans with Space); the middle button pans anywhere. */
	function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
		const target = event.target as HTMLElement;
		if (target.closest(".canvas-overlay")) return;
		const onEmpty = !target.closest(".placed-gate, .connection-group");
		if (event.button === 1 || (event.button === 0 && spaceHeld)) return startPan(event);
		if (event.button !== 0 || !onEmpty) return;
		event.preventDefault();
		(document.activeElement as HTMLElement | null)?.blur?.();
		setAddMenu(null);
		event.currentTarget.setPointerCapture(event.pointerId);
		const start = local(event.clientX, event.clientY);
		setBand({ pointerId: event.pointerId, start, current: start, additive: event.shiftKey });
	}

	function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
		pointer.current = local(event.clientX, event.clientY);
		if (wireDraft) workspace.moveWire(toWorld(event.clientX, event.clientY));
		if (band?.pointerId === event.pointerId) setBand({ ...band, current: pointer.current });
		const pan = panDrag.current;
		if (!pan || pan.pointerId !== event.pointerId) return;
		const dx = event.clientX - pan.startX;
		const dy = event.clientY - pan.startY;
		if (!pan.moved && Math.hypot(dx, dy) < MOVE_THRESHOLD) return;
		if (!pan.moved) setPanning(true);
		pan.moved = true;
		camera.set((current) => ({ ...current, x: pan.originX + dx, y: pan.originY + dy }));
	}

	function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
		if (wireDraft) {
			const port = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>(".input-port");
			if (port) workspace.finishWire(Number(port.dataset.gateId), Number(port.dataset.inputIndex));
			else workspace.cancelWire();
		}
		if (panDrag.current?.pointerId === event.pointerId) {
			panDrag.current = null;
			setPanning(false);
		}
		if (band?.pointerId === event.pointerId) {
			setBand(null);
			const moved = Math.hypot(band.current.x - band.start.x, band.current.y - band.start.y) >= MOVE_THRESHOLD;
			if (!moved) {
				if (!band.additive) workspace.clearSelection();
				return;
			}
			const a = camera.toWorld(band.start);
			const b = camera.toWorld(band.current);
			const left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y);
			const inside = placedGates.filter((gate) => gate.x < right && gate.x + gateWidth(gate.kind) > left && gate.y < bottom && gate.y + gateHeight(gate.kind) > top);
			workspace.selectGates(inside.map((gate) => gate.id), band.additive);
		}
	}

	// A sparser grid when zoomed far out keeps the dots from turning into noise.
	const gridStep = (zoom < 0.5 ? 2 * GRID : GRID) * zoom;
	const bounds = useMemo(() => gatesBounds(placedGates), [placedGates]);
	const allGates = useMemo(() => [...shownGates, ...ghosts.gates], [shownGates, ghosts.gates]);

	const context: HintContext = addMenu ? "add" : wireDraft ? "wire" : band ? "band" : spaceHeld || panning ? "pan"
		: selectedIds.size > 0 ? "selection" : selectedWireId !== null ? "wire-selected" : "idle";
	const bandRect = band && {
		left: Math.min(band.start.x, band.current.x), top: Math.min(band.start.y, band.current.y),
		width: Math.abs(band.current.x - band.start.x), height: Math.abs(band.current.y - band.start.y),
	};

	return (
		<div className={`canvas ${wireDraft ? "connecting" : ""} ${spaceHeld || panning ? "can-pan" : ""} ${panning ? "panning" : ""} ${hintsVisible ? "has-hints" : ""}`} ref={canvasRef}
			onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
			onPointerLeave={() => { pointer.current = null; }}
			onPointerCancel={() => { panDrag.current = null; setPanning(false); setBand(null); workspace.cancelWire(); }}>
			<div className="canvas-grid" style={{ backgroundSize: `${gridStep}px ${gridStep}px`, backgroundPosition: `${x - gridStep / 2}px ${y - gridStep / 2}px` }} />

			<div className="canvas-world" style={{ transform: `translate(${x}px, ${y}px) scale(${zoom})` }}>
				<ConnectionsLayer placedGates={allGates} connections={connections} ghostWires={ghosts.wires} signals={signals} highlightedWireIds={highlight.wireIds}
					selectedWireId={selectedWireId} wireDraft={wireDraft} onWireClick={workspace.selectWire} />
				{shownGates.map((gate) => (
					<GateNode key={gate.id} gate={gate}
						selected={selectedIds.has(gate.id)}
						highlighted={highlight.gateIds.has(gate.id)}
						formulaRoot={selectedOutputId === gate.id}
						removing={false}
						filledInputs={Array.from({ length: gate.inputs }, (_, index) => connections.some((wire) => wire.to === gate.id && wire.input === index))}
						pinSignals={Array.from({ length: gate.inputs }, (_, index) => {
							const wire = connections.find((item) => item.to === gate.id && item.input === index);
							return wire ? signals.get(wire.from) ?? null : null;
						})}
						outputSignal={signals.get(gate.id) ?? null}
						wireActive={wireDraft?.from === gate.id}
						value={gate.kind === "INPUT" ? gate.value : outputValues.get(gate.id) ?? null}
						onDragStart={startGateDrag} onDragMove={moveGateDrag} onDragEnd={stopGateDrag}
						onToggle={workspace.toggleInput} onRemove={workspace.locked?.has(gate.id) ? undefined : workspace.removeGate}
						onWireStart={startWire} />
				))}
				{ghosts.gates.map((gate) => (
					<GateNode key={`ghost-${gate.id}`} gate={gate} selected={false} highlighted={false} formulaRoot={false} removing
						filledInputs={Array.from({ length: gate.inputs }, () => false)} pinSignals={[]} outputSignal={null} wireActive={false} value={gate.kind === "INPUT" ? gate.value : null}
						onDragStart={() => {}} onDragMove={() => {}} onDragEnd={() => {}} onToggle={() => {}} onRemove={() => {}} onWireStart={() => {}} />
				))}
			</div>

			{bandRect && <div className="selection-band" style={bandRect} />}
			{placedGates.length === 0 && <p className="canvas-empty">{t("canvas.empty1")}<br />{t("canvas.empty2")}</p>}
			{notice && <p className={`canvas-notice ${wireDraft ? "" : "canvas-notice-warning"}`} role="status">{t(notice)}</p>}
			<OffscreenMarkers gates={placedGates} camera={camera} />
			{placedGates.length > 0 && <div className="canvas-overlay stats-badge">{t("toolbar.stats", { n: placedGates.length, m: connections.length })}</div>}
			<ZoomControls camera={camera} onFit={() => camera.fit(bounds)} />
			{addMenu && (
				<AddMenu position={addMenu.screen} area={camera.viewport} items={gateItems.filter(g => !workspace.allowed || workspace.allowed.includes(g.kind))}
					onPick={(definition) => { setAddMenu(null); onAdd(definition, addMenu.world); }}
					onClose={() => setAddMenu(null)} />
			)}
			{hintsVisible && <HintBar context={context === "idle" && workspace.allowed ? "level" : context} />}
		</div>
	);
}
