import type { CameraApi } from "../hooks/useCamera";
import { useI18n } from "../i18n";
import { gateHeight, gateWidth, gatesBounds } from "../lib/geometry";
import type { PlacedGate } from "../types";

type Props = { gates: PlacedGate[]; camera: CameraApi };

/** Distance of the markers from the viewport edge, px. */
const INSET = 26;
/** Markers closer than this are merged into one with a counter, px. */
const MERGE = 64;

type Marker = { x: number; y: number; angle: number; gates: PlacedGate[] };

/**
 * Arrows at the edges of the canvas pointing at elements that are out of view.
 * Clicking an arrow flies the camera to those elements.
 */
export function OffscreenMarkers({ gates, camera }: Props) {
	const { t } = useI18n();
	const { width, height } = camera.viewport;
	const { x: cx, y: cy, zoom } = camera.camera;
	if (width === 0 || height === 0) return null;

	const middle = { x: width / 2, y: height / 2 };
	const markers: Marker[] = [];
	for (const gate of gates) {
		const left = gate.x * zoom + cx;
		const top = gate.y * zoom + cy;
		const right = left + gateWidth(gate.kind) * zoom;
		const bottom = top + gateHeight(gate.kind) * zoom;
		if (right > 0 && left < width && bottom > 0 && top < height) continue;
		// Where the ray from the viewport's centre to the element crosses the inset border.
		const dx = (left + right) / 2 - middle.x;
		const dy = (top + bottom) / 2 - middle.y;
		const tx = dx === 0 ? Infinity : ((dx > 0 ? width - INSET : INSET) - middle.x) / dx;
		const ty = dy === 0 ? Infinity : ((dy > 0 ? height - INSET : INSET) - middle.y) / dy;
		const k = Math.min(tx, ty);
		const point = { x: middle.x + dx * k, y: middle.y + dy * k };
		const near = markers.find((marker) => Math.hypot(marker.x - point.x, marker.y - point.y) < MERGE);
		if (near) near.gates.push(gate);
		else markers.push({ ...point, angle: Math.atan2(dy, dx), gates: [gate] });
	}

	return (
		<div className="canvas-overlay offscreen-layer">
			{markers.map((marker) => {
				const bounds = gatesBounds(marker.gates);
				return (
					<button key={marker.gates[0].id} type="button" className="offscreen-marker" style={{ left: marker.x, top: marker.y }}
						title={t("offscreen", { n: marker.gates.length })} aria-label={t("offscreen", { n: marker.gates.length })}
						onClick={() => bounds && camera.reveal(bounds)}>
						<svg viewBox="0 0 20 20" width="18" height="18" style={{ transform: `rotate(${marker.angle}rad)` }} aria-hidden="true">
							<path d="M 6 4 L 13 10 L 6 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
						</svg>
						{marker.gates.length > 1 && <span className="offscreen-count">{marker.gates.length}</span>}
					</button>
				);
			})}
		</div>
	);
}
