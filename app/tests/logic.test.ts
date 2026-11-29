import { beforeEach, describe, expect, test } from "bun:test";
import { STORAGE_KEY, gateItems } from "../src/constants";
import { MAX_FORMULA_LENGTH, buildExpressionData, collectHighlight, computeSignals, currentRow } from "../src/lib/expression";
import { findFreeSlot, gateHeight, gateWidth, gatesBounds, roundedPath, segmentsOf, wireRoute } from "../src/lib/geometry";
import { translate } from "../src/i18n";
import { wouldCreateCycle } from "../src/lib/graph";
import { freeInputName, inputName, outputName } from "../src/lib/names";
import { loadWorkspace } from "../src/lib/storage";
import type { Connection, GateKind, PlacedGate } from "../src/types";

const definition = (kind: GateKind) => gateItems.find((item) => item.kind === kind)!;
let nextId = 0;
const gate = (kind: GateKind, extra: Partial<PlacedGate> = {}): PlacedGate =>
	({ ...definition(kind), id: ++nextId, x: 0, y: 0, variable: "", value: false, ...extra });
const wire = (from: PlacedGate, to: PlacedGate, input = 0): Connection => ({ id: ++nextId, from: from.id, to: to.id, input });

describe("formulas", () => {
	const tables: [GateKind, string, string][] = [
		["AND", "&", "0001"], ["OR", "|", "0111"], ["XOR", "^", "0110"],
		["NAND", "~&", "1110"], ["NOR", "~|", "1000"], ["XNOR", "==", "1001"],
	];
	for (const [kind, operator, table] of tables) {
		test(`${kind}: truth table and core notation`, () => {
			const a = gate("INPUT", { variable: "A" }), b = gate("INPUT", { variable: "B" }), g = gate(kind), out = gate("OUTPUT", { variable: "Y" });
			const wires = [wire(a, g, 0), wire(b, g, 1), wire(g, out)];
			const rows = [[false, false], [false, true], [true, false], [true, true]].map(([x, y]) =>
				buildExpressionData([a, b, g, out], wires, new Map([[a.id, x], [b.id, y]])).outputs[0].expr.value ? "1" : "0");
			expect(rows.join("")).toBe(table);
			expect(buildExpressionData([a, b, g, out], wires).outputs[0].expr.source).toBe(`(A ${operator} B)`);
		});
	}

	test("nested formula, its inputs and the current row", () => {
		const a = gate("INPUT", { variable: "A", value: true }), b = gate("INPUT", { variable: "B" }), c = gate("INPUT", { variable: "C", value: true });
		const unused = gate("INPUT", { variable: "D" });
		const and = gate("AND"), not = gate("NOT"), or = gate("OR"), out = gate("OUTPUT", { variable: "Y" });
		const wires = [wire(a, and, 0), wire(b, and, 1), wire(c, not), wire(and, or, 0), wire(not, or, 1), wire(or, out)];
		const [output] = buildExpressionData([a, b, c, unused, and, not, or, out], wires).outputs;
		expect(output.expr).toEqual({ text: "((A ∧ B) ∨ ¬C)", source: "((A & B) | ~C)", value: false });
		expect(output.inputs.map((input) => input.variable)).toEqual(["A", "B", "C"]);
		expect(currentRow(output.inputs)).toBe(0b101);
	});

	test("an unfinished circuit shows ? for free pins and has no value", () => {
		const a = gate("INPUT", { variable: "A" }), and = gate("AND"), out = gate("OUTPUT", { variable: "Y" }), empty = gate("OUTPUT", { variable: "Y1" });
		const { outputs } = buildExpressionData([a, and, out, empty], [wire(a, and, 0), wire(and, out)]);
		expect(outputs.map((output) => output.expr)).toEqual([
			{ text: "(A ∧ ?)", source: null, value: null },
			{ text: "?", source: null, value: null },
		]);
	});

	test("a shared sub-circuit neither freezes the editor nor produces a huge formula", () => {
		const gates = [gate("INPUT", { variable: "A", value: true })];
		const wires: Connection[] = [];
		for (let layer = 0; layer < 60; layer++) {
			const next = gate("AND"), previous = gates[gates.length - 1];
			wires.push(wire(previous, next, 0), wire(previous, next, 1));
			gates.push(next);
		}
		const started = performance.now();
		const [output] = buildExpressionData(gates, wires).outputs;
		expect(performance.now() - started).toBeLessThan(1000);
		expect(output.expr.text.length).toBeLessThanOrEqual(MAX_FORMULA_LENGTH);
		expect(output.expr).toMatchObject({ source: null, value: true });
	});

	test("highlight collects everything feeding an output", () => {
		const a = gate("INPUT"), not = gate("NOT"), out = gate("OUTPUT"), other = gate("NOT");
		const wires = [wire(a, not), wire(not, out), wire(a, other)];
		expect([...collectHighlight(out.id, wires).gateIds].sort()).toEqual([a.id, not.id, out.id].sort());
		expect(collectHighlight(null, wires).gateIds.size).toBe(0);
	});
});

describe("graph and geometry", () => {
	test("cycle detection", () => {
		const wires: Connection[] = [{ id: 1, from: 1, to: 2, input: 0 }, { id: 2, from: 2, to: 3, input: 0 }];
		expect(wouldCreateCycle(wires, 3, 1)).toBe(true);
		expect(wouldCreateCycle(wires, 1, 3)).toBe(false);
	});

	test("outputs are as narrow as inputs", () => {
		expect(gateWidth("OUTPUT")).toBe(gateWidth("INPUT"));
		expect(gateWidth("AND")).toBeGreaterThan(gateWidth("OUTPUT"));
	});

	test("new gates never overlap existing ones", () => {
		const placed: PlacedGate[] = [];
		for (const kind of ["OUTPUT", "AND", "INPUT", "OUTPUT", "OR", "INPUT", "NOT", "XOR"] as GateKind[]) {
			const added = gate(kind, findFreeSlot(placed, definition(kind), 760));
			for (const other of placed) {
				const apart = added.x >= other.x + gateWidth(other.kind) || other.x >= added.x + gateWidth(added.kind) ||
					added.y >= other.y + gateHeight(other.kind) || other.y >= added.y + gateHeight(added.kind);
				expect(apart).toBe(true);
			}
			placed.push(added);
		}
	});
});

describe("terminal names", () => {
	test("inputs: A…Z, then X1, X2", () => {
		expect([0, 25, 26, 27].map(inputName)).toEqual(["A", "Z", "X1", "X2"]);
	});

	test("a new output takes the first free name", () => {
		const outputs = ["Y", "Y1", "Y2"].map((variable) => gate("OUTPUT", { variable }));
		expect(outputName([])).toBe("Y");
		expect(outputName(outputs)).toBe("Y3");
		expect(outputName(outputs.slice(1))).toBe("Y");
		expect(outputName([outputs[0], outputs[2]])).toBe("Y1");
	});
});

describe("saved workspace", () => {
	const store = new Map<string, string>();
	beforeEach(() => {
		store.clear();
		globalThis.localStorage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => void store.set(key, value) } as Storage;
	});
	const load = (value: unknown) => {
		store.set(STORAGE_KEY, typeof value === "string" ? value : JSON.stringify(value));
		return loadWorkspace();
	};
	const saved = (id: number, kind: string) => ({ id, kind, x: 0, y: 0, variable: "", value: false });

	test("garbage is ignored", () => {
		expect(load("not json")).toEqual({});
		expect(load("null")).toEqual({});
	});

	test("invalid gates and wires are dropped", () => {
		const workspace = load({
			placedGates: [saved(1, "INPUT"), saved(2, "NOT"), saved(3, "NOT"), saved(4, "BOGUS"), { id: "x" }],
			connections: [
				{ id: 1, from: 1, to: 2, input: 0 }, { id: 2, from: 2, to: 3, input: 0 },
				{ id: 3, from: 3, to: 2, input: 0 }, // pin already taken (and a cycle)
				{ id: 4, from: 2, to: 1, input: 0 }, // into an input
				{ id: 5, from: 1, to: 3, input: 5 }, // no such pin
				{ id: 6, from: 9, to: 2, input: 0 }, // no such gate
			],
		});
		expect(workspace.placedGates?.map((item) => item.id)).toEqual([1, 2, 3]);
		expect(workspace.connections?.map((item) => item.id)).toEqual([1, 2]);
	});

	test("duplicate ids are dropped and counters never fall behind the data", () => {
		const workspace = load({
			placedGates: [saved(5, "INPUT"), saved(5, "NOT"), saved(7, "INPUT")],
			connections: [],
			nextId: 2, nextWireId: -4, nextVariable: -3,
		});
		expect(workspace.placedGates?.map((item) => item.id)).toEqual([5, 7]);
		expect(workspace).toMatchObject({ nextId: 8, nextWireId: 1, nextVariable: 2 });
	});
});

describe("signals", () => {
	test("every gate carries its current value; unfinished gates are unknown", () => {
		const d = gate("INPUT", { variable: "D", value: true }), b = gate("INPUT", { variable: "B", value: true });
		const not = gate("NOT"), xor = gate("XOR"), out = gate("OUTPUT", { variable: "Y" }), open = gate("AND");
		const wires = [wire(b, not), wire(d, xor, 0), wire(not, xor, 1), wire(xor, out), wire(d, open, 0)];
		const signals = computeSignals([d, b, not, xor, out, open], wires);
		expect(signals.get(not.id)).toBe(false);
		expect(signals.get(xor.id)).toBe(true);
		expect(signals.get(out.id)).toBe(true);
		expect(signals.get(open.id)).toBe(null);
	});

	test("new gates land on the grid", () => {
		const slot = findFreeSlot([], definition("AND"), 760);
		expect(slot.x % 20).toBe(0);
		expect(slot.y % 20).toBe(0);
	});
});

describe("wire routing", () => {
	const inside = (point: { x: number; y: number }, gate: PlacedGate) =>
		point.x > gate.x && point.x < gate.x + gateWidth(gate.kind) && point.y > gate.y && point.y < gate.y + gateHeight(gate.kind);

	test("a forward wire turns once, on the grid", () => {
		const source = gate("INPUT", { x: 0, y: 0 }), target = gate("AND", { x: 200, y: 100 });
		const route = wireRoute(source, target, 1);
		expect(route).toHaveLength(4);
		for (const point of route) { expect(point.x % 20).toBe(0); expect(point.y % 20).toBe(0); }
	});

	test("a backward wire goes around the target instead of through it", () => {
		const target = gate("XOR", { x: 100, y: 100 }), source = gate("AND", { x: 300, y: 0 });
		const route = wireRoute(source, target, 1);
		expect(route.length).toBeGreaterThan(4);
		// Sample every segment: no point of the wire may lie inside the target's body.
		for (let index = 1; index < route.length; index += 1) {
			for (let step = 0; step <= 10; step += 1) {
				const point = { x: route[index - 1].x + (route[index].x - route[index - 1].x) * step / 10, y: route[index - 1].y + (route[index].y - route[index - 1].y) * step / 10 };
				expect(inside(point, target)).toBe(false);
			}
		}
	});

	test("rounded path drops repeated and collinear points", () => {
		expect(roundedPath([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }])).toBe("M 0 0 L 20 0");
	});

	test("bounds of gates", () => {
		expect(gatesBounds([])).toBe(null);
		expect(gatesBounds([gate("INPUT", { x: 20, y: 40 }), gate("AND", { x: 100, y: 0 })])).toEqual({ x: 20, y: 0, width: 200, height: 80 });
	});
});

describe("i18n", () => {
	test("both languages fill placeholders", () => {
		expect(translate("toolbar.stats", { n: 5, m: 4 }, "ru")).toBe("Элементы: 5 · Соединения: 4");
		expect(translate("toolbar.stats", { n: 5, m: 4 }, "en")).toBe("Elements: 5 · Wires: 4");
	});
});

describe("wire routing around obstacles", () => {
	test("a forward wire picks a lane that does not cross a gate in between", () => {
		const d = gate("INPUT", { x: 0, y: 0 }), xor = gate("XOR", { x: 180, y: -20 }), and = gate("AND", { x: 420, y: 200 });
		const route = wireRoute(d, and, 0, [d, xor, and]);
		const box = { left: xor.x, top: xor.y, right: xor.x + gateWidth("XOR"), bottom: xor.y + gateHeight("XOR") };
		for (let index = 1; index < route.length; index += 1) {
			const [a, b] = [route[index - 1], route[index]];
			const overlaps = Math.min(a.x, b.x) < box.right && Math.max(a.x, b.x) > box.left && Math.min(a.y, b.y) < box.bottom && Math.max(a.y, b.y) > box.top;
			expect(overlaps).toBe(false);
		}
	});
});

describe("wires do not run along each other", () => {
	test("crossed inputs: the later wire leaves the lane taken by the other gate's wire", () => {
		// a (top) feeds the lower pin and b (bottom) the upper one: by default both would use the same lane.
		const a = gate("INPUT", { x: 0, y: 0 }), b = gate("INPUT", { x: 0, y: 200 }), and = gate("AND", { x: 300, y: 80 });
		const first = wireRoute(a, and, 1, [a, b, and]);
		const second = wireRoute(b, and, 0, [a, b, and], segmentsOf(first, a.id));
		const verticals = (route: { x: number; y: number }[]) => route.slice(1).flatMap((p, i) =>
			p.x === route[i].x && p.y !== route[i].y ? [{ x: p.x, low: Math.min(p.y, route[i].y), high: Math.max(p.y, route[i].y) }] : []);
		for (const v of verticals(second)) {
			for (const w of verticals(first)) {
				expect(v.x === w.x && Math.min(v.high, w.high) > Math.max(v.low, w.low)).toBe(false);
			}
		}
		expect(verticals(wireRoute(b, and, 0, [a, b, and])).some((v) => verticals(first).some((w) => v.x === w.x))).toBe(true);
	});
});

describe("pasted inputs get free names", () => {
	test("names already taken are skipped", () => {
		const taken = ["A", "B", "D"].map((variable) => gate("INPUT", { variable }));
		expect(freeInputName(2, taken)).toEqual({ name: "C", index: 2 });
		expect(freeInputName(3, taken)).toEqual({ name: "E", index: 4 });
	});
});

describe("key bindings", () => {
	test("formatting and accelerators", async () => {
		const { formatBinding, toAccelerator, keyName } = await import("../src/keymap");
		expect(keyName("KeyA")).toBe("A");
		expect(keyName("Digit1")).toBe("1");
		expect(keyName("ShiftLeft")).toBe(null);
		expect(toAccelerator("Mod+Shift+=")).toBe("CmdOrCtrl+Shift+Equal");
		expect(["^⇧L", "⌘⇧L"]).toContain(formatBinding("Mod+Shift+L"));
	});
});
