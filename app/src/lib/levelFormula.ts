import { translate } from "../i18n";
import { coreAvailable, coreTruthTable } from "./core";

const priority = new Map([["==", 1], ["->", 2], ["|", 3], ["~|", 3], ["^", 4], ["&", 5], ["~&", 5]]);
const invalid = (): never => { throw new Error(translate("lv.badFormula")); };

/** Parse once into postfix instructions. Implication associates to the right, as in core/parser.cpp. */
export function browserFormula(source: string, inputs: string[]) {
	const tokens = source.match(/[A-Za-z_]\w*|->|==|~[&|]|[^\s]/g) ?? [];
	const program: (string | number)[] = [];
	let pos = 0;
	function parse(min: number, depth: number) {
		if (depth > 255) invalid();
		const token = tokens[pos++];
		if (token === "(") {
			parse(1, depth + 1);
			if (tokens[pos++] !== ")") invalid();
		} else if (token === "~") {
			parse(6, depth + 1);
			program.push(token);
		} else if (token === "0" || token === "1") program.push(token);
		else {
			const index = inputs.indexOf(token);
			if (index < 0) invalid();
			program.push(inputs.length - 1 - index);
		}
		while ((priority.get(tokens[pos]) ?? 0) >= min) {
			const op = tokens[pos++];
			parse(priority.get(op)! + Number(op !== "->"), depth + 1);
			program.push(op);
		}
	}
	parse(1, 0);
	if (pos !== tokens.length) invalid();
	return Array.from({ length: 2 ** inputs.length }, (_, row) => {
		const stack: boolean[] = [];
		for (const op of program) {
			if (typeof op === "number") stack.push(Boolean(row >> op & 1));
			else if (op === "0" || op === "1") stack.push(op === "1");
			else if (op === "~") stack.push(!stack.pop());
			else {
				const b = stack.pop()!, a = stack.pop()!;
				switch (op) {
					case "&": stack.push(a && b); break;
					case "|": stack.push(a || b); break;
					case "^": stack.push(a !== b); break;
					case "==": stack.push(a === b); break;
					case "->": stack.push(!a || b); break;
					case "~&": stack.push(!(a && b)); break;
					case "~|": stack.push(!(a || b)); break;
				}
			}
		}
		return stack[0];
	});
}

export async function formulaTable(source: string, inputs: string[]) {
	return coreAvailable ? coreTruthTable(source, inputs) : browserFormula(source, inputs);
}
