import type { Toast } from "../hooks/useToasts";

/** Notifications in the top-right corner of the canvas. */
export function Toasts({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
	return (
		<div className="toasts" role="status" aria-live="polite">
			{toasts.map((toast) => (
				<div className="toast" key={toast.id}>
					<span className="toast-text">{toast.text}</span>
					{toast.action && (
						<button type="button" className="toast-action" onClick={() => { toast.action!.run(); onDismiss(toast.id); }}>
							{toast.action.label}{toast.action.hint && <kbd>{toast.action.hint}</kbd>}
						</button>
					)}
					<button type="button" className="toast-close" aria-label="×" onClick={() => onDismiss(toast.id)}>×</button>
				</div>
			))}
		</div>
	);
}
