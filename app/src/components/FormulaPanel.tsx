import type { SimplifyState } from "../hooks/useSimplifications";
import { useI18n } from "../i18n";
import type { NormalForm } from "../lib/core";
import { lawOf } from "../lib/laws";
import { prettyFormula } from "../lib/notation";
import type { OutputExpression } from "../types";

type Props = {
	outputs: OutputExpression[];
	/** Current value of each output by gate id; null when it cannot be computed yet. */
	values: Map<number, boolean | null>;
	selectedOutputId: number | null;
	onToggleOutput: (id: number) => void;
	simplifications: Map<number, SimplifyState>;
	form: NormalForm;
	onForm: (form: NormalForm) => void;
	/** Output whose derivation is open (the panel widens for it). */
	expandedId: number | null;
	onExpand: (id: number | null) => void;
};

/** Formulas of the outputs, each with its minimal КНФ/ДНФ and an expandable law-by-law derivation. */
export function FormulaPanel({ outputs, values, selectedOutputId, onToggleOutput, simplifications, form, onForm, expandedId, onExpand }: Props) {
	const { t } = useI18n();
	const formName = t(form === "cnf" ? "simplify.cnf" : "simplify.dnf");
	return (
		<section className="formula-panel">
			<div className="panel-heading">
				<h2 className="panel-title">{t("formulas.title")}</h2>
				{outputs.length > 0 && (
					<div className="segmented small form-switch" role="radiogroup" aria-label={t("simplify.form")}>
						{(["cnf", "dnf"] as NormalForm[]).map((option) => (
							<button key={option} type="button" role="radio" aria-checked={form === option} className={form === option ? "is-active" : ""}
								title={t(option === "cnf" ? "simplify.cnfNote" : "simplify.dnfNote")} onClick={() => onForm(option)}>
								{t(option === "cnf" ? "simplify.cnf" : "simplify.dnf")}
							</button>
						))}
					</div>
				)}
			</div>
			{outputs.length === 0 ? <p className="panel-empty">{t("formulas.empty")}</p> : <>
				<p className="form-note">{t(form === "cnf" ? "simplify.cnfNote" : "simplify.dnfNote")}</p>
				<div className="formula-results">
					{outputs.map(({ gate, expr, label }) => {
						const value = values.get(gate.id) ?? null;
						const state = simplifications.get(gate.id);
						const expanded = expandedId === gate.id;
						return (
							<div className={`formula-item ${expanded ? "is-expanded" : ""}`} key={gate.id}>
								<button type="button" className={`formula-result ${selectedOutputId === gate.id ? "formula-result-active" : ""}`}
									title={t("formulas.hint")} onClick={() => onToggleOutput(gate.id)}>
									<span className="output-label">{label} =</span><code>{expr.text}</code>
									<span className={`result-value ${value === null ? "" : value ? "true" : "false"}`} aria-label={t("formulas.value")}>{value === null ? "?" : value ? 1 : 0}</span>
								</button>
								<div className="formula-simplified">
									<span className="form-tag">{formName}</span>
									{state?.status === "ready"
										? <code className="math">{prettyFormula(state.result.minimal)}</code>
										: <span className="simplify-status">{statusText(state, t)}</span>}
									{state?.status === "ready" && (
										<button type="button" className={`expand-button ${expanded ? "is-open" : ""}`} aria-expanded={expanded}
											onClick={() => onExpand(expanded ? null : gate.id)}>
											{t(expanded ? "simplify.hide" : "simplify.show")}
											<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M 2 4 L 6 8 L 10 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
										</button>
									)}
								</div>
								{expanded && state?.status === "ready" && <Derivation state={state} form={form} formName={formName} />}
							</div>
						);
					})}
				</div>
			</>}
		</section>
	);
}

type Translate = ReturnType<typeof useI18n>["t"];

function statusText(state: SimplifyState | undefined, t: Translate) {
	switch (state?.status) {
		case "unavailable": return t("simplify.unavailable");
		case "incomplete": return t("simplify.incomplete");
		case "error": return state.message;
		default: return t("simplify.pending");
	}
}

function Derivation({ state, form, formName }: { state: Extract<SimplifyState, { status: "ready" }>; form: NormalForm; formName: string }) {
	const { t } = useI18n();
	const { start, steps, minimal, perfect, exact } = state.result;
	return (
		<div className="derivation">
			<ol className="steps">
				<li className="step">
					<div className="step-head"><span className="step-number">0</span><span className="step-name">{t("simplify.start")}</span></div>
					<code className="math">{prettyFormula(start)}</code>
				</li>
				{steps.map((step, index) => {
					const law = lawOf(step.law, form);
					return (
						<li className="step" key={index}>
							<div className="step-head">
								<span className="step-number">{index + 1}</span>
								<span className="step-name">{law ? t(law.name) : step.law}</span>
							</div>
							{law && <div className="step-rule">{typeof law.rule === "string" ? law.rule : t(law.rule.text)}</div>}
							<code className="math">{prettyFormula(step.formula)}</code>
						</li>
					);
				})}
			</ol>
			<div className="derivation-result">
				<span>{t("simplify.minimal", { form: formName })}</span>
				<code className="math">{prettyFormula(minimal)}</code>
				{!exact && <p className="derivation-note">{t("simplify.approximate")}</p>}
			</div>
			{steps.length === 0 && <p className="derivation-note">{t("simplify.alreadyMinimal")}</p>}
			{perfect && (
				<details className="perfect-form">
					<summary>{t(form === "cnf" ? "simplify.perfectCnf" : "simplify.perfectDnf")}</summary>
					<code className="math">{prettyFormula(perfect)}</code>
				</details>
			)}
		</div>
	);
}
