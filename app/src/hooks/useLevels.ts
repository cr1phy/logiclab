import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import basics from "../levels/basics.json";
import { coreAvailable } from "../lib/core";
import { customId, validatePack, validateLevel } from "../lib/levels";
import type { Level, ReadyLevel, Start } from "../lib/levels";
import { readFile, readPath, decodeCode } from "../lib/levelExchange";
import { resetProgress } from "../lib/levelProgress";
import { translate as t } from "../i18n";
import type { Toast } from "./useToasts";

const KEY = "logiclab-custom-levels-v1";
export function useLevels(show: (toast: Omit<Toast, "id">) => void) {
	const [mode, setMode] = useState(false);
	const [builtins, setBuiltins] = useState<ReadyLevel[]>([]);
	const [custom, setCustom] = useState<ReadyLevel[]>([]);
	const [active, setActive] = useState<ReadyLevel | null>(null);
	const [editor, setEditor] = useState<{ level: Level; start: Start | null; } | null>(null);
	const [conflict, setConflict] = useState<{ incoming: ReadyLevel[]; } | null>(null);
	const [revision, refresh] = useState(0);
	const library = useRef<ReadyLevel[]>([]);
	useEffect(() => {
		let live = true;
		validatePack(basics).then(v => { if (live) setBuiltins(v); }).catch(e => show({ text: String(e) }));
		async function load() {
			try {
				const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
				if (!Array.isArray(raw)) return;
				const result = await Promise.allSettled(raw.map(validateLevel));
				const restored = result.flatMap(r => r.status === "fulfilled" ? [r.value] : []);
				if (live) { library.current = restored; setCustom(restored); }
			} catch { /* Ignore invalid local data. */ }
		}
		void load();
		return () => { live = false; };
	}, [show]);
	useEffect(() => {
		const warn = () => show({ text: t("lv.storage") });
		window.addEventListener("level-storage-full", warn);
		return () => window.removeEventListener("level-storage-full", warn);
	}, [show]);
	function store(next: ReadyLevel[]) {
		try { localStorage.setItem(KEY, JSON.stringify(next.map(r => r.level))); }
		catch { show({ text: t("lv.storage") }); }
		library.current = next; setCustom(next);
	}
	function list() { setEditor(null); setActive(null); setMode(true); }
	function edit(level: Level, start: Start | null = level.start) { setEditor({ level, start }); setActive(null); setMode(true); }
	function save(r: ReadyLevel) {
		store([...library.current.filter(l => l.level.id !== r.level.id), r]);
		resetProgress(r.level.id); list();
	}
	function duplicate(r: ReadyLevel) {
		store([...library.current, { ...r, level: { ...r.level, id: customId() } }]);
	}
	function remove(r: ReadyLevel) {
		store(library.current.filter(l => l.level.id !== r.level.id));
		const restore = resetProgress(r.level.id);
		show({
			text: t("lv.deleted"), action: {
				label: t("toast.undo"), run: () => {
					if (!library.current.some(l => l.level.id === r.level.id)) { store([...library.current, r]); restore(); }
				}
			}
		});
	}
	function install(incoming: ReadyLevel[], replace: boolean) {
		let next = [...library.current];
		const installed = incoming.map(r => {
			const exists = next.some(v => v.level.id === r.level.id);
			const builtin = basics.levels.some(b => b.id === r.level.id);
			const keep = builtin ? replace : r.level.id.startsWith("custom-") && (!exists || replace);
			const id = keep ? r.level.id : customId();
			const item = { ...r, level: { ...r.level, id } };
			next = [...next.filter(v => v.level.id !== id), item];
			return item;
		});
		store(next);
		for (const item of installed) resetProgress(item.level.id);
		setConflict(null); refresh(v => v + 1); list();
		if (installed.length === 1) setActive(installed[0]);
	}
	async function receive(data: unknown) {
		const incoming = await validatePack(data);
		const reserved = incoming.some(r => basics.levels.some(b => b.id === r.level.id));
		if (reserved || incoming.some(r => library.current.some(v => v.level.id === r.level.id))) {
			setConflict({ incoming });
		} else install(incoming, false);
	}
	const receiver = useRef(receive);
	useEffect(() => { receiver.current = receive; });
	useEffect(() => {
		if (!mode) return;
		let live = true;
		const accept = async (data: Promise<unknown>) => {
			try { const value = await data; if (live) await receiver.current(value); } catch (err) { show({ text: err instanceof Error && !(err instanceof SyntaxError) ? err.message : t("lv.fileError") }); }
		};
		const prevent = (e: DragEvent) => e.preventDefault();
		const drop = (e: DragEvent) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f && !coreAvailable) void accept(readFile(f)); };
		window.addEventListener("dragover", prevent); window.addEventListener("drop", drop);
		const native = coreAvailable ? getCurrentWebview().onDragDropEvent(({ payload }) => {
			if (payload.type === "drop" && payload.paths[0]) void accept(readPath(payload.paths[0]).then(JSON.parse));
		}) : null;
		return () => { live = false; window.removeEventListener("dragover", prevent); window.removeEventListener("drop", drop); void native?.then(stop => stop()); };
	}, [mode, show]);
	useEffect(() => {
		if (!mode || active || editor) return;
		let live = true;
		// WebKit presents a native Paste prompt for an unapproved clipboard read.
		// Browsers without a permission query use the explicit paste-code dialog.
		navigator.permissions?.query({ name: "clipboard-read" as PermissionName }).then(async permission => {
			if (!live || permission.state !== "granted") return;
			const code = await navigator.clipboard.readText();
			if (live && code.startsWith("LL1:")) show({
				text: t("lv.clipboard"), action: {
					label: t("lv.open"), run: () => {
						void decodeCode(code).then(v => receiver.current(v)).catch(() => show({ text: t("lv.fileError") }));
					}
				}
			});
		}).catch(() => { });
		return () => { live = false; };
	}, [mode, active, editor, show]);
	function resetAll() {
		const undo = resetProgress();
		if (mode) list(); refresh(v => v + 1);
		show({ text: t("lv.resetAll"), action: { label: t("toast.undo"), run: () => { undo(); if (mode) list(); refresh(v => v + 1); } } });
	}
	return {
		mode, isImported: (id: string) => custom.some(c => c.level.id === id), toggle: () => { if (mode) { setMode(false); setActive(null); setEditor(null); } else list(); }, list, active, setActive, editor, edit,
		custom: custom.filter(v => v.level.id.startsWith("custom-")), builtins: builtins.map(v => custom.find(c => c.level.id === v.level.id) ?? v), save, duplicate, remove, receive, conflict, setConflict, install, resetAll, revision
	};
}
export type Levels = ReturnType<typeof useLevels>;
