import { describe, expect, test } from "bun:test";
import pack from "../src/levels/basics.json";
import refs from "./level-solutions.json";
import { award, checkSolution, expandedRows, startDoc, unlocked, validateLevel, validatePack, validateStart } from "../src/lib/levels";
import type { Start } from "../src/lib/levels";
import { browserFormula } from "../src/lib/levelFormula";
import { decodeCode, encodeCode } from "../src/lib/levelExchange";
import { buildExpressionData } from "../src/lib/expression";

describe("published curriculum", () => {
	for (const source of pack.levels) test(source.id, async () => {
		const ready = await validateLevel(source);
		const { level, rows } = ready;
		const solution = (refs as Record<string, unknown>)[level.id];
		validateStart(solution, level);
		const doc = startDoc(level, solution);
		const gates = doc.placedGates.filter(g => g.kind !== "INPUT" && g.kind !== "OUTPUT");
		expect(gates.every(g => level.constraints.allowedGates.includes(g.kind))).toBe(true);
		expect(gates.length).toBeLessThanOrEqual(level.constraints.maxGates ?? Infinity);
		expect(award(gates.length, level.stars.gates, 0)).toBe(3);
		const grade = (start: typeof doc) => {
			const { outputs } = buildExpressionData(start.placedGates, start.connections);
			const tables = new Map(outputs.map(o => [o.gate.id, { status: "ready" as const, rows: browserFormula(o.expr.source!, o.inputs.map(g => g.variable)) }]));
			return checkSolution(ready, start, outputs, tables);
		};
		expect(grade(doc)).toEqual({ status: "solved", stars: 3, used: gates.length });
		if (level.kind === "debug") expect(grade(startDoc(level)).status).toBe("mismatch");
		if (level.kind === "budget") expect(grade({ ...doc, placedGates: [...doc.placedGates, ...gates] }).status).toBe("over");
		for (let i = 0; i < 2 ** level.inputs.length; i++) {
			const assignments = new Map(doc.placedGates.filter(g => g.kind === "INPUT").map(g =>
				[g.id, Boolean(i >> (level.inputs.length - 1 - level.inputs.indexOf(g.variable)) & 1)]));
			const actual = buildExpressionData(doc.placedGates, doc.connections, assignments);
			for (const output of actual.outputs) expect(output.expr.value).toBe(rows[output.label][i] === "1");
		}
	});
});
test("target parsing follows core precedence, including right-associative implication", () => {
	expect(browserFormula("0 -> 1 -> 0", [])).toEqual([true]);
	expect(browserFormula("~A | B & A", ["A", "B"])).toEqual([true, true, false, true]);
	expect(() => browserFormula("1 | missing", [])).toThrow();
	expect(() => browserFormula("A &", ["A"])).toThrow();
});
test("malformed files fail before use", async () => {
	const base = pack.levels[0];
	for (const change of [{ version: 2 }, { kind: "bad" }, { inputs: ["A", "A"] }, { inputs: ["A-B"] }, { outputs: ["A"] }, { inputs: Array.from({ length: 13 }, (_, i) => "X" + i) },
	{ title: { ru: false } }, { target: { table: { Y: "101" } } }, { constraints: { allowedGates: ["INPUT"], maxGates: null } }, { target: { table: { Y: "01" }, formula: { Y: "A" } } },
	{ kind: "formula", target: { formula: { Y: "~B" } } }, { start: { gates: [], wires: [{ from: 1, to: 2, input: 0, id: 1 }] } }]) {
		await expect(validateLevel({ ...base, ...change })).rejects.toThrow();
	}
	const { level } = await validateLevel(pack.levels[1]);
	const loop: Start = { gates: [{ id: 1, x: 0, y: 0, kind: "NOT" }, { id: 2, x: 80, y: 80, kind: "NOT" }], wires: [{ id: 1, from: 1, to: 2, input: 0 }, { id: 2, from: 2, to: 1, input: 0 }] };
	expect(() => validateStart(loop, level)).toThrow();
	await expect(validatePack({ ...pack, levels: [base, base] })).rejects.toThrow();
});
test("codes preserve Unicode levels and packs", async () => {
	const code = await encodeCode(pack);
	expect(code).toMatch(/^LL1:[\w-]+$/);
	expect((await validatePack(await decodeCode(code))).length).toBe(16);
	await expect(decodeCode("LL1:bad")).rejects.toThrow();
});
test("stars, unlocking and expansion across unused inputs", async () => {
	expect([award(2, 1, 0), award(1, 1, 1), award(1, 1, 0)]).toEqual([1, 2, 3]);
	expect([0, 1, 2].map(i => unlocked(["a", "b", "c"], i, id => id === "a"))).toEqual([true, true, false]);
	const { level } = await validateLevel(pack.levels[0]);
	const doc = startDoc(level);
	const [output] = buildExpressionData(doc.placedGates, [{ id: 1, from: 1, to: 2, input: 0 }]).outputs;
	expect(expandedRows(["B", "A"], output, { status: "ready", rows: [false, true] })).toBe("0101");
});

test("drafts, best results and reset undo survive storage round trips", async () => {
	const { initialLevelDoc, patchProgress, progress, resetProgress, toStart } = await import("../src/lib/levelProgress");
	const previous = globalThis.localStorage;
	const entries = new Map<string, string>();
	globalThis.localStorage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => entries.set(key, value) } as Storage;
	try {
		const { level } = await validateLevel(pack.levels[0]);
		const initial = startDoc(level);
		const draft = toStart(initial);
		draft.wires = [{ id: 1, from: 1, to: 2, input: 0 }];
		patchProgress(level.id, { draft, bestStars: 2, bestGates: 0, solved: true, hints: 1, hintsUsed: true });
		expect(initialLevelDoc(level, false).connections).toEqual(draft.wires);
		expect(initialLevelDoc(level, true).connections).toEqual([]);
		const undo = resetProgress();
		expect(progress(level.id).solved).toBe(false);
		undo();
		expect(progress(level.id)).toMatchObject({ bestStars: 2, hints: 1, draft });
		patchProgress(level.id, { draft: { gates: [], wires: [] } });
		expect(initialLevelDoc(level, false)).toEqual(initial);
		entries.set("logiclab-level-progress-v1", "{");
		expect(progress(level.id).bestStars).toBe(0);
		expect(initialLevelDoc(level, false)).toEqual(initial);
	} finally { globalThis.localStorage = previous; }
});
