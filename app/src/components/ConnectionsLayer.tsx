import { useI18n } from "../i18n";
import { cleanPolyline, draftRoute, inputPortPoint, roundedPath, segmentsOf, wireRoute } from "../lib/geometry";
import type { WireSegment } from "../lib/geometry";
import type { Connection, PlacedGate, WireDraft } from "../types";

type Props = {
	placedGates: PlacedGate[];
	connections: Connection[];
	/** Signal on each gate's output; a wire shows the signal of its source. */
	signals: Map<number, boolean | null>;
	highlightedWireIds: Set<number>;
	selectedWireId: number | null;
	/** Wires that were just deleted and are fading out. */
	ghostWires: Connection[];
	wireDraft: WireDraft | null;
	onWireClick: (id: number) => void;
};

const signalClass = (signal: boolean | null | undefined) => signal === true ? "signal-on" : signal === false ? "signal-off" : "signal-unknown";

/** SVG overlay (in world coordinates) with every wire of the circuit and the wire currently being drawn. */
export function ConnectionsLayer({ placedGates, connections, ghostWires, signals, highlightedWireIds, selectedWireId, wireDraft, onWireClick }: Props) {
	const { t } = useI18n();
	const gatesById = new Map(placedGates.map((gate) => [gate.id, gate]));
	// Wires are routed one by one (in creation order); each avoids running along the ones before it.
	const taken: WireSegment[] = [];
	const ghostIds = new Set(ghostWires.map((wire) => wire.id));
	const lines = [...connections, ...ghostWires].flatMap((wire) => {
		const source = gatesById.get(wire.from);
		const target = gatesById.get(wire.to);
		if (!source || !target) return [];
		const ghost = ghostIds.has(wire.id);
		const route = cleanPolyline(wireRoute(source, target, wire.input, placedGates, ghost ? [] : taken));
		if (!ghost) taken.push(...segmentsOf(route, wire.from));
		return [{ wire, ghost, route, end: inputPortPoint(target, wire.input), path: roundedPath(route) }];
	});

	// Branches of one output share its row until each turns off it; a dot marks every such split
	// (all but the branch that runs furthest along the row).
	const junctions: { key: string; x: number; y: number; from: number }[] = [];
	const bySource = new Map<number, typeof lines>();
	lines.filter((line) => !line.ghost).forEach((line) => bySource.set(line.wire.from, [...(bySource.get(line.wire.from) ?? []), line]));
	for (const [from, branches] of bySource) {
		if (branches.length < 2) continue;
		const row = branches[0].route[0].y;
		const turns = branches.map((line) => line.route[1]).filter((point) => point.y === row).map((point) => point.x);
		const furthest = Math.max(...turns);
		new Set(turns.filter((x) => x < furthest)).forEach((x) => junctions.push({ key: `${from}:${x}`, x, y: row, from }));
	}

	const draftSource = wireDraft ? gatesById.get(wireDraft.from) : undefined;

	return (
		<svg className="connections-layer" width="1" height="1" aria-label={t("canvas.wires")}>
			{lines.map(({ wire, ghost, end, path }) => {
				const signal = signals.get(wire.from);
				const className = ["connection-group", signalClass(signal),
					highlightedWireIds.has(wire.id) && "connection-highlighted",
					selectedWireId === wire.id && "connection-selected",
					ghost && "is-removing",
				].filter(Boolean).join(" ");
				return (
					<g key={ghost ? `ghost-${wire.id}` : wire.id} className={className} onClick={(event) => { event.stopPropagation(); onWireClick(wire.id); }}>
						<path className="connection-hit" d={path}><title>{t("wire.title")}</title></path>
						<path className="connection-line" d={path} />
						{signal === true && <path className="connection-flow" d={path} />}
						<circle className="connection-end" r="3.5" cx={end.x} cy={end.y} />
					</g>
				);
			})}
			{junctions.map(({ key, x, y, from }) => <circle key={key} className={`connection-junction ${signalClass(signals.get(from))}`} r="3.4" cx={x} cy={y} />)}
			{wireDraft && draftSource && <path className="connection-preview" d={roundedPath(draftRoute(draftSource, wireDraft))} />}
		</svg>
	);
}
