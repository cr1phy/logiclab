#include "simplify.hpp"

#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <functional>
#include <stdexcept>
#include <unordered_map>
#include <utility>

namespace
{
constexpr std::size_t maxVariables = 12;
constexpr std::size_t maxPerfectClauses = 256;
// Above these sizes law-by-law steps would be unreadable (and slow): the derivation
// switches to the perfect form, or minimises directly.
constexpr std::size_t maxDistributedClauses = 128;
constexpr std::size_t maxNodes = 4000;
constexpr std::size_t maxLawClauses = 512;
constexpr std::size_t maxCoverSearch = 20000;

// ---------------------------------------------------------------- formula trees

enum class Op { Const, Var, Not, And, Or, Xor, Eq, Impl, Nand, Nor };

// And/Or are n-ary (kept flat); Not has one child; the other operations have two.
struct Node
{
    Op op = Op::Const;
    bool value = false;
    std::string name;
    std::vector<Node> kids;
};

Node constant(bool value)
{
    Node node;
    node.value = value;
    return node;
}

Node variable(const std::string& name)
{
    Node node;
    node.op = Op::Var;
    node.name = name;
    return node;
}

Node negate(Node operand)
{
    Node node;
    node.op = Op::Not;
    node.kids.push_back(std::move(operand));
    return node;
}

Node make(Op op, std::vector<Node> kids)
{
    Node node;
    node.op = op;
    node.kids = std::move(kids);
    return node;
}

Op binaryOp(TokenType type)
{
    switch (type)
    {
    case TokenType::AND: return Op::And;
    case TokenType::OR: return Op::Or;
    case TokenType::XOR: return Op::Xor;
    case TokenType::EQ: return Op::Eq;
    case TokenType::IMPL: return Op::Impl;
    case TokenType::NAND: return Op::Nand;
    case TokenType::NOR: return Op::Nor;
    default: throw std::logic_error("Invalid expression node");
    }
}

Node fromExpression(const Expression& expression)
{
    const Token& token = expression.token();
    switch (token.type)
    {
    case TokenType::CONSTANT: return constant(token.text == "1");
    case TokenType::VAR: return variable(token.text);
    case TokenType::NOT: return negate(fromExpression(*expression.right()));
    default:
        return make(binaryOp(token.type), {fromExpression(*expression.left()), fromExpression(*expression.right())});
    }
}

// Merges nested And into And and Or into Or (associativity: not shown as a step).
void flatten(Node& node)
{
    for (Node& kid : node.kids)
        flatten(kid);
    if (node.op != Op::And && node.op != Op::Or)
        return;
    std::vector<Node> kids;
    for (Node& kid : node.kids)
    {
        if (kid.op == node.op)
            for (Node& grandkid : kid.kids)
                kids.push_back(std::move(grandkid));
        else
            kids.push_back(std::move(kid));
    }
    node.kids = std::move(kids);
}

std::size_t size(const Node& node)
{
    std::size_t total = 1;
    for (const Node& kid : node.kids)
        total += size(kid);
    return total;
}

const char* symbol(Op op)
{
    switch (op)
    {
    case Op::And: return " & ";
    case Op::Or: return " | ";
    case Op::Xor: return " ^ ";
    case Op::Eq: return " == ";
    case Op::Impl: return " -> ";
    case Op::Nand: return " ~& ";
    case Op::Nor: return " ~| ";
    default: return "";
    }
}

bool atomic(const Node& node)
{
    return node.op == Op::Const || node.op == Op::Var || node.op == Op::Not;
}

// Core notation; every compound operand is bracketed, so the reader never needs the precedence table.
std::string print(const Node& node)
{
    switch (node.op)
    {
    case Op::Const: return node.value ? "1" : "0";
    case Op::Var: return node.name;
    case Op::Not:
        return atomic(node.kids[0]) ? "~" + print(node.kids[0]) : "~(" + print(node.kids[0]) + ")";
    default:
    {
        std::string text;
        for (std::size_t i = 0; i < node.kids.size(); ++i)
        {
            if (i > 0)
                text += symbol(node.op);
            text += atomic(node.kids[i]) ? print(node.kids[i]) : "(" + print(node.kids[i]) + ")";
        }
        return text;
    }
    }
}

// Applies `rule` to every node, children first. Returns whether anything changed.
bool rewriteUp(Node& node, const std::function<bool(Node&)>& rule)
{
    bool changed = false;
    for (Node& kid : node.kids)
        changed = rewriteUp(kid, rule) || changed;
    return rule(node) || changed;
}

// Applies `rule` to every node, parents first (so negations travel down in one pass).
bool rewriteDown(Node& node, const std::function<bool(Node&)>& rule)
{
    bool changed = rule(node);
    for (Node& kid : node.kids)
        changed = rewriteDown(kid, rule) || changed;
    return changed;
}

// The two operations of a normal form: КНФ is And of Or, ДНФ is Or of And.
Op outerOp(NormalForm form) { return form == NormalForm::Cnf ? Op::And : Op::Or; }
Op innerOp(NormalForm form) { return form == NormalForm::Cnf ? Op::Or : Op::And; }

// Derived operations, written in the shape that suits the target form.
bool eliminate(Node& node, Op op, NormalForm form)
{
    return rewriteUp(node, [op, form](Node& n) {
        if (n.op != op)
            return false;
        Node a = std::move(n.kids[0]);
        Node b = std::move(n.kids[1]);
        const bool cnf = form == NormalForm::Cnf;
        switch (op)
        {
        case Op::Impl: // A -> B = ~A | B
            n = make(Op::Or, {negate(std::move(a)), std::move(b)});
            break;
        case Op::Nand: // A ~& B = ~(A & B)
            n = negate(make(Op::And, {std::move(a), std::move(b)}));
            break;
        case Op::Nor: // A ~| B = ~(A | B)
            n = negate(make(Op::Or, {std::move(a), std::move(b)}));
            break;
        case Op::Eq: // КНФ: (~A | B) & (A | ~B); ДНФ: (A & B) | (~A & ~B)
            n = cnf ? make(Op::And, {make(Op::Or, {negate(a), b}), make(Op::Or, {a, negate(b)})})
                    : make(Op::Or, {make(Op::And, {a, b}), make(Op::And, {negate(a), negate(b)})});
            break;
        case Op::Xor: // КНФ: (A | B) & (~A | ~B); ДНФ: (A & ~B) | (~A & B)
            n = cnf ? make(Op::And, {make(Op::Or, {a, b}), make(Op::Or, {negate(a), negate(b)})})
                    : make(Op::Or, {make(Op::And, {a, negate(b)}), make(Op::And, {negate(a), b})});
            break;
        default: return false;
        }
        return true;
    });
}

bool deMorgan(Node& node)
{
    return rewriteDown(node, [](Node& n) {
        if (n.op != Op::Not || (n.kids[0].op != Op::And && n.kids[0].op != Op::Or))
            return false;
        Node inner = std::move(n.kids[0]);
        std::vector<Node> kids;
        for (Node& kid : inner.kids)
            kids.push_back(negate(std::move(kid)));
        n = make(inner.op == Op::And ? Op::Or : Op::And, std::move(kids));
        return true;
    });
}

bool doubleNegation(Node& node)
{
    return rewriteDown(node, [](Node& n) {
        bool changed = false;
        while (n.op == Op::Not && n.kids[0].op == Op::Not)
        {
            Node inner = std::move(n.kids[0].kids[0]);
            n = std::move(inner);
            changed = true;
        }
        return changed;
    });
}

bool constants(Node& node)
{
    return rewriteUp(node, [](Node& n) {
        if (n.op == Op::Not && n.kids[0].op == Op::Const)
        {
            n = constant(!n.kids[0].value);
            return true;
        }
        if (n.op != Op::And && n.op != Op::Or)
            return false;
        const bool neutral = n.op == Op::And; // A & 1 = A, A | 0 = A
        bool changed = false;
        std::vector<Node> kids;
        for (Node& kid : n.kids)
        {
            if (kid.op == Op::Const && kid.value == neutral)
            {
                changed = true;
                continue;
            }
            if (kid.op == Op::Const) // A & 0 = 0, A | 1 = 1
            {
                n = constant(!neutral);
                return true;
            }
            kids.push_back(std::move(kid));
        }
        n.kids = std::move(kids);
        if (n.kids.empty())
        {
            n = constant(neutral);
            return true;
        }
        if (n.kids.size() == 1)
        {
            Node only = std::move(n.kids[0]);
            n = std::move(only);
            return true;
        }
        return changed;
    });
}

// Multiplies out inner operations over outer ones: A | (B & C) = (A | B) & (A | C) for КНФ.
// Sets `tooBig` (and stops) when the result would have too many clauses.
bool distribute(Node& node, NormalForm form, bool& tooBig)
{
    const Op outer = outerOp(form);
    const Op inner = innerOp(form);
    return rewriteUp(node, [&](Node& n) {
        if (tooBig || n.op != inner)
            return false;
        if (std::none_of(n.kids.begin(), n.kids.end(), [outer](const Node& kid) { return kid.op == outer; }))
            return false;
        std::vector<std::vector<Node>> products{{}};
        for (const Node& kid : n.kids)
        {
            const std::vector<Node> factors = kid.op == outer ? kid.kids : std::vector<Node>{kid};
            std::vector<std::vector<Node>> next;
            for (const auto& product : products)
            {
                for (const Node& factor : factors)
                {
                    next.push_back(product);
                    next.back().push_back(factor);
                }
            }
            products = std::move(next);
            if (products.size() > maxDistributedClauses)
            {
                tooBig = true;
                return false;
            }
        }
        std::vector<Node> clauses;
        for (auto& product : products)
            clauses.push_back(make(inner, std::move(product)));
        n = make(outer, std::move(clauses));
        flatten(n);
        return true;
    });
}

// ---------------------------------------------------------------- clause sets

// A literal is 2 * variable + (1 if negated). A clause (КНФ) or term (ДНФ) is a sorted set of literals.
using Clause = std::vector<int>;
using ClauseSet = std::vector<Clause>;

struct Context
{
    const std::vector<std::string>& names;
    NormalForm form;
};

std::string printLiteral(int literal, const Context& context)
{
    return (literal % 2 ? "~" : "") + context.names[static_cast<std::size_t>(literal / 2)];
}

// КНФ: (A | B) & C, "1" for no clauses, "0" for an empty clause; ДНФ: (A & B) | C, "0" / "1".
std::string print(const ClauseSet& clauses, const Context& context)
{
    const bool cnf = context.form == NormalForm::Cnf;
    if (clauses.empty())
        return cnf ? "1" : "0";
    if (std::any_of(clauses.begin(), clauses.end(), [](const Clause& clause) { return clause.empty(); }))
        return cnf ? "0" : "1";
    const char* inner = cnf ? " | " : " & ";
    const char* outer = cnf ? " & " : " | ";
    std::string text;
    for (std::size_t i = 0; i < clauses.size(); ++i)
    {
        std::string clause;
        for (std::size_t j = 0; j < clauses[i].size(); ++j)
            clause += (j > 0 ? inner : "") + printLiteral(clauses[i][j], context);
        const bool bracket = clauses.size() > 1 && clauses[i].size() > 1;
        text += (i > 0 ? outer : "") + (bracket ? "(" + clause + ")" : clause);
    }
    return text;
}

void normalise(ClauseSet& clauses)
{
    for (Clause& clause : clauses)
    {
        std::sort(clause.begin(), clause.end());
        clause.erase(std::unique(clause.begin(), clause.end()), clause.end());
    }
    std::sort(clauses.begin(), clauses.end(), [](const Clause& a, const Clause& b) {
        return a.size() != b.size() ? a.size() < b.size() : a < b;
    });
    clauses.erase(std::unique(clauses.begin(), clauses.end()), clauses.end());
}

int literalOf(const Node& node, const std::unordered_map<std::string, int>& index)
{
    const bool negated = node.op == Op::Not;
    const Node& atom = negated ? node.kids[0] : node;
    if (atom.op != Op::Var)
        throw std::logic_error("Not a literal");
    const auto found = index.find(atom.name);
    if (found == index.end())
        throw std::invalid_argument("Variable '" + atom.name + "' is not in the variable list");
    return 2 * found->second + (negated ? 1 : 0);
}

// Reads a formula that is already in the normal form. `duplicates` reports A | A or repeated clauses.
ClauseSet toClauses(const Node& node, const Context& context, const std::unordered_map<std::string, int>& index, bool& duplicates)
{
    const Op outer = outerOp(context.form);
    const Op inner = innerOp(context.form);
    ClauseSet clauses;
    if (node.op == Op::Const)
    {
        // КНФ: 1 has no clauses and 0 is the empty clause; ДНФ the other way round.
        if (node.value == (context.form == NormalForm::Dnf))
            clauses.push_back({});
        return clauses;
    }
    const std::vector<Node> parts = node.op == outer ? node.kids : std::vector<Node>{node};
    for (const Node& part : parts)
    {
        Clause clause;
        const std::vector<Node> literals = part.op == inner ? part.kids : std::vector<Node>{part};
        for (const Node& literal : literals)
            clause.push_back(literalOf(literal, index));
        clauses.push_back(std::move(clause));
    }
    std::size_t before = 0;
    for (const Clause& clause : clauses)
        before += clause.size();
    const std::size_t count = clauses.size();
    normalise(clauses);
    std::size_t after = 0;
    for (const Clause& clause : clauses)
        after += clause.size();
    duplicates = after != before || clauses.size() != count;
    return clauses;
}

bool subset(const Clause& small, const Clause& large)
{
    return std::includes(large.begin(), large.end(), small.begin(), small.end());
}

// A clause with both A and ~A: always 1 in КНФ (the clause is dropped), always 0 in ДНФ (the term is dropped).
bool dropComplementary(ClauseSet& clauses)
{
    const auto complementary = [](const Clause& clause) {
        for (std::size_t i = 1; i < clause.size(); ++i)
            if (clause[i] / 2 == clause[i - 1] / 2)
                return true;
        return false;
    };
    const std::size_t before = clauses.size();
    clauses.erase(std::remove_if(clauses.begin(), clauses.end(), complementary), clauses.end());
    return clauses.size() != before;
}

// A & (A | B) = A: a clause containing another clause is dropped.
bool absorb(ClauseSet& clauses)
{
    normalise(clauses); // shortest first
    ClauseSet kept;
    for (const Clause& clause : clauses)
    {
        if (std::none_of(kept.begin(), kept.end(), [&](const Clause& other) { return subset(other, clause); }))
            kept.push_back(clause);
    }
    const bool changed = kept.size() != clauses.size();
    clauses = std::move(kept);
    return changed;
}

// (A | B) & (A | ~B) = A: two clauses that differ only in the sign of one variable are glued.
bool glue(ClauseSet& clauses)
{
    ClauseSet glued;
    for (std::size_t i = 0; i < clauses.size(); ++i)
    {
        for (std::size_t j = i + 1; j < clauses.size(); ++j)
        {
            const Clause& a = clauses[i];
            const Clause& b = clauses[j];
            if (a.size() != b.size())
                continue;
            std::size_t differences = 0;
            std::size_t at = 0;
            for (std::size_t k = 0; k < a.size() && differences < 2; ++k)
            {
                if (a[k] != b[k])
                {
                    ++differences;
                    at = k;
                }
            }
            if (differences != 1 || a[at] / 2 != b[at] / 2)
                continue;
            Clause merged = a;
            merged.erase(merged.begin() + static_cast<std::ptrdiff_t>(at));
            glued.push_back(std::move(merged));
        }
    }
    if (glued.empty())
        return false;
    const ClauseSet before = clauses;
    clauses.insert(clauses.end(), glued.begin(), glued.end());
    absorb(clauses);
    return clauses != before;
}

// ---------------------------------------------------------------- truth table and Quine–McCluskey

struct Cube
{
    std::uint32_t value; // bits of the variables that are fixed
    std::uint32_t mask;  // 1 = the variable does not occur
    bool operator<(const Cube& other) const { return mask != other.mask ? mask < other.mask : value < other.value; }
    bool operator==(const Cube& other) const = default;
};

int popcount(std::uint32_t bits)
{
    int count = 0;
    for (; bits; bits &= bits - 1)
        ++count;
    return count;
}

Clause cubeToClause(const Cube& cube, std::size_t count, NormalForm form)
{
    Clause clause;
    for (std::size_t i = 0; i < count; ++i)
    {
        const std::uint32_t bit = 1u << (count - 1 - i);
        if (cube.mask & bit)
            continue;
        const bool one = (cube.value & bit) != 0;
        // ДНФ term: the variable as it is in the row; КНФ clause: the opposite (the clause is 0 exactly on the row).
        const bool negated = form == NormalForm::Dnf ? !one : one;
        clause.push_back(2 * static_cast<int>(i) + (negated ? 1 : 0));
    }
    return clause;
}

// All prime implicants of the function that is 1 exactly on `rows`.
// Dynamic programming over all 3^count cubes: a cube with a free variable is an implicant when both of
// its halves are; a prime is an implicant that cannot be widened by freeing one more variable.
// Index of a cube: (mask << count) | value — a bit array of 4^count bits (2 MB for 12 variables).
std::vector<Cube> primeImplicants(const std::vector<std::uint32_t>& rows, std::size_t count)
{
    const std::uint32_t full = (1u << count) - 1;
    const auto index = [count](std::uint32_t mask, std::uint32_t value) { return (static_cast<std::size_t>(mask) << count) | value; };
    std::vector<bool> implicant(std::size_t{1} << (2 * count), false);
    for (std::uint32_t row : rows)
        implicant[index(0, row)] = true;
    for (std::uint32_t mask = 1; mask <= full; ++mask)
    {
        const std::uint32_t low = mask & (~mask + 1); // one free variable
        const std::uint32_t rest = mask ^ low;
        const std::uint32_t fixed = full & ~mask;
        std::uint32_t value = 0;
        do
        {
            implicant[index(mask, value)] = implicant[index(rest, value)] && implicant[index(rest, value | low)];
            value = (value - fixed) & fixed; // next subset of the fixed bits
        } while (value != 0);
    }
    std::vector<Cube> primes;
    for (std::uint32_t mask = 0; mask <= full; ++mask)
    {
        const std::uint32_t fixed = full & ~mask;
        std::uint32_t value = 0;
        do
        {
            if (implicant[index(mask, value)])
            {
                bool prime = true;
                for (std::uint32_t bits = fixed; bits && prime; bits &= bits - 1)
                {
                    const std::uint32_t bit = bits & (~bits + 1);
                    if (implicant[index(mask | bit, value & ~bit)])
                        prime = false;
                }
                if (prime)
                    primes.push_back({value, mask});
            }
            value = (value - fixed) & fixed;
        } while (value != 0);
    }
    return primes;
}

// Smallest set of primes covering all rows: fewest clauses, then fewest literals.
// Essential primes are taken first; the rest is a branch-and-bound search from a greedy start.
// `exact` turns false if the search had to stop early (the result is then the best found).
std::vector<Cube> minimalCover(const std::vector<Cube>& primes, const std::vector<std::uint32_t>& rows, std::size_t count, bool& exact)
{
    const auto literals = [count](const Cube& cube) { return static_cast<int>(count) - popcount(cube.mask); };
    std::vector<std::vector<std::size_t>> rowsOf(primes.size());
    std::vector<std::vector<std::size_t>> coveredBy(rows.size());
    {
        std::unordered_map<std::uint32_t, std::size_t> rowIndex;
        for (std::size_t r = 0; r < rows.size(); ++r)
            rowIndex.emplace(rows[r], r);
        for (std::size_t p = 0; p < primes.size(); ++p)
        {
            // Enumerate the rows of the cube (all values of its free bits).
            const std::uint32_t free = primes[p].mask;
            std::uint32_t sub = 0;
            do
            {
                const auto found = rowIndex.find(primes[p].value | sub);
                if (found != rowIndex.end())
                {
                    rowsOf[p].push_back(found->second);
                    coveredBy[found->second].push_back(p);
                }
                sub = (sub - free) & free;
            } while (sub != 0);
        }
    }

    std::vector<int> coverCount(rows.size(), 0);
    std::vector<std::size_t> chosen;
    int chosenLiterals = 0;
    const auto take = [&](std::size_t p) {
        chosen.push_back(p);
        chosenLiterals += literals(primes[p]);
        for (std::size_t r : rowsOf[p])
            ++coverCount[r];
    };
    const auto untake = [&]() {
        const std::size_t p = chosen.back();
        chosen.pop_back();
        chosenLiterals -= literals(primes[p]);
        for (std::size_t r : rowsOf[p])
            --coverCount[r];
    };

    // Essential primes: the only cover of some row.
    for (std::size_t r = 0; r < rows.size(); ++r)
        if (coverCount[r] == 0 && coveredBy[r].size() == 1)
            take(coveredBy[r][0]);
    std::vector<std::size_t> open;
    for (std::size_t r = 0; r < rows.size(); ++r)
        if (coverCount[r] == 0)
            open.push_back(r);

    // Greedy start: repeatedly the prime covering the most open rows (fewer literals on ties).
    std::vector<std::size_t> best;
    int bestLiterals = 0;
    {
        const std::size_t fixed = chosen.size();
        std::size_t left = open.size();
        while (left > 0)
        {
            std::size_t pick = primes.size();
            std::size_t pickGain = 0;
            for (std::size_t r : open)
            {
                if (coverCount[r] != 0)
                    continue;
                for (std::size_t p : coveredBy[r])
                {
                    std::size_t gain = 0;
                    for (std::size_t q : rowsOf[p])
                        gain += coverCount[q] == 0 ? 1 : 0;
                    if (gain > pickGain || (gain == pickGain && literals(primes[p]) < literals(primes[pick])))
                    {
                        pick = p;
                        pickGain = gain;
                    }
                }
                break; // only primes covering the first open row: cheap, and every step still makes progress
            }
            take(pick);
            left = 0;
            for (std::size_t r : open)
                left += coverCount[r] == 0 ? 1 : 0;
        }
        best = chosen;
        bestLiterals = chosenLiterals;
        while (chosen.size() > fixed)
            untake();
    }

    std::size_t visited = 0;
    std::function<void()> search = [&]() {
        if (++visited > maxCoverSearch)
        {
            exact = false;
            return;
        }
        // The open row with the fewest covering primes decides the branching.
        std::size_t row = rows.size();
        for (std::size_t r : open)
            if (coverCount[r] == 0 && (row == rows.size() || coveredBy[r].size() < coveredBy[row].size()))
                row = r;
        if (row == rows.size())
        {
            if (chosen.size() < best.size() || (chosen.size() == best.size() && chosenLiterals < bestLiterals))
            {
                best = chosen;
                bestLiterals = chosenLiterals;
            }
            return;
        }
        if (chosen.size() + 1 > best.size())
            return; // one more clause is needed and it could not beat the best
        std::vector<std::size_t> options = coveredBy[row];
        std::sort(options.begin(), options.end(), [&](std::size_t a, std::size_t b) { return literals(primes[a]) < literals(primes[b]); });
        for (std::size_t p : options)
        {
            take(p);
            search();
            untake();
            if (!exact)
                return;
        }
    };
    if (!open.empty())
        search();

    std::vector<Cube> result;
    for (std::size_t p : best)
        result.push_back(primes[p]);
    return result;
}

// ---------------------------------------------------------------- JSON

std::string quote(const std::string& text)
{
    std::string out = "\"";
    for (const char c : text)
    {
        switch (c)
        {
        case '"': out += "\\\""; break;
        case '\\': out += "\\\\"; break;
        case '\n': out += "\\n"; break;
        default:
            if (static_cast<unsigned char>(c) < 0x20)
            {
                static const char hex[] = "0123456789abcdef";
                out += "\\u00";
                out += hex[(c >> 4) & 0xf];
                out += hex[c & 0xf];
            }
            else
                out += c;
        }
    }
    return out + "\"";
}
}

Simplification simplify(const Expression& expression, const std::vector<std::string>& variables, NormalForm form)
{
    if (variables.size() > maxVariables)
        throw std::invalid_argument("Too many variables: at most " + std::to_string(maxVariables));
    std::unordered_map<std::string, int> index;
    for (std::size_t i = 0; i < variables.size(); ++i)
    {
        if (variables[i].empty() || !index.emplace(variables[i], static_cast<int>(i)).second)
            throw std::invalid_argument("Variable names must be nonempty and unique");
    }
    const Context context{variables, form};
    const std::size_t count = variables.size();

    // Truth table: rows where the function is 0 (КНФ) or 1 (ДНФ) define the normal form.
    std::vector<std::uint32_t> rows;
    const std::uint32_t total = 1u << count;
    for (std::uint32_t row = 0; row < total; ++row)
    {
        Expression::Variables values;
        for (std::size_t i = 0; i < count; ++i)
            values.emplace(variables[i], ((row >> (count - 1 - i)) & 1u) != 0);
        if (expression.evaluate(values) == (form == NormalForm::Dnf))
            rows.push_back(row);
    }
    ClauseSet perfect;
    for (std::uint32_t row : rows)
        perfect.push_back(cubeToClause({row, 0}, count, form));

    // Minimal form (Quine–McCluskey with an exact cover).
    Simplification result;
    ClauseSet minimal;
    if (rows.size() == total)
        minimal.push_back({}); // КНФ of 0 / ДНФ of 1
    else if (!rows.empty())
    {
        const std::vector<Cube> primes = primeImplicants(rows, count);
        for (const Cube& cube : minimalCover(primes, rows, count, result.exact))
            minimal.push_back(cubeToClause(cube, count, form));
        normalise(minimal);
    }
    result.minimal = print(minimal, context);
    result.perfect = perfect.size() <= maxPerfectClauses ? print(perfect, context) : "";

    // Law-by-law derivation from the input to the minimal form.
    Node node = fromExpression(expression);
    flatten(node);
    result.start = print(node);
    const auto record = [&result](const char* law, const std::string& formula) {
        const std::string& last = result.steps.empty() ? result.start : result.steps.back().formula;
        if (formula != last)
            result.steps.push_back({law, formula});
    };
    const auto recordNode = [&](const char* law) {
        flatten(node);
        record(law, print(node));
    };

    bool fallback = false;
    const std::pair<Op, const char*> derived[] = {
        {Op::Impl, "impl"}, {Op::Eq, "eq"}, {Op::Xor, "xor"}, {Op::Nand, "nand"}, {Op::Nor, "nor"}};
    for (const auto& [op, law] : derived)
    {
        if (eliminate(node, op, form))
            recordNode(law);
        if (size(node) > maxNodes)
            fallback = true;
    }
    for (int pass = 0; pass < 64 && !fallback; ++pass)
    {
        const bool moved = deMorgan(node);
        if (moved)
            recordNode("de-morgan");
        const bool doubled = doubleNegation(node);
        if (doubled)
            recordNode("double-negation");
        if (!moved && !doubled)
            break;
    }
    if (!fallback && constants(node))
        recordNode("constants");
    while (!fallback)
    {
        bool tooBig = false;
        const bool changed = distribute(node, form, tooBig);
        if (tooBig || size(node) > maxNodes)
        {
            fallback = true;
            break;
        }
        if (!changed)
            break;
        recordNode("distributive");
        if (constants(node))
            recordNode("constants");
    }

    ClauseSet clauses;
    if (fallback)
    {
        if (result.perfect.empty())
        {
            record("qm", result.minimal); // too big to show the perfect form: minimise directly
            return result;
        }
        clauses = perfect;
        normalise(clauses);
        record("table", print(clauses, context));
    }
    else
    {
        bool duplicates = false;
        clauses = toClauses(node, context, index, duplicates);
        if (duplicates)
            record("idempotence", print(clauses, context));
    }

    if (clauses.size() > maxLawClauses)
    {
        record("qm", result.minimal);
        return result;
    }
    if (dropComplementary(clauses))
        record(form == NormalForm::Cnf ? "excluded-middle" : "contradiction", print(clauses, context));
    if (absorb(clauses))
        record("absorption", print(clauses, context));
    for (int pass = 0; pass < 64 && glue(clauses); ++pass)
        record("gluing", print(clauses, context));

    // What gluing alone cannot reach: add the implied clauses of the minimal form, then drop the redundant ones.
    normalise(clauses);
    if (clauses != minimal)
    {
        ClauseSet added = clauses;
        for (const Clause& clause : minimal)
            if (std::find(clauses.begin(), clauses.end(), clause) == clauses.end())
                added.push_back(clause);
        normalise(added);
        if (added != clauses)
        {
            clauses = added;
            record("consensus", print(clauses, context));
            if (absorb(clauses))
                record("absorption", print(clauses, context));
        }
        if (clauses != minimal)
            record("redundant", result.minimal);
    }
    else
    {
        // Already minimal: keep the order in which the derivation (or the user) wrote it.
        result.minimal = result.steps.empty() ? result.start : result.steps.back().formula;
    }
    return result;
}

std::string toJson(const Simplification& simplification, NormalForm form)
{
    std::string json = "{\"form\":";
    json += form == NormalForm::Cnf ? "\"cnf\"" : "\"dnf\"";
    json += ",\"start\":" + quote(simplification.start) + ",\"steps\":[";
    for (std::size_t i = 0; i < simplification.steps.size(); ++i)
    {
        json += i > 0 ? "," : "";
        json += "{\"law\":" + quote(simplification.steps[i].law) + ",\"formula\":" + quote(simplification.steps[i].formula) + "}";
    }
    json += "],\"minimal\":" + quote(simplification.minimal);
    json += ",\"perfect\":" + quote(simplification.perfect);
    json += std::string(",\"exact\":") + (simplification.exact ? "true" : "false") + "}";
    return json;
}
