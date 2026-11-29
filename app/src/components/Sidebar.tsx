import { gateItems } from "../constants";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n";
import type { GateDefinition } from "../types";
import { GateGlyph } from "./GateGlyph";

type Props = { allowed?: GateDefinition["kind"][]; onAddGate: (definition: GateDefinition) => void };

const isTerminal = (gate: GateDefinition) => gate.kind === "INPUT" || gate.kind === "OUTPUT";
const groups = [
	{ title: "palette.signals" as MessageKey, items: gateItems.filter(isTerminal) },
	{ title: "palette.gates" as MessageKey, items: gateItems.filter((gate) => !isTerminal(gate)) },
];

/** Narrow palette rail: each button shows the gate's schematic symbol and its name. */
export function Sidebar({ allowed, onAddGate }: Props) {
	const { t } = useI18n();
	const nameOf = (gate: GateDefinition) => isTerminal(gate) ? t(`gate.${gate.kind}` as MessageKey) : gate.name;
	return (
		<aside className="sidebar" aria-label={t("palette.label")}>
			{groups.filter(group => group.items.some(g => !allowed || allowed.includes(g.kind))).map((group) => (
				<section className="gate-group" key={group.title}>
					<h2 className="panel-title">{t(group.title)}</h2>
					<div className="gate-list">
						{group.items.filter(g => !allowed || allowed.includes(g.kind)).map((gate) => (
							<button className={`gate-item ${gate.kind === "INPUT" ? "input-item" : ""}`} data-gate-kind={gate.kind} type="button" key={gate.kind}
								title={t("palette.add", { name: nameOf(gate) })} onClick={() => onAddGate(gate)}>
								<span className="gate-symbol">{isTerminal(gate) ? gate.symbol : <GateGlyph kind={gate.kind} />}</span>
								<span className="gate-label">{nameOf(gate)}</span>
							</button>
						))}
					</div>
				</section>
			))}
		</aside>
	);
}
