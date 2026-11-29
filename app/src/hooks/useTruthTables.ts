import { useEffect, useMemo, useRef, useState } from "react";
import { MAX_TABLE_VARIABLES } from "../lib/core";
import { formulaTable } from "../lib/levelFormula";
import type { OutputExpression, TableState } from "../types";

const MAX_CACHED_TABLES = 200;

/**
 * Truth table of every output, by gate id. In the desktop app the tables come from the
 * C++ core; a table is requested once per formula and reused while only input values
 * or gate positions change.
 */
export function useTruthTables(outputs: OutputExpression[]) {
	const [cache, setCache] = useState(() => new Map<string, TableState>());
	const inFlight = useRef(new Set<string>());

	const requests = useMemo(() => outputs.map((output) => {
		const names = output.inputs.map((input) => input.variable);
		const source = output.expr.source;
		let problem: TableState | null = null;
		// A complete circuit without a core formula is one whose formula was cut off as too long.
		if (source === null) problem = output.expr.value === null ? { status: "incomplete" } : { status: "error", fromCore: false, code: "too-long", message: "" };
		else if (names.length > MAX_TABLE_VARIABLES) problem = { status: "error", fromCore: false, code: "too-many", count: names.length, message: "" };
		return { output, names, source, problem, key: `${source}\n${names.join(",")}` };
	}), [outputs]);

	useEffect(() => {
		for (const request of requests) {
			const { key, source } = request;
			if (request.problem || source === null || cache.has(key) || inFlight.current.has(key)) continue;
			inFlight.current.add(key);
			const store = (state: TableState) => {
				inFlight.current.delete(key);
				setCache((current) => new Map(current.size >= MAX_CACHED_TABLES ? [] : current).set(key, state));
			};
			const rows = formulaTable(source, request.names);
			rows.then(
				(result) => store({ status: "ready", rows: result }),
				(error: unknown) => store({ status: "error", fromCore: true, message: String(error) }),
			);
		}
	}, [requests, cache]);

	return useMemo(() => new Map<number, TableState>(requests.map((request) =>
		[request.output.gate.id, request.problem ?? cache.get(request.key) ?? { status: "pending" }],
	)), [requests, cache]);
}
