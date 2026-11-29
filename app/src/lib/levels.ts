import { gateItems } from "../constants";
import { translate } from "../i18n";
import type { Connection, GateKind, OutputExpression, PlacedGate, TableState } from "../types";
import type { Doc } from "../hooks/useWorkspace";
import { parseConnections } from "./storage";
import { formulaTable } from "./levelFormula";

export const kinds = ["table", "formula", "basis", "budget", "debug"] as const;
export const logicKinds = gateItems.map(g => g.kind).filter(k => k !== "INPUT" && k !== "OUTPUT");
export type LocalText = { ru: string; en?: string; };
export type StartGate = Pick<PlacedGate, "id" | "kind" | "x" | "y"> & Partial<Pick<PlacedGate, "variable" | "value">> & { locked?: boolean; };
export type Start = { gates: StartGate[]; wires: Connection[]; };
export type Level = {
	format: "logiclab-level"; version: 1; id: string; title: LocalText; description: LocalText;
	kind: typeof kinds[number]; inputs: string[]; outputs: string[];
	target: { table: Record<string, string>; } | { formula: Record<string, string>; };
	constraints: { allowedGates: GateKind[]; maxGates: number | null; };
	stars: { gates: number; }; hints: LocalText[]; start: Start | null;
};
export type ReadyLevel = { level: Level; rows: Record<string, string>; };
export const customId = () => "custom-" + crypto.randomUUID();
export const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
function assert(ok: unknown, field: string): asserts ok {
	if (!ok) throw new Error(translate("lv.invalid", { field }));
}
const nat = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0 && Number(v) < Number.MAX_SAFE_INTEGER;
const local = (v: unknown) => record(v) && typeof v.ru === "string" && v.ru.trim() && (v.en === undefined || typeof v.en === "string");
const names = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every(s => typeof s === "string" && /^[A-Za-z_]\w*$/.test(s));
export const localized = (s: LocalText, lang: "en" | "ru") => s[lang] || s.ru;

export function startDoc(level: Level, start = level.start): Doc {
	const placedGates = (start?.gates ?? []).map(g => {
		const definition = gateItems.find(d => d.kind === g.kind)!;
		return { ...definition, id: g.id, x: g.x, y: g.y, variable: g.variable ?? "", value: g.value ?? false };
	});
	let id = Math.max(0, ...placedGates.map(g => g.id)) + 1;
	for (const kind of ["INPUT", "OUTPUT"] as const) {
		const definition = gateItems.find(d => d.kind === kind)!;
		(kind === "INPUT" ? level.inputs : level.outputs).forEach((variable, index) => {
			if (placedGates.some(g => g.kind === kind && g.variable === variable)) return;
			const x = kind === "INPUT" ? 40 : 480;
			let y = 40 + index * 120;
			while (placedGates.some(g => Math.abs(g.x - x) < 120 && Math.abs(g.y - y) < 100)) y += 120;
			placedGates.push({ ...definition, id: id++, x, y, variable, value: false });
		});
	}
	const connections = start?.wires ?? [];
	return { placedGates, connections, nextId: id, nextWireId: Math.max(0, ...connections.map(w => w.id)) + 1, nextVariable: level.inputs.length };
}

export function validateStart(value: unknown, level: Level): asserts value is Start {
	assert(record(value) && Array.isArray(value.gates) && Array.isArray(value.wires), "start");
	const ids = new Set<number>(), terminals = new Set<string>();
	for (const g of value.gates) {
		assert(record(g) && nat(g.id) && !ids.has(g.id as number) && Number.isFinite(g.x) && Number.isFinite(g.y) &&
			gateItems.some(d => d.kind === g.kind) && (g.locked === undefined || typeof g.locked === "boolean") &&
			(g.value === undefined || typeof g.value === "boolean") && (g.variable === undefined || typeof g.variable === "string"), "start.gates");
		ids.add(g.id as number);
		if (g.kind === "INPUT" || g.kind === "OUTPUT") {
			const name = g.variable as string;
			assert((g.kind === "INPUT" ? level.inputs : level.outputs).includes(name) && !terminals.has(name), "start.variable");
			terminals.add(name);
		} else assert(level.constraints.allowedGates.includes(g.kind as GateKind), "start.kind");
	}
	assert(value.wires.every(w => record(w) && nat(w.id) && ids.has(w.from as number) && ids.has(w.to as number)), "start.wires");
	const doc = startDoc(level, value as Start);
	assert(parseConnections(value.wires, doc.placedGates).length === value.wires.length, "start.wires");
}

export async function validateLevel(v: unknown): Promise<ReadyLevel> {
	assert(record(v) && v.format === "logiclab-level" && v.version === 1, "format/version");
	assert(typeof v.id === "string" && /^(basics-\d{2}|custom-[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(v.id), "id");
	assert(local(v.title) && local(v.description), "title/description");
	assert(kinds.some(k => k === v.kind), "kind");
	assert(names(v.inputs) && v.inputs.length <= 12 && names(v.outputs), "inputs/outputs");
	const all = [...v.inputs, ...v.outputs];
	assert(new Set(all).size === all.length, "inputs/outputs");
	assert(Array.isArray(v.hints) && v.hints.every(local), "hints");
	assert(record(v.constraints) && Array.isArray(v.constraints.allowedGates) && v.constraints.allowedGates.every(k => logicKinds.some(g => g === k)), "allowedGates");
	if (v.kind === "basis") assert(v.constraints.allowedGates.length === 1 && ["NAND", "NOR"].includes(v.constraints.allowedGates[0]), "basis.allowedGates");
	assert(v.constraints.maxGates === null ? v.kind !== "budget" : nat(v.constraints.maxGates), "maxGates");
	assert(record(v.stars) && nat(v.stars.gates), "stars.gates");
	assert(record(v.target) && Object.keys(v.target).length === 1, "target");
	const formula = Object.hasOwn(v.target, "formula");
	assert(v.kind !== "formula" || formula, "target.formula");
	assert(v.kind !== "table" || !formula, "target.table");
	const data = formula ? v.target.formula : v.target.table;
	assert(record(data) && Object.keys(data).length === v.outputs.length, "target.outputs");
	const rows: Record<string, string> = Object.create(null);
	for (const name of v.outputs) {
		const source = data[name];
		assert(Object.hasOwn(data, name) && typeof source === "string", "target." + name);
		if (formula) {
			try { rows[name] = (await formulaTable(source, v.inputs)).map(Number).join(""); }
			catch { throw new Error(translate("lv.badFormula") + " (" + name + ")"); }
		} else {
			assert(source.length === 2 ** v.inputs.length && /^[01]+$/.test(source), "target.table." + name);
			rows[name] = source;
		}
	}
	const level = v as Level;
	if (v.start !== null || v.kind === "debug") validateStart(v.start, level);
	return { level, rows };
}

export async function validatePack(value: unknown) {
	if (!record(value) || value.format !== "logiclab-pack") return [await validateLevel(value)];
	assert(value.version === 1 && typeof value.id === "string" && value.id && local(value.title) && Array.isArray(value.levels) && value.levels.length, "pack");
	const levels = await Promise.all(value.levels.map(validateLevel));
	assert(new Set(levels.map(l => l.level.id)).size === levels.length, "pack.id");
	return levels;
}

export function expandedRows(inputs: string[], output: OutputExpression, table?: TableState) {
	if (table?.status !== "ready") return null;
	const shifts = output.inputs.map(g => inputs.length - 1 - inputs.indexOf(g.variable));
	return Array.from({ length: 2 ** inputs.length }, (_, row) =>
		Number(table.rows[shifts.reduce((i, shift) => (i << 1) | ((row >> shift) & 1), 0)])).join("");
}

export const award = (gates: number, threshold: number, hints: number) => gates > threshold ? 1 : hints ? 2 : 3;
export const unlocked = (ids: string[], index: number, solved: (id: string) => boolean) => index === 0 || solved(ids[index - 1]);

type CheckResult =
	| { status: "incomplete" | "over" | "pending" | "forbidden" | "error"; }
	| { status: "mismatch"; actual: Record<string, string>; }
	| { status: "solved"; stars: number; used: number; };

/** A disconnected spare gate still costs a gate and must have its input pins wired. */
export function checkSolution({ level, rows }: ReadyLevel, doc: Doc, outputs: OutputExpression[], tables: Map<number, TableState>): CheckResult {
	const logic = doc.placedGates.filter(g => g.kind !== "INPUT" && g.kind !== "OUTPUT");
	if (logic.some(g => !level.constraints.allowedGates.includes(g.kind))) return { status: "forbidden" };
	if (level.constraints.maxGates !== null && logic.length > level.constraints.maxGates) return { status: "over" };
	const filled = new Map<number, number>();
	for (const wire of doc.connections) filled.set(wire.to, (filled.get(wire.to) ?? 0) + 1);
	if (doc.placedGates.some(g => (filled.get(g.id) ?? 0) !== g.inputs)) return { status: "incomplete" };
	const actual: Record<string, string> = Object.create(null);
	for (const name of level.outputs) {
		const output = outputs.find(o => o.gate.kind === "OUTPUT" && o.gate.variable === name);
		if (!output) return { status: "incomplete" };
		const table = tables.get(output.gate.id);
		if (table?.status === "error") return { status: "error" };
		if (!table || table.status === "pending") return { status: "pending" };
		const bits = expandedRows(level.inputs, output, table);
		if (!bits) return { status: "incomplete" };
		actual[name] = bits;
	}
	if (level.outputs.some(n => actual[n] !== rows[n])) return { status: "mismatch", actual };
	return { status: "solved", stars: award(logic.length, level.stars.gates, doc.hints ?? 0), used: logic.length };
}
