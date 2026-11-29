import { useRef, useState } from "react";
import { useI18n } from "../i18n";
import type { Levels } from "../hooks/useLevels";
import { customId, localized, logicKinds, unlocked } from "../lib/levels";
import { progress } from "../lib/levelProgress";
import { decodeCode, copyCode, encodeCode, exportFile, openNative, readFile } from "../lib/levelExchange";
import { coreAvailable } from "../lib/core";
import { Modal } from "./LevelTask";

export function LevelList({ levels, report }: { levels: Levels; report: (s: string) => void; }) {
	const { lang, t } = useI18n();
	const input = useRef<HTMLInputElement>(null);
	const [manual, setManual] = useState("");
	const [code, setCode] = useState<string | null>(null);
	const [codeError, setCodeError] = useState("");
	const run = (task: Promise<unknown>) => void task.catch(e => report(e instanceof SyntaxError ? t("lv.fileError") : String(e)));
	const [mine, setMine] = useState(false);
	const group = mine ? levels.custom : levels.builtins;
	const scores = group.map(r => progress(r.level.id));
	const done = scores.filter(s => s.solved).length;
	const next = group.find((_, i) => !scores[i].solved);
	function create() {
		levels.edit({ format: "logiclab-level", version: 1, id: customId(), title: { ru: "" }, description: { ru: "" }, kind: "table", inputs: ["A"], outputs: ["Y"], target: { table: { Y: "01" } }, constraints: { allowedGates: [...logicKinds], maxGates: null }, stars: { gates: 1 }, hints: [], start: null });
	}
	return <section className="level-page level-library"><div className="library-inner">
		<header className="library-header"><h1>{t("lv.levels")}</h1><div className="level-actions">
			<button onClick={() => coreAvailable ? run(openNative().then(d => d && levels.receive(d))) : input.current?.click()}>{t("lv.openFile")}</button>
			<button onClick={() => { setCodeError(""); setCode(""); }}>{t("lv.pasteCode")}</button>
			<input hidden type="file" ref={input} accept=".json" onChange={e => {
				const f = e.target.files?.[0]; e.target.value = ""; if (f) run(readFile(f).then(levels.receive));
			}}/>
		</div></header>
		<nav className="library-tabs" aria-label={t("lv.levels")}>{[false,true].map(personal =>
			<button key={String(personal)} aria-pressed={mine === personal} onClick={() => setMine(personal)}>
				{t(personal ? "lv.mine" : "lv.basics")} <span>{personal ? levels.custom.length : levels.builtins.length}</span>
			</button>)}</nav>
		<div className="course-banner"><div>
			<h2>{t(mine ? "lv.mine" : "lv.basics")}</h2>
			<p>{group.length ? t("lv.completed",{done,total:group.length}) : t("lv.emptyMine")}</p>
			{group.length > 0 && <progress aria-label={t("lv.completed",{done,total:group.length})} value={done} max={group.length}/>}
		</div><div className="course-start">
			{mine ? <button onClick={create}>＋ {t("lv.create")}</button> : next && <button onClick={() => levels.setActive(next)}>{t(done ? "lv.continue" : "lv.begin")} · {localized(next.level.title,lang)} →</button>}
		</div></div>
		{group.length > 0 && <div className="library-tools"><button onClick={() => run(exportFile({format:"logiclab-pack",version:1,id:mine?"custom":"basics",title:{ru:mine?"Мои уровни":"Основы",en:mine?"My levels":"Basics"},levels:group.map(r=>r.level)},mine?"custom":"basics"))}>{t("lv.exportPack")}</button></div>}
		<div className="lesson-grid">{group.map((r,i) => {
			const l = r.level, stars = scores[i].bestStars;
			const locked = !mine && !levels.isImported(l.id) && !unlocked(group.map(v => v.level.id),i,id => progress(id).solved);
			const menu = "actions-" + l.id;
			return <article key={l.id} className={locked ? "locked" : next === r ? "current" : ""}>
				<button className="lesson-link" disabled={locked} onClick={() => levels.setActive(r)}>
					<span className="lesson-num">{String(i+1).padStart(2,"0")}</span>
					<span className="lesson-info"><small>{t(`lv.${l.kind}`)}</small><strong>{localized(l.title,lang)}</strong></span>
					<span className="lesson-rating">{locked ? <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" aria-hidden="true"><rect x="3.5" y="7" width="9" height="7" rx="2"/><path d="M5.5 7V4a2.5 2.5 0 0 1 5 0v3"/></svg> : "★".repeat(stars)+"☆".repeat(3-stars)}</span>
				</button>
				<button className="lesson-more" popoverTarget={menu} onClick={e => {
					const panel = document.getElementById(menu);
					if (!panel) return;
					const bounds = e.currentTarget.getBoundingClientRect();
					panel.style.right = Math.max(8, window.innerWidth - bounds.right) + "px";
					const above = bounds.bottom + 240 > window.innerHeight;
					panel.style.top = above ? "auto" : bounds.bottom + "px";
					panel.style.bottom = above ? window.innerHeight - bounds.top + "px" : "auto";
				}} aria-label={t("lv.actions")+" · "+localized(l.title,lang)}>⋯</button>
				<div id={menu} popover="auto" className="lesson-menu" onClick={e => e.currentTarget.hidePopover()}>
					<strong>{localized(l.title,lang)}</strong>
					<button onClick={() => run(exportFile(l,l.id))}>{t("lv.file")}</button>
					<button onClick={() => run(copyCode(l).then(() => report(t("lv.copied"))).catch(async () => setManual(await encodeCode(l))))}>{t("lv.copyCode")}</button>
					{mine && <><button onClick={() => levels.edit(l)}>{t("lv.edit")}</button><button onClick={() => levels.duplicate(r)}>{t("lv.duplicate")}</button><button onClick={() => levels.remove(r)}>{t("lv.delete")}</button></>}
				</div>
			</article>;
		})}</div></div>
		{manual && <Modal title={t("lv.copyCode")} close={() => setManual("")} actions={<button className="modal-primary" onClick={() => setManual("")}>{t("shortcuts.close")}</button>}>
			<label>{t("lv.manualCode")}<textarea autoFocus rows={4} readOnly value={manual} onFocus={e => e.target.select()} /></label>
		</Modal>}
		{code !== null && <Modal title={t("lv.pasteCode")} close={() => setCode(null)} actions={<>
			<button onClick={() => setCode(null)}>{t("lv.cancel")}</button>
			<button className="modal-primary" disabled={!code.trim()} onClick={async () => {
				let data: unknown;
				try { data = await decodeCode(code.trim()); }
				catch { setCodeError(t("lv.badCode")); return; }
				try { await levels.receive(data); setCode(null); }
				catch (err) { setCodeError(err instanceof Error ? err.message : t("lv.badCode")); }
			}}>{t("lv.open")}</button>
		</>}>
			<label>{t("lv.codeLabel")}<textarea autoFocus rows={4} spellCheck={false} placeholder="LL1:…" value={code} aria-invalid={!!codeError} aria-describedby={codeError ? "code-error" : undefined} onChange={e => { setCode(e.target.value); setCodeError(""); }} /></label>
			{codeError && <p id="code-error" className="field-error" role="alert">{codeError}</p>}
		</Modal>}
	</section>;
}
