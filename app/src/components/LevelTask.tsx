import { useEffect, useId, useImperativeHandle, useRef, useState } from "react";
import { useI18n } from "../i18n";
import type { ReadyLevel } from "../lib/levels";
import { checkSolution, localized } from "../lib/levels";
import { patchProgress, progress } from "../lib/levelProgress";
import type { Workspace } from "../hooks/useWorkspace";
import type { OutputExpression, TableState } from "../types";
export type TaskActions = { check: () => void; hint: () => void; restart: () => void; list: () => void; };

export function Modal({ title, children, actions, close }: {
	title: string; children: React.ReactNode; actions: React.ReactNode; close: () => void;
}) {
	const ref = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
	return <dialog className="level-modal" aria-labelledby={titleId} ref={ref} onCancel={e => { e.preventDefault(); close(); }}>
		<div className="level-modal-body"><h2 id={titleId}>{title}</h2>{children}</div>
		<footer className="level-modal-actions">{actions}</footer>
	</dialog>;
}

export function LevelTask({ actions, ready, workspace, outputs, tables, testing, next, list, save, reset }: {
	actions: React.Ref<TaskActions>; ready: ReadyLevel; workspace: Workspace; outputs: OutputExpression[]; tables: Map<number, TableState>;
	testing: boolean; next?: () => void; list: () => void; save: () => void; reset: () => void;
}) {
	const { level, rows } = ready;
	const { t, lang } = useI18n();
	const hints = workspace.hints;
	const [actual, setActual] = useState<Record<string, string> | null>(null);
	const [message, setMessage] = useState("");
	const [stars, setStars] = useState(0);
	const used = workspace.placedGates.filter(g => g.kind !== "INPUT" && g.kind !== "OUTPUT").length;
	const max = level.constraints.maxGates;
	function hint() {
		if (hints >= level.hints.length) return;
		workspace.revealHint();
	}
	function check() {
		const result = checkSolution(ready, workspace.doc, outputs, tables);
		setActual(result.status === "mismatch" ? result.actual : null);
		if (result.status !== "solved") return setMessage(t(`lv.${result.status}`));
		const score = result.stars;
		if (!testing) {
			const best = progress(level.id);
			patchProgress(level.id, {
				solved: true, bestStars: Math.max(best.bestStars, score), bestGates: Math.min(best.bestGates ?? used, used),
				hintsUsed: best.solved ? best.hintsUsed && hints > 0 : hints > 0
			});
		}
		setMessage(""); setStars(score);
	}
	function restart() {
		reset(); setMessage(""); setActual(null);
	}
	useImperativeHandle(actions, () => ({ check, hint, restart, list }));
	return <section className="level-task">
		<header className="task-heading">
			<button className="task-back" onClick={list}>← {t(testing ? "lv.editor" : "lv.list")}</button>
			<h2>{localized(level.title, lang)}</h2>
			<p>{localized(level.description, lang)}</p>
		</header>
		{"formula" in level.target && <section className="task-target"><h3>{t("lv.formula")}</h3>
			{Object.entries(level.target.formula).map(([name, source]) => <pre key={name}>{name} = {source}</pre>)}</section>}
		{("table" in level.target || actual) && <section className="task-target">
			<h3>{t("task.truthTable")}</h3>
			<div className="level-table"><table><thead><tr>
				{level.inputs.map(n => <th scope="col" key={n}>{n}</th>)}
				{level.outputs.map(n => <th scope="col" className="task-output" key={n}>{n}</th>)}
			</tr></thead><tbody>
				{Array.from({ length: 2 ** level.inputs.length }, (_, i) => <tr key={i} className={actual && level.outputs.some(n => actual[n][i] !== rows[n][i]) ? "wrong-row" : ""}>
					{level.inputs.map((n, j) => <td key={n}>{i >> (level.inputs.length - j - 1) & 1}</td>)}
					{level.outputs.map(n => <td className="task-output" key={n}>
						<span className={rows[n][i] === "1" ? "bit-one" : "bit-zero"}>{rows[n][i]}</span>{actual && " / " + actual[n][i]}
					</td>)}</tr>)}
			</tbody></table></div>
		</section>}
		<section className="task-rules"><h3>{t("lv.allowed")}</h3>
			{level.constraints.allowedGates.length ? <ul>{level.constraints.allowedGates.map(k => <li key={k}>{k}</li>)}</ul> : <p>{t("task.wiresOnly")}</p>}
			<dl><div><dt>{t("task.gatesUsed")}</dt><dd>{used}{max !== null && " / " + max}</dd></div>
			<div><dt>{t("lv.threshold")}</dt><dd>{level.stars.gates}</dd></div></dl>
		</section>
		<div className="task-controls">
			<button className="task-check" onClick={check}>{t("lv.check")}</button>
			<button onClick={hint} disabled={hints >= level.hints.length}>{t("lv.hint")}</button>
		</div>
		{message && <p className="task-feedback" role="status">{message}</p>}
		{hints > 0 && <ol className="task-hints">{level.hints.slice(0, hints).map((h, i) => <li key={i}>{localized(h, lang)}</li>)}</ol>}
		<button className="task-reset" onClick={restart}>↺ {t("lv.reset")}</button>
		{stars > 0 && <Modal title={t("lv.solved")} close={() => setStars(0)} actions={<>
			<button onClick={list}>{t(testing ? "lv.editor" : "lv.list")}</button>
			<button onClick={() => setStars(0)}>{t("lv.stay")}</button>
			{testing ? <button className="modal-primary" onClick={save}>{t("lv.save")}</button> :
				next && <button className="modal-primary" onClick={next}>{t("lv.next")} →</button>}
		</>}>
			<p>{localized(level.title, lang)}</p>
			<div className="earned-stars" role="img" aria-label={t("lv.score", {stars})}>
				{[1,2,3].map(n => <span key={n} aria-hidden="true" className={n <= stars ? "awarded" : ""}>{n <= stars ? "★" : "☆"}</span>)}
			</div></Modal>}
	</section>;
}
