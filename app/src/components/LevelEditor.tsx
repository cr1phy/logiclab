import { useRef, useState } from "react";
import { useI18n } from "../i18n";
import { kinds, logicKinds, validateLevel } from "../lib/levels";
import type { Level, ReadyLevel, Start } from "../lib/levels";

export function LevelEditor({ initial, start, test, cancel }: { initial: Level; start: Start | null; test: (l: ReadyLevel) => void; cancel: () => void; }) {
	const { t } = useI18n();
	const [language, setLanguage] = useState<"ru" | "en">("ru");
	const [draft, set] = useState(initial);
	const [inputs, setInputs] = useState(initial.inputs.join(", "));
	const [outputs, setOutputs] = useState(initial.outputs.join(", "));
	const [startText, setStart] = useState(JSON.stringify(initial.start ?? start ?? { gates: [], wires: [] }, null, 2));
	const [error, setError] = useState("");
	const [attempted, setAttempted] = useState(false);
	const titleInput = useRef<HTMLInputElement>(null);
	const descriptionInput = useRef<HTMLTextAreaElement>(null);
	const titleMissing = !draft.title.ru.trim();
	const descriptionMissing = !draft.description.ru.trim();
	const showMissing = attempted && language === "ru";
	const names = (s: string) => s.split(/[\s,]+/).filter(Boolean);
	const ins = names(inputs), outs = names(outputs);
	const count = ins.length <= 12 ? 2 ** ins.length : 0;
	const formula = "formula" in draft.target;
	const data = "formula" in draft.target ? draft.target.formula : draft.target.table;

	const targetValues = Object.fromEntries(outs.map(name => {
		const value = Object.hasOwn(data, name) ? data[name] : "";
		return [name, formula ? value : value.padEnd(count, "0").slice(0, count)];
	}));
	function changeTarget(name: string, value: string) {
		const values = { ...data, [name]: value };
		set({ ...draft, target: formula ? { formula: values } : { table: values } });
	}
	async function submit() {
		setAttempted(true);
		setError("");
		if (titleMissing || descriptionMissing) {
			setLanguage("ru");
			requestAnimationFrame(() => (titleMissing ? titleInput : descriptionInput).current?.focus());
			return;
		}
		try {
			test(await validateLevel({
				...draft, inputs: ins, outputs: outs,
				target: formula ? { formula: targetValues } : { table: targetValues },
				start: draft.kind === "debug" || initial.start ? JSON.parse(startText) : null
			}));
		} catch (e) { setError(e instanceof SyntaxError ? t("lv.startJsonError") : e instanceof Error ? e.message : t("lv.fileError")); }
	}
	let parsed: Start | null = null;
	try { const v = JSON.parse(startText); if (Array.isArray(v?.gates) && v.gates.every((g: unknown) => g && typeof g === "object")) parsed = v; } catch { /* Keep incomplete JSON editable. */ }
	return <section className="level-page level-editor"><div className="author-shell">
		<header className="author-head">
			<div><button className="author-back" onClick={cancel}>← {t("lv.list")}</button><h1>{t("lv.editor")}</h1></div>
			<button className="author-test" onClick={submit}>{t("lv.test")} →</button>
		</header>
		{error && <p className="author-error" role="alert">{error}</p>}
		<div className="author-grid"><div className="author-column">
		<section className="author-card"><header><h2>{t("lv.brief")}</h2><div className="author-lang">
			{(["ru","en"] as const).map(code => <button key={code} aria-pressed={language===code} onClick={() => setLanguage(code)}>{code.toUpperCase()}</button>)}
		</div></header>
		<label>{t("lv.title")}<input ref={titleInput} aria-required={language === "ru"} aria-invalid={showMissing && titleMissing} aria-describedby={showMissing && titleMissing ? "titleMissing" : undefined} value={draft.title[language] ?? ""} placeholder={t("lv.titleExample")} onChange={e => set({...draft,title:{...draft.title,[language]:e.target.value}})}/>{showMissing && titleMissing && <small className="field-error" id="titleMissing">{t("lv.titleMissing")}</small>}</label>
		<label>{t("lv.description")}<textarea ref={descriptionInput} aria-required={language === "ru"} aria-invalid={showMissing && descriptionMissing} aria-describedby={showMissing && descriptionMissing ? "descriptionMissing" : undefined} rows={3} value={draft.description[language] ?? ""} onChange={e => set({...draft,description:{...draft.description,[language]:e.target.value}})}/>{showMissing && descriptionMissing && <small className="field-error" id="descriptionMissing">{t("lv.descriptionMissing")}</small>}</label>
		<label>{t("lv.kind")}<select value={draft.kind} onChange={e => {
			const kind = e.target.value as Level["kind"];
			set({ ...draft, kind, target: kind === "formula" && !formula ? { formula: {} } : kind === "table" && formula ? { table: {} } : draft.target });
		}}>{kinds.map(k => <option key={k} value={k}>{t(`lv.${k}`)}</option>)}</select></label>
		</section>
		<section className="author-card"><header><h2>{t("lv.rules")}</h2></header>
		<fieldset className="gate-options"><legend>{t("lv.allowed")}</legend>{logicKinds.map(k => <label key={k}><input type="checkbox" checked={draft.constraints.allowedGates.includes(k)} onChange={e => set({ ...draft, constraints: { ...draft.constraints, allowedGates: e.target.checked ? [...draft.constraints.allowedGates, k] : draft.constraints.allowedGates.filter(a => a !== k) } })} />{k}</label>)}</fieldset>
		<div className="author-limits"><label>{t("lv.budget")}<input type="number" min="0" value={draft.constraints.maxGates ?? ""} onChange={e => set({ ...draft, constraints: { ...draft.constraints, maxGates: e.target.value === "" ? null : Number(e.target.value) } })} /></label>
		<label>{t("lv.threshold")}<input type="number" min="0" value={draft.stars.gates} onChange={e => set({ ...draft, stars: { gates: Number(e.target.value) } })} /></label></div>
		</section></div>
		<div className="author-column"><section className="author-card target-card"><header><h2>{t("lv.target")}</h2><span className="author-arity">{ins.length} → {outs.length}</span></header>
		<div className="author-ports">
		<label>{t("lv.inputs")}<input value={inputs} onChange={e => setInputs(e.target.value)} /></label>
		<label>{t("lv.outputs")}<input value={outputs} onChange={e => setOutputs(e.target.value)} /></label>
		</div>
		{draft.kind !== "table" && draft.kind !== "formula" && <select aria-label={t("lv.target")} value={formula ? "formula" : "table"} onChange={e => set({ ...draft, target: e.target.value === "formula" ? { formula: {} } : { table: {} } })}><option value="table">{t("lv.table")}</option><option value="formula">{t("lv.formula")}</option></select>}
		{formula ? outs.map((n, i) => <label key={i}>{n} = <input value={Object.hasOwn(data, n) ? data[n] : ""} onChange={e => changeTarget(n, e.target.value)} /></label>) :
			<div className="level-table"><table><thead><tr>{ins.map((n,j) => <th key={j}>{n}</th>)}{outs.map((n, i) => <th key={i}>{n}</th>)}</tr></thead><tbody>
				{Array.from({ length: count }, (_, i) => <tr key={i}>{ins.map((_,j) => <td key={j}>{i >> (ins.length-j-1) & 1}</td>)}{outs.map((n, j) => {
					const bits = targetValues[n];
					return <td key={j}><button aria-pressed={bits[i] === "1"} aria-label={n+" · "+i.toString(2).padStart(ins.length,"0")} onClick={() => changeTarget(n, bits.slice(0, i) + (bits[i] === "0" ? "1" : "0") + bits.slice(i + 1))}>{bits[i]}</button></td>;
				})}</tr>)}</tbody></table></div>}
		</section><details className="author-card" open={draft.hints.length > 0 || undefined}><summary>{t("lv.hintList")}</summary>
		{(["ru","en"] as const).map(lang => <label key={lang}>{t("lv.hints")} ({lang.toUpperCase()})<textarea value={draft.hints.map(h => h[lang] ?? "").join("\n")} onChange={e => {
			const lines = e.target.value.split("\n");
			const length = lang === "ru" ? lines.length : Math.max(lines.length,draft.hints.length);
			set({ ...draft, hints: Array.from({length}, (_,i) => ({ ...(draft.hints[i] ?? {ru:""}), [lang]: lines[i] ?? "" })).filter(h => length > 1 || h.ru || h.en) });
		}}/></label>)}</details>
		{(draft.kind === "debug" || initial.start) && <fieldset><legend>{t("lv.start")}</legend><textarea rows={10} value={startText} onChange={e => setStart(e.target.value)} />
			{parsed?.gates.filter(g => g.kind !== "INPUT" && g.kind !== "OUTPUT").map((g, i) => <label key={i}><input type="checkbox" checked={!!g.locked} onChange={e => setStart(JSON.stringify({ ...parsed, gates: parsed!.gates.map(h => h === g ? { ...g, locked: e.target.checked } : h) }, null, 2))} />{t("lv.lock")} {String(g.kind)} #{String(g.id)}</label>)}</fieldset>}
		<p className="author-note">{t("lv.authorHint")}</p>
		</div></div></div></section>;
}
