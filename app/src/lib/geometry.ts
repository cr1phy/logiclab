import { GRID, NODE_HEIGHT, NODE_WIDTH, TERMINAL_HEIGHT, TERMINAL_WIDTH } from "../constants";
import type { GateDefinition, GateKind, PlacedGate, Point } from "../types";

const isTerminal = (kind: GateKind | undefined) => kind === "INPUT" || kind === "OUTPUT";

/** Terminals (inputs and outputs) are smaller than logic gates. */
export function gateWidth(kind: GateKind | undefined) {
	return isTerminal(kind) ? TERMINAL_WIDTH : NODE_WIDTH;
}

export function gateHeight(kind: GateKind | undefined) {
	return isTerminal(kind) ? TERMINAL_HEIGHT : NODE_HEIGHT;
}

/** Rounds a coordinate to the nearest grid line. */
export function snapToGrid(value: number) {
	return Math.round(value / GRID) * GRID;
}

/** Where a wire leaves the gate (middle of its right edge). */
export function outputPortPoint(gate: PlacedGate): Point {
	return { x: gate.x + gateWidth(gate.kind), y: gate.y + gateHeight(gate.kind) / 2 };
}

/** Vertical offset of an input pin from the top of its gate. */
export function inputPortOffset(kind: GateKind, input: number) {
	if (kind === "OUTPUT" || kind === "NOT") return gateHeight(kind) / 2;
	return input === 0 ? GRID : NODE_HEIGHT - GRID;
}

/** Where a wire enters the gate (its left edge, at the given pin). */
export function inputPortPoint(gate: PlacedGate, input: number): Point {
	return { x: gate.x, y: gate.y + inputPortOffset(gate.kind, input) };
}

type Box = { left: number; top: number; right: number; bottom: number };

/** A gate's body plus half a grid step around it, so wires do not run along its edge (where its pins are). */
const boxOf = (gate: PlacedGate): Box => ({
	left: gate.x - GRID / 2, top: gate.y - GRID / 2,
	right: gate.x + gateWidth(gate.kind) + GRID / 2, bottom: gate.y + gateHeight(gate.kind) + GRID / 2,
});

/** Whether the axis-aligned segment a–b passes through the inside of `box`. */
function crosses(a: Point, b: Point, box: Box) {
	const left = Math.min(a.x, b.x);
	const right = Math.max(a.x, b.x);
	const top = Math.min(a.y, b.y);
	const bottom = Math.max(a.y, b.y);
	return left < box.right && right > box.left && top < box.bottom && bottom > box.top;
}

/** A straight piece of an already routed wire; `owner` is the id of the gate driving it. */
export type WireSegment = { a: Point; b: Point; owner: number };

/** Whether two axis-aligned segments lie on the same line and share more than a point. */
function overlaps(a: Point, b: Point, other: WireSegment) {
	if (a.x === b.x && other.a.x === other.b.x && a.x === other.a.x) {
		return Math.min(Math.max(a.y, b.y), Math.max(other.a.y, other.b.y)) > Math.max(Math.min(a.y, b.y), Math.min(other.a.y, other.b.y));
	}
	if (a.y === b.y && other.a.y === other.b.y && a.y === other.a.y) {
		return Math.min(Math.max(a.x, b.x), Math.max(other.a.x, other.b.x)) > Math.max(Math.min(a.x, b.x), Math.min(other.a.x, other.b.x));
	}
	return false;
}

/**
 * Whether the polyline crosses any of the boxes, or runs along a wire driven by another gate
 * (wires of the same gate may share a trunk: they carry the same signal).
 */
function blocked(points: Point[], boxes: Box[], taken: WireSegment[] = [], owner = -1) {
	for (let index = 1; index < points.length; index += 1) {
		const a = points[index - 1];
		const b = points[index];
		if (a.x === b.x && a.y === b.y) continue;
		if (boxes.some((box) => crosses(a, b, box))) return true;
		if (taken.some((segment) => segment.owner !== owner && overlaps(a, b, segment))) return true;
	}
	return false;
}

/** Segments of a routed polyline, for `taken` of the wires routed after it. */
export function segmentsOf(points: Point[], owner: number): WireSegment[] {
	return points.slice(1).map((point, index) => ({ a: points[index], b: point, owner }));
}

/** Up to `count` values: `first`, then `first ± step`, `first ± 2·step`, … filtered by `allowed`. */
function candidates(first: number, step: number, count: number, allowed: (value: number) => boolean) {
	const values = [first];
	for (let k = 1; values.length < count && k < count * 2; k += 1) values.push(first + k * step, first - k * step);
	return values.filter(allowed);
}

/**
 * Corner points of a wire from `source`'s output to pin `input` of `target`, all on grid lines,
 * avoiding the bodies of `obstacles` (other gates) and running along no wire in `taken` that is
 * driven by another gate, where a simple route can.
 *
 * A forward wire makes one vertical run. Its preferred lane is just before the target; two-pin
 * gates use two lanes so their wires never share a vertical run (when both pins are fed from above,
 * the top pin takes the inner lane; from below, the outer one). Other lanes between the gates are
 * tried when the preferred one would cross a gate.
 *
 * A wire going backwards (the target is left of the source) goes around both gates instead of
 * crossing them, on the nearest free horizontal lane.
 */
export function wireRoute(source: PlacedGate, target: PlacedGate, input: number, obstacles: PlacedGate[] = [], taken: WireSegment[] = []): Point[] {
	const start = outputPortPoint(source);
	const end = inputPortPoint(target, input);
	const exitX = start.x + GRID;
	const boxes = obstacles.filter((gate) => gate.id !== source.id && gate.id !== target.id).map(boxOf);
	const entryLane = (fromAbove: boolean) => {
		const outer = target.inputs > 1 && (input === 0 ? !fromAbove : fromAbove);
		return end.x - GRID * (outer ? 2 : 1);
	};

	if (end.x - GRID >= exitX) {
		const forward = (laneX: number) => [start, { x: laneX, y: start.y }, { x: laneX, y: end.y }, end];
		const preferred = Math.max(exitX, entryLane(start.y < end.y));
		const lanes = [preferred, ...candidates(preferred - GRID, -GRID, 64, (x) => x >= exitX && x !== preferred)];
		const free = lanes.find((x) => !blocked(forward(x), boxes, taken, source.id)) ?? lanes.find((x) => !blocked(forward(x), boxes));
		return forward(free ?? preferred);
	}

	const sourceBox = boxOf(source);
	const targetBox = boxOf(target);
	const backward = (laneY: number) => {
		const entryX = entryLane(laneY < end.y);
		return [start, { x: exitX, y: start.y }, { x: exitX, y: laneY }, { x: entryX, y: laneY }, { x: entryX, y: end.y }, end];
	};
	let preferred: number;
	if (sourceBox.bottom + GRID <= targetBox.top - GRID) preferred = targetBox.top - GRID;
	else if (sourceBox.top - GRID >= targetBox.bottom + GRID) preferred = targetBox.bottom + GRID;
	else {
		const above = Math.min(sourceBox.top, targetBox.top) - GRID;
		const below = Math.max(sourceBox.bottom, targetBox.bottom) + GRID;
		preferred = Math.abs(start.y - above) <= Math.abs(start.y - below) ? above : below;
	}
	const ownBoxes = [...boxes, sourceBox, targetBox];
	const lanes = candidates(preferred, GRID, 40, () => true);
	// The first and last segments start inside the source's and end inside the target's box by design.
	const clear = (laneY: number, wires: WireSegment[]) => {
		const route = backward(laneY);
		return !blocked(route.slice(1, -1), ownBoxes) && !blocked(route, boxes, wires, source.id);
	};
	const free = lanes.find((laneY) => clear(laneY, taken)) ?? lanes.find((laneY) => clear(laneY, []));
	return backward(free ?? preferred);
}

/** Route of a wire still being drawn: from the source's output to the pointer. */
export function draftRoute(source: PlacedGate, pointer: Point): Point[] {
	const start = outputPortPoint(source);
	const exitX = start.x + GRID;
	return [start, { x: exitX, y: start.y }, { x: exitX, y: pointer.y }, pointer];
}

/** The same polyline without repeated points and without points in the middle of a straight run. */
export function cleanPolyline(points: Point[]) {
	return points.filter((point, index) => index === 0 || point.x !== points[index - 1].x || point.y !== points[index - 1].y)
		.filter((point, index, list) => {
			if (index === 0 || index === list.length - 1) return true;
			const prev = list[index - 1];
			const next = list[index + 1];
			return (prev.x - point.x) * (next.y - point.y) !== (prev.y - point.y) * (next.x - point.x);
		});
}

/** SVG path through `points` with rounded corners; repeated and collinear points are dropped. */
export function roundedPath(points: Point[], radius = 8) {
	const clean = cleanPolyline(points);
	if (clean.length === 0) return "";
	let path = `M ${clean[0].x} ${clean[0].y}`;
	for (let index = 1; index < clean.length - 1; index += 1) {
		const prev = clean[index - 1];
		const point = clean[index];
		const next = clean[index + 1];
		const inLength = Math.hypot(point.x - prev.x, point.y - prev.y);
		const outLength = Math.hypot(next.x - point.x, next.y - point.y);
		const r = Math.min(radius, inLength / 2, outLength / 2);
		const before = { x: point.x - (point.x - prev.x) / inLength * r, y: point.y - (point.y - prev.y) / inLength * r };
		const after = { x: point.x + (next.x - point.x) / outLength * r, y: point.y + (next.y - point.y) / outLength * r };
		path += ` L ${before.x} ${before.y} Q ${point.x} ${point.y} ${after.x} ${after.y}`;
	}
	const last = clean[clean.length - 1];
	return `${path} L ${last.x} ${last.y}`;
}

/** Smallest rectangle around the given gates, or null when there are none. */
export function gatesBounds(gates: PlacedGate[]) {
	if (gates.length === 0) return null;
	const left = Math.min(...gates.map((gate) => gate.x));
	const top = Math.min(...gates.map((gate) => gate.y));
	const right = Math.max(...gates.map((gate) => gate.x + gateWidth(gate.kind)));
	const bottom = Math.max(...gates.map((gate) => gate.y + gateHeight(gate.kind)));
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * First free grid cell for a new gate, scanning from `origin` (the top-left of the visible area).
 * Scanning cells instead of relying on the gate
 * count prevents overlap when gate sizes are mixed or old gates were deleted.
 */
export function findFreeSlot(placedGates: PlacedGate[], definition: GateDefinition, canvasWidth: number, origin: Point = { x: 0, y: 0 }): Point {
	const width = gateWidth(definition.kind);
	const height = gateHeight(definition.kind);
	const columns = Math.max(1, Math.floor((canvasWidth - 2 * GRID) / 160));
	let slot = 0;
	const left = snapToGrid(origin.x) + GRID;
	const top = snapToGrid(origin.y) + GRID;
	let x = left;
	let y = top;
	while (slot < 1000) {
		x = left + (slot % columns) * 160;
		y = top + Math.floor(slot / columns) * 120;
		const overlaps = placedGates.some((gate) => {
			const otherWidth = gateWidth(gate.kind);
			const otherHeight = gateHeight(gate.kind);
			return x < gate.x + otherWidth + 18 && x + width + 18 > gate.x &&
				y < gate.y + otherHeight + 18 && y + height + 18 > gate.y;
		});
		if (!overlaps) break;
		slot += 1;
	}
	return { x, y };
}
