import type { ReactNode } from "react";
import type { GateKind } from "../types";

// Pins sit on grid lines: inputs at y = 20 and 60 (or 40 for NOT), the output at y = 40 of an 80px-high gate.
const STROKE = { fill: "none", stroke: "currentColor", strokeWidth: 2.8, vectorEffect: "non-scaling-stroke" } as const;

function Bubble({ cx }: { cx: number }) {
	return <circle cx={cx} cy="40" r="6.5" fill="var(--surface)" stroke="currentColor" strokeWidth="2.8" vectorEffect="non-scaling-stroke" />;
}

function Svg({ label, children }: { label: string; children: ReactNode }) {
	return <svg className="gate-glyph" viewBox="0 0 120 80" aria-label={label}>{children}</svg>;
}

const signalClass = (signal: boolean | null | undefined) => signal === true ? "signal-on" : signal === false ? "signal-off" : "";

/** A pin's short lead, coloured by the signal on it like the wires. */
function Lead({ d, signal }: { d: string; signal?: boolean | null }) {
	return <path d={d} className={`gate-lead ${signalClass(signal)}`} {...STROKE} />;
}

type Props = {
	kind: GateKind;
	/** Signals on the input pins and on the output, when drawn on the canvas. */
	pins?: (boolean | null)[];
	output?: boolean | null;
};

/** Schematic symbol of a logic gate; renders nothing for input and output terminals. */
export function GateGlyph({ kind, pins = [], output }: Props) {
	const inverted = kind === "NAND" || kind === "NOR" || kind === "XNOR";
	const xor = kind === "XOR" || kind === "XNOR";
	if (kind === "NOT") return (
		<Svg label="NOT">
			<Lead d="M 0 40 H 26" signal={pins[0]} />
			<Lead d="M 92 40 H 120" signal={output} />
			<path d="M 26 12 L 78 40 L 26 68 Z" {...STROKE} strokeLinejoin="round" />
			<Bubble cx={85} />
		</Svg>
	);
	if (kind === "AND" || kind === "NAND") return (
		<Svg label={kind}>
			<Lead d="M 0 20 H 26" signal={pins[0]} />
			<Lead d="M 0 60 H 26" signal={pins[1]} />
			<Lead d={`M ${inverted ? 104 : 92} 40 H 120`} signal={output} />
			<path d="M 26 6 H 58 A 34 34 0 0 1 58 74 H 26 Z" {...STROKE} strokeLinejoin="round" />
			{inverted && <Bubble cx={98} />}
		</Svg>
	);
	if (kind === "OR" || kind === "NOR" || xor) return (
		<Svg label={kind}>
			{xor && <path d="M 18 6 Q 44 40 18 74" {...STROKE} />}
			{/* XOR pins stop at the extra back curve, plain OR pins at the body. */}
			<Lead d={xor ? "M 0 20 H 27" : "M 0 20 H 34"} signal={pins[0]} />
			<Lead d={xor ? "M 0 60 H 27" : "M 0 60 H 34"} signal={pins[1]} />
			<path d="M 26 6 Q 52 40 26 74 Q 74 72 94 40 Q 74 8 26 6 Z" {...STROKE} strokeLinejoin="round" />
			{inverted && <Bubble cx={101} />}
			<Lead d={`M ${inverted ? 108 : 94} 40 H 120`} signal={output} />
		</Svg>
	);
	return null;
}
