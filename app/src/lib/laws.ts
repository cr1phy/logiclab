import type { MessageKey } from "../i18n";
import type { NormalForm } from "./core";

/**
 * Laws the core reports in a derivation (see `core/simplify.hpp`): a translated name and the law itself.
 * Rules are formulas (the same in every language), except for the two "method" steps, which are explained in words.
 */
type Law = { name: MessageKey; rule: string | { text: MessageKey } };

const BOTH: Record<string, Law> = {
	"impl": { name: "law.impl", rule: "A → B = ¬A ∨ B" },
	"nand": { name: "law.nand", rule: "A ↑ B = ¬(A ∧ B)" },
	"nor": { name: "law.nor", rule: "A ↓ B = ¬(A ∨ B)" },
	"de-morgan": { name: "law.deMorgan", rule: "¬(A ∧ B) = ¬A ∨ ¬B,   ¬(A ∨ B) = ¬A ∧ ¬B" },
	"double-negation": { name: "law.doubleNegation", rule: "¬¬A = A" },
	"constants": { name: "law.constants", rule: "A ∧ 1 = A,   A ∧ 0 = 0,   A ∨ 0 = A,   A ∨ 1 = 1,   ¬0 = 1" },
	"idempotence": { name: "law.idempotence", rule: "A ∨ A = A,   A ∧ A = A" },
	"excluded-middle": { name: "law.excludedMiddle", rule: "A ∨ ¬A ∨ B = 1,   X ∧ 1 = X" },
	"contradiction": { name: "law.contradiction", rule: "A ∧ ¬A ∧ B = 0,   X ∨ 0 = X" },
	"qm": { name: "law.qm", rule: { text: "law.qmRule" } },
};

const BY_FORM: Record<NormalForm, Record<string, Law>> = {
	cnf: {
		"eq": { name: "law.eq", rule: "A ≡ B = (¬A ∨ B) ∧ (A ∨ ¬B)" },
		"xor": { name: "law.xor", rule: "A ⊕ B = (A ∨ B) ∧ (¬A ∨ ¬B)" },
		"distributive": { name: "law.distributive", rule: "A ∨ (B ∧ C) = (A ∨ B) ∧ (A ∨ C)" },
		"table": { name: "law.table", rule: { text: "law.tableCnf" } },
		"absorption": { name: "law.absorption", rule: "A ∧ (A ∨ B) = A" },
		"gluing": { name: "law.gluing", rule: "(A ∨ B) ∧ (A ∨ ¬B) = A" },
		"consensus": { name: "law.consensus", rule: "(A ∨ B) ∧ (¬A ∨ C) = (A ∨ B) ∧ (¬A ∨ C) ∧ (B ∨ C)" },
		"redundant": { name: "law.redundant", rule: "(A ∨ B) ∧ (¬A ∨ C) ∧ (B ∨ C) = (A ∨ B) ∧ (¬A ∨ C)" },
	},
	dnf: {
		"eq": { name: "law.eq", rule: "A ≡ B = (A ∧ B) ∨ (¬A ∧ ¬B)" },
		"xor": { name: "law.xor", rule: "A ⊕ B = (A ∧ ¬B) ∨ (¬A ∧ B)" },
		"distributive": { name: "law.distributive", rule: "A ∧ (B ∨ C) = (A ∧ B) ∨ (A ∧ C)" },
		"table": { name: "law.table", rule: { text: "law.tableDnf" } },
		"absorption": { name: "law.absorption", rule: "A ∨ (A ∧ B) = A" },
		"gluing": { name: "law.gluing", rule: "(A ∧ B) ∨ (A ∧ ¬B) = A" },
		"consensus": { name: "law.consensus", rule: "(A ∧ B) ∨ (¬A ∧ C) = (A ∧ B) ∨ (¬A ∧ C) ∨ (B ∧ C)" },
		"redundant": { name: "law.redundant", rule: "(A ∧ B) ∨ (¬A ∧ C) ∨ (B ∧ C) = (A ∧ B) ∨ (¬A ∧ C)" },
	},
};

export function lawOf(law: string, form: NormalForm): Law | null {
	return BY_FORM[form][law] ?? BOTH[law] ?? null;
}
