import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Point } from "../types";

/** Screen position of a world point: `world * zoom + (x, y)`. */
export type Camera = { x: number; y: number; zoom: number };
export type Rect = { x: number; y: number; width: number; height: number };
type Size = { width: number; height: number };

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 3;
const STEP = 1.25;
const FIT_PADDING = 48;
const FLY_MS = 280;

const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Pan and zoom of the canvas, with animated moves for buttons, menu commands and "show whole circuit". */
export function useCamera() {
	const [camera, setCameraState] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
	const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
	const cameraRef = useRef(camera);
	const viewportRef = useRef(viewport);
	const frame = useRef<number | null>(null);

	useEffect(() => { viewportRef.current = viewport; }, [viewport]);

	const stop = useCallback(() => {
		if (frame.current !== null) cancelAnimationFrame(frame.current);
		frame.current = null;
	}, []);

	const apply = useCallback((next: Camera) => {
		cameraRef.current = next;
		setCameraState(next);
	}, []);

	/** Jumps immediately (pointer and wheel input). */
	const set = useCallback((next: Camera | ((current: Camera) => Camera)) => {
		stop();
		apply(typeof next === "function" ? next(cameraRef.current) : next);
	}, [apply, stop]);

	/** Flies to `target`. */
	const animateTo = useCallback((target: Camera) => {
		stop();
		const from = cameraRef.current;
		if (reducedMotion()) return apply(target);
		const startTime = performance.now();
		const step = (now: number) => {
			const t = Math.min(1, (now - startTime) / FLY_MS);
			const k = easeOutCubic(t);
			apply({ x: from.x + (target.x - from.x) * k, y: from.y + (target.y - from.y) * k, zoom: from.zoom + (target.zoom - from.zoom) * k });
			frame.current = t < 1 ? requestAnimationFrame(step) : null;
		};
		frame.current = requestAnimationFrame(step);
	}, [apply, stop]);

	useEffect(() => stop, [stop]);

	/** Camera that zooms to `zoom` while keeping screen point `anchor` over the same world point. */
	const zoomedAt = (base: Camera, anchor: Point, zoom: number): Camera => {
		const next = clampZoom(zoom);
		return { zoom: next, x: anchor.x - (anchor.x - base.x) * next / base.zoom, y: anchor.y - (anchor.y - base.y) * next / base.zoom };
	};
	const center = () => ({ x: viewportRef.current.width / 2, y: viewportRef.current.height / 2 });

	/** Camera that shows `rect` in the middle of the viewport, never zooming in past `maxZoom`. */
	const framing = (rect: Rect, maxZoom: number): Camera => {
		const { width, height } = viewportRef.current;
		const zoom = clampZoom(Math.min(maxZoom, (width - 2 * FIT_PADDING) / Math.max(rect.width, 1), (height - 2 * FIT_PADDING) / Math.max(rect.height, 1)));
		return { zoom, x: width / 2 - (rect.x + rect.width / 2) * zoom, y: height / 2 - (rect.y + rect.height / 2) * zoom };
	};

	return useMemo(() => ({
		camera,
		viewport,
		setViewport,
		set,
		/** Wheel / pinch zoom around the pointer (no animation: input is already continuous). */
		zoomAt: (anchor: Point, factor: number) => set((current) => zoomedAt(current, anchor, current.zoom * factor)),
		zoomIn: () => animateTo(zoomedAt(cameraRef.current, center(), cameraRef.current.zoom * STEP)),
		zoomOut: () => animateTo(zoomedAt(cameraRef.current, center(), cameraRef.current.zoom / STEP)),
		resetZoom: () => animateTo(zoomedAt(cameraRef.current, center(), 1)),
		/** Shows the whole circuit (or the origin when it is empty). */
		fit: (bounds: Rect | null) => animateTo(bounds ? framing(bounds, 1.5) : { x: 0, y: 0, zoom: 1 }),
		/** Brings `bounds` into view, zooming out only if they would not fit at the current zoom. */
		reveal: (bounds: Rect) => animateTo(framing(bounds, cameraRef.current.zoom)),
		/** World coordinates of a point given relative to the viewport's top-left corner. */
		toWorld: (point: Point): Point => ({ x: (point.x - cameraRef.current.x) / cameraRef.current.zoom, y: (point.y - cameraRef.current.y) / cameraRef.current.zoom }),
	// zoomedAt / center / framing only read refs, so the API changes only with camera and viewport.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}), [camera, viewport, set, animateTo]);
}

export type CameraApi = ReturnType<typeof useCamera>;
