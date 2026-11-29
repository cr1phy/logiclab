import { startDoc, validateStart } from "./levels";
import type { Level, Start } from "./levels";
import type { Doc } from "../hooks/useWorkspace";

const KEY = "logiclab-level-progress-v1";
type Progress = { bestStars: number; bestGates: number | null; solved: boolean; hintsUsed: boolean; hints: number; draft?: Start; };
const empty = (): Progress => ({ bestStars: 0, bestGates: null, solved: false, hintsUsed: false, hints: 0 });
let volatile: Record<string, Progress> | undefined;
function read(): Record<string, Progress> {
	try {
		if (volatile) return volatile;
		const data = JSON.parse(localStorage.getItem(KEY) ?? "null");
		if (data?.version === 1 && data.entries && typeof data.entries === "object") return data.entries;
	} catch { /* Ignore unreadable storage. */ }
	return {};
}
function write(entries: Record<string, Progress>) {
	try {
		localStorage.setItem(KEY, JSON.stringify({ version: 1, entries }));
		volatile = undefined;
	} catch {
		if (!volatile && typeof window !== "undefined") window.dispatchEvent(new Event("level-storage-full"));
		volatile = entries;
	}
}
export function progress(id: string): Progress {
	const p = read()[id];
	if (!p || !Number.isInteger(p.bestStars) || p.bestStars < 0 || p.bestStars > 3 || !Number.isSafeInteger(p.hints) || p.hints < 0 ||
		(p.bestGates !== null && (!Number.isSafeInteger(p.bestGates) || p.bestGates < 0)) || typeof p.hintsUsed !== "boolean" || p.solved !== (p.bestStars > 0)) return empty();
	return p;
}
export function patchProgress(id: string, changes: Partial<Progress>) {
	write({ ...read(), [id]: { ...progress(id), ...changes } });
}
export function resetProgress(id?: string) {
	const previous = read();
	if (id) { const next = { ...previous }; delete next[id]; write(next); }
	else write({});
	return () => write({ ...read(), ...(id ? { [id]: previous[id] } : previous) });
}
export function initialLevelDoc(level: Level, testing: boolean) {
	const initial = startDoc(level);
	const draft = !testing && progress(level.id).draft;
	if (draft) {
		try {
			validateStart(draft, level);
			const locked = lockedIds(level);
			if (initial.placedGates.every(g => !locked.has(g.id) || draft.gates.some(h => h.id === g.id && h.kind === g.kind && h.variable === g.variable))) return startDoc(level, draft);
		} catch { /* Invalid drafts restart from the published level. */ }
	}
	return initial;
}
export function lockedIds(level: Level) {
	return new Set([...startDoc(level).placedGates.filter(g => g.kind === "INPUT" || g.kind === "OUTPUT").map(g => g.id),
	...(level.start?.gates.filter(g => g.locked).map(g => g.id) ?? [])]);
}
export const toStart = (doc: Pick<Doc, "placedGates" | "connections">): Start => ({
	gates: doc.placedGates.map(({ id, kind, x, y, variable, value }) => ({ id, kind, x, y, variable, value })),
	wires: doc.connections,
});
