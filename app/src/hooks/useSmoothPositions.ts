import { useEffect, useMemo, useRef, useState } from "react";
import type { PlacedGate, Point } from "../types";
import { reducedMotion } from "./useCamera";

/** Time constant of the easing, ms: a gate covers ~95% of a 20px grid jump in ~3τ. */
const TAU = 40;

/**
 * Positions to draw gates at: they glide towards their (grid-snapped) positions instead of jumping,
 * and wires are drawn from the same positions so they stay attached while a gate moves.
 */
export function useSmoothPositions(gates: PlacedGate[]): PlacedGate[] {
	const [shown, setShown] = useState(() => new Map<number, Point>(gates.map((gate) => [gate.id, { x: gate.x, y: gate.y }])));
	const shownRef = useRef(shown);

	useEffect(() => {
		const settled = gates.every((gate) => {
			const point = shownRef.current.get(gate.id);
			return !point || (point.x === gate.x && point.y === gate.y);
		});
		const sameGates = shownRef.current.size === gates.length && gates.every((gate) => shownRef.current.has(gate.id));
		if (settled && sameGates) return;
		if (settled || reducedMotion()) {
			const exact = new Map(gates.map((gate) => [gate.id, { x: gate.x, y: gate.y }]));
			shownRef.current = exact;
			setShown(exact);
			return;
		}
		let frame = 0;
		let last = performance.now();
		const step = (now: number) => {
			const k = 1 - Math.exp(-Math.min(64, now - last) / TAU);
			last = now;
			let moving = false;
			const next = new Map<number, Point>();
			for (const gate of gates) {
				const from = shownRef.current.get(gate.id) ?? { x: gate.x, y: gate.y };
				const ease = (current: number, target: number) => {
					const value = current + (target - current) * k;
					if (Math.abs(target - value) < 0.25) return target;
					moving = true;
					return value;
				};
				next.set(gate.id, { x: ease(from.x, gate.x), y: ease(from.y, gate.y) });
			}
			shownRef.current = next;
			setShown(next);
			if (moving) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [gates]);

	return useMemo(() => gates.map((gate) => {
		const point = shown.get(gate.id);
		return point ? { ...gate, x: point.x, y: point.y } : gate;
	}), [gates, shown]);
}
