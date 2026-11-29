import type { CameraApi } from "../hooks/useCamera";
import { MAX_ZOOM, MIN_ZOOM } from "../hooks/useCamera";
import { useI18n } from "../i18n";
import { hintFor, useKeymap } from "../keymap";

type Props = { camera: CameraApi; onFit: () => void };

/** Zoom buttons in the corner of the canvas: −, current zoom (click = 100%), +, whole circuit. */
export function ZoomControls({ camera, onFit }: Props) {
	const { t } = useI18n();
	const keymap = useKeymap();
	const { zoom } = camera.camera;
	const withKey = (text: string, id: Parameters<typeof hintFor>[1]) => hintFor(keymap, id) ? `${text} (${hintFor(keymap, id)})` : text;
	return (
		<div className="canvas-overlay zoom-controls">
			<button type="button" className="zoom-button" onClick={camera.zoomOut} disabled={zoom <= MIN_ZOOM + 1e-3}
				title={withKey(t("zoom.out"), "zoom-out")} aria-label={t("zoom.out")}>−</button>
			<button type="button" className="zoom-button zoom-value" onClick={camera.resetZoom}
				title={withKey(t("zoom.reset"), "zoom-reset")}>{Math.round(zoom * 100)}%</button>
			<button type="button" className="zoom-button" onClick={camera.zoomIn} disabled={zoom >= MAX_ZOOM - 1e-3}
				title={withKey(t("zoom.in"), "zoom-in")} aria-label={t("zoom.in")}>+</button>
			<span className="zoom-sep" aria-hidden="true" />
			<button type="button" className="zoom-button" onClick={onFit} title={withKey(t("zoom.fit"), "zoom-fit")} aria-label={t("zoom.fit")}>
				<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
					<path d="M 3 7 V 3 H 7 M 13 3 H 17 V 7 M 17 13 V 17 H 13 M 7 17 H 3 V 13" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
				</svg>
			</button>
		</div>
	);
}
