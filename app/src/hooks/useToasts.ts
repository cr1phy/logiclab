import { useCallback, useEffect, useRef, useState } from "react";

export type Toast = { id: number; text: string; action?: { label: string; hint?: string; run: () => void } };

const TOAST_MS = 5000;

/** Notifications shown in the corner of the canvas; each disappears by itself. */
export function useToasts() {
	const [toasts, setToasts] = useState<Toast[]>([]);
	const nextId = useRef(1);
	const timers = useRef(new Map<number, number>());

	const dismiss = useCallback((id: number) => {
		window.clearTimeout(timers.current.get(id));
		timers.current.delete(id);
		setToasts((current) => current.filter((toast) => toast.id !== id));
	}, []);

	const show = useCallback((toast: Omit<Toast, "id">) => {
		const id = nextId.current++;
		setToasts((current) => [...current.slice(-2), { ...toast, id }]);
		timers.current.set(id, window.setTimeout(() => dismiss(id), TOAST_MS));
	}, [dismiss]);

	useEffect(() => {
		const pending = timers.current;
		return () => pending.forEach((timer) => window.clearTimeout(timer));
	}, []);

	return { toasts, show, dismiss };
}

