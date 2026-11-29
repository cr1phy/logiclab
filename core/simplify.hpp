#pragma once

#include "parser.hpp"
#include <string>
#include <vector>

// Simplification of a formula to a minimal conjunctive (КНФ) or disjunctive (ДНФ)
// normal form, with a step-by-step derivation by the laws of Boolean algebra.

enum class NormalForm
{
    Cnf, // КНФ: AND of OR-clauses, e.g. (A | B) & (~A | C)
    Dnf  // ДНФ: OR of AND-terms,   e.g. (A & ~B) | (~A & B)
};

struct SimplifyStep
{
    // Law applied at this step (the front-end names and explains it):
    // impl, eq, xor, nand, nor          — derived operations expressed by ~, &, |
    // de-morgan, double-negation        — negations moved down to the variables
    // constants                         — A & 1 = A, A | 1 = 1, ~0 = 1, …
    // distributive                      — brackets multiplied out into the normal form
    // table                             — perfect form read off the truth table (when multiplying out is too big)
    // idempotence                       — A | A = A, A & A = A
    // excluded-middle / contradiction   — a clause with A | ~A (КНФ) or a term with A & ~A (ДНФ) dropped
    // absorption                        — A & (A | B) = A (КНФ), A | (A & B) = A (ДНФ)
    // gluing                            — (A | B) & (A | ~B) = A (КНФ), (A & B) | (A & ~B) = A (ДНФ)
    // consensus                         — implied clauses added: (A | B) & (~A | C) implies (B | C)
    // redundant                         — clauses that follow from the others removed
    // qm                                — minimised directly (Quine–McCluskey) when the formula is too big for law steps
    std::string law;
    // The whole formula after the step, in core notation.
    std::string formula;
};

struct Simplification
{
    std::string start;   // the input formula, as parsed
    std::vector<SimplifyStep> steps;
    std::string minimal; // minimal normal form
    std::string perfect; // perfect form (СКНФ/СДНФ); empty when it would have more than 256 clauses
    bool exact = true;   // false when the minimal cover search hit its limit (the result is then near-minimal)
};

// `variables` are all variables of the function in truth-table order (the first is the high bit);
// at most 12, unique, and every variable of the expression must be listed. Throws on invalid input.
Simplification simplify(const Expression& expression, const std::vector<std::string>& variables, NormalForm form);

// {"form":"cnf","start":"…","steps":[{"law":"…","formula":"…"}],"minimal":"…","perfect":"…","exact":true}
std::string toJson(const Simplification& simplification, NormalForm form);
