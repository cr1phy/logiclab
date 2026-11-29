import type { PointerEvent as ReactPointerEvent } from "react";
import { useI18n } from "../i18n";
import { inputPortOffset } from "../lib/geometry";
import type { PlacedGate } from "../types";
import { GateGlyph } from "./GateGlyph";

type Props = {
	gate: PlacedGate;
	selected: boolean;
	highlighted: boolean;
	formulaRoot: boolean;
	/** Playing the removal animation. */
	removing: boolean;
	/** Whether each input pin already has a wire, by pin index. */
	filledInputs: boolean[];
	wireActive: boolean;
	/** Signal on each input pin (from the wire feeding it), for colouring the pins. */
	pinSignals: (boolean | null)[];
	/** Signal on the gate's output. */
	outputSignal: boolean | null;
	/** Signal on a terminal: the input's own value or the computed value of an output. */
	value: boolean | null;
	onDragStart: (event: ReactPointerEvent<HTMLDivElement>, gate: PlacedGate) => void;
	onDragMove: (event: ReactPointerEvent<HTMLDivElement>) => void;
	onDragEnd: (event: ReactPointerEvent<HTMLDivElement>) => void;
	onToggle: (id: number) => void;
	onRemove?: (id: number) => void;
	onWireStart: (event: ReactPointerEvent<HTMLButtonElement>, gate: PlacedGate) => void;
};

const signalClass = (signal: boolean | null | undefined) => signal === true ? "signal-on" : signal === false ? "signal-off" : "";

// Buttons inside a gate must not start a drag of the gate itself.
const stopPointer = (event: ReactPointerEvent) => event.stopPropagation();

export function GateNode({ gate, selected, highlighted, formulaRoot, removing, filledInputs, pinSignals, outputSignal, wireActive, value, onDragStart, onDragMove, onDragEnd, onToggle, onRemove, onWireStart }: Props) {
	const { t } = useI18n();
	const className = [
		"placed-gate",
		gate.kind === "INPUT" && "placed-input",
		gate.kind === "OUTPUT" && "placed-output",
		selected && "selected",
		highlighted && "formula-highlighted",
		formulaRoot && "formula-root",
		removing && "is-removing",
	].filter(Boolean).join(" ");

	const inputPorts = filledInputs.map((filled, index) => (
		<button key={index} className={`port input-port ${filled ? "port-filled" : ""} ${filled ? signalClass(pinSignals[index]) : ""}`} style={{ top: inputPortOffset(gate.kind, index) }}
			data-gate-id={gate.id} data-input-index={index} type="button"
			aria-label={gate.kind === "OUTPUT" ? t("node.outputPin") : t("node.inputPin", { n: index + 1 })} onPointerDown={stopPointer} />
	));
	const removeButton = onRemove && <button className="remove-gate" type="button" aria-label={t("node.remove")} title={t("node.remove")} onPointerDown={stopPointer} onClick={() => onRemove(gate.id)}>×</button>;

	return (
		<div className={className} style={{ left: gate.x, top: gate.y }}
			onPointerDown={(event) => onDragStart(event, gate)} onPointerMove={onDragMove} onPointerUp={onDragEnd} onPointerCancel={onDragEnd}>
			{gate.kind === "INPUT" ? <>
				<span className="terminal-label">{gate.variable}</span>
				{/* The box toggles the value on a click without movement (handled by the canvas, so the box can also be dragged).
				    A keyboard press arrives as a click with detail 0. */}
				<button className={`terminal-box value-toggle ${gate.value ? "is-on" : "is-off"}`} type="button" aria-label={t("node.value", { name: gate.variable, v: gate.value ? 1 : 0 })}
					title={t("node.toggle")} onClick={(event) => { if (event.detail === 0) onToggle(gate.id); }}>{gate.value ? 1 : 0}</button>
				{removeButton}
			</> : gate.kind === "OUTPUT" ? <>
				<span className={`terminal-box terminal-round ${value === null ? "" : value ? "is-on" : "is-off"}`} aria-label={t("node.outputValue")}>{value === null ? "?" : value ? 1 : 0}</span>
				<span className="terminal-label">{gate.variable || "Y"}</span>
				{removeButton}
				{inputPorts}
			</> : <>
				<GateGlyph kind={gate.kind} pins={filledInputs.map((filled, index) => filled ? pinSignals[index] : null)} output={outputSignal} />
				{removeButton}
				{inputPorts}
			</>}
			{gate.kind !== "OUTPUT" && <button className={`port output-port ${wireActive ? "port-active" : ""} ${signalClass(outputSignal)}`} type="button" aria-label={t("node.output")} onPointerDown={(event) => onWireStart(event, gate)} />}
		</div>
	);
}
