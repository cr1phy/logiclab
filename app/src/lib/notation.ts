/** Core notation → the notation shown to the user. Two-character operators are replaced first. */
const SYMBOLS: [RegExp, string][] = [
	[/~&/g, "↑"], [/~\|/g, "↓"], [/->/g, "→"], [/==/g, "≡"],
	[/~/g, "¬"], [/&/g, "∧"], [/\|/g, "∨"], [/\^/g, "⊕"],
];

export function prettyFormula(core: string) {
	return SYMBOLS.reduce((text, [pattern, symbol]) => text.replace(pattern, symbol), core);
}
