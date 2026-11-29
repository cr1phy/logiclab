import { useEffect, useMemo, useRef, useState } from "react";
import { coreAvailable, coreSimplify } from "../lib/core";
import type { NormalForm, Simplification } from "../lib/core";
import type { OutputExpression } from "../types";

export type SimplifyState =
	| { status: "unavailable" } // plain browser tab: the C++ core is not there
	| { status: "incomplete" }
	| { status: "pending" }
	| { status: "ready"; result: Simplification }
	| { status: "error"; message: string };

const MAX_CACHED = 100;

/** Simplification of every output in the chosen normal form, by gate id; requested once per formula. */
export function useSimplifications(outputs: OutputExpression[], form: NormalForm) {
	const [cache, setCache] = useState(() => new Map<string, SimplifyState>());
	const inFlight = useRef(new Set<string>());

	const requests = useMemo(() => outputs.map((output) => {
		const names = output.inputs.map((input) => input.variable);
		return { output, names, key: `${form}\n${output.expr.source}\n${names.join(",")}` };
	}), [outputs, form]);

	useEffect(() => {
		if (!coreAvailable) return;
		for (const { output, names, key } of requests) {
			const source = output.expr.source;
			if (source === null || cache.has(key) || inFlight.current.has(key)) continue;
			inFlight.current.add(key);
			const store = (state: SimplifyState) => {
				inFlight.current.delete(key);
				setCache((current) => new Map(current.size >= MAX_CACHED ? [] : current).set(key, state));
			};
			coreSimplify(source, names, form).then(
				(result) => store({ status: "ready", result }),
				(error: unknown) => store({ status: "error", message: String(error) }),
			);
		}
	}, [requests, cache, form]);

	return useMemo(() => new Map<number, SimplifyState>(requests.map(({ output, key }) => [
		output.gate.id,
		!coreAvailable ? { status: "unavailable" }
			: output.expr.source === null ? { status: "incomplete" }
			: cache.get(key) ?? { status: "pending" },
	])), [requests, cache]);
}
