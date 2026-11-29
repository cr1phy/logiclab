import { useI18n } from "../i18n";
import { MAX_TABLE_VARIABLES } from "../lib/core";
import { currentRow } from "../lib/expression";
import type { OutputExpression, TableState } from "../types";

type Props = { output: OutputExpression | null; table: TableState | undefined };

/** Truth table of one output, with the row matching the current input values marked. */
export function TruthPanel({ output, table }: Props) {
	const { t } = useI18n();
	const names = output?.inputs.map((input) => input.variable) ?? [];
	const active = output ? currentRow(output.inputs) : -1;

	return (
		<section className="truth-panel">
			<div className="panel-heading">
				<h2 className="panel-title">{t("truth.title")}</h2>
			</div>
			{!output || !table ? <p className="panel-empty">{t("truth.noOutput")}</p>
				: table.status === "incomplete" ? <p className="panel-empty">{t("truth.incomplete", { label: output.label })}</p>
				: table.status === "pending" ? <p className="panel-empty">{t("truth.pending")}</p>
				: table.status === "error" ? <p className="panel-empty panel-error">{table.code === "too-long" ? t("truth.tooLong") : table.code === "too-many" ? t("truth.tooMany", { n: table.count ?? 0, max: MAX_TABLE_VARIABLES }) : table.message}</p>
				: <>
					<div className="truth-table-wrap" title={t("truth.core", { formula: `${output.label} = ${output.expr.source}` })}>
						<table className="truth-table">
							<thead><tr>{names.map((name, index) => <th key={index}>{name}</th>)}<th className="truth-result">{output.label}</th></tr></thead>
							<tbody>
								{table.rows.map((value, row) => (
									<tr key={row} className={row === active ? "truth-current" : ""}>
										{names.map((_, index) => <td key={index}>{row >> (names.length - 1 - index) & 1}</td>)}
										<td className={`truth-result ${value ? "truth-one" : "truth-zero"}`}>{value ? 1 : 0}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				</>}
		</section>
	);
}
