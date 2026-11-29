#include "lexer.hpp"
#include "parser.hpp"
#include "simplify.hpp"
#include <cctype>
#include <cstdint>
#include <functional>
#include <iostream>
#include <random>
#include <string>
#include <vector>

namespace
{
std::size_t checks = 0;

void check(bool condition, const std::string& message)
{
    if (!condition)
        throw std::runtime_error(message);
    ++checks;
}

// Step formulas can be long flat chains (hundreds of & / |) that exceed the parser's tree-depth
// limit, so the test evaluates them directly: same precedence as the parser, chains evaluated in a loop.
class Evaluator
{
public:
    Evaluator(const std::string& formula, const Expression::Variables& values)
        : tokens_(Lexer(formula).tokenize()), values_(values) {}

    bool run()
    {
        const bool result = binary(1);
        if (tokens_[pos_].type != TokenType::END)
            throw std::runtime_error("Trailing input");
        return result;
    }

private:
    static int precedence(TokenType type)
    {
        switch (type)
        {
        case TokenType::EQ: return 1;
        case TokenType::IMPL: return 2;
        case TokenType::OR: case TokenType::NOR: return 3;
        case TokenType::XOR: return 4;
        case TokenType::AND: case TokenType::NAND: return 5;
        default: return 0;
        }
    }

    bool binary(int minimum)
    {
        bool left = primary();
        while (precedence(tokens_[pos_].type) >= minimum)
        {
            const TokenType type = tokens_[pos_++].type;
            const int next = precedence(type) + (type == TokenType::IMPL ? 0 : 1);
            const bool right = binary(next);
            switch (type)
            {
            case TokenType::AND: left = left && right; break;
            case TokenType::OR: left = left || right; break;
            case TokenType::XOR: left = left != right; break;
            case TokenType::EQ: left = left == right; break;
            case TokenType::IMPL: left = !left || right; break;
            case TokenType::NAND: left = !(left && right); break;
            case TokenType::NOR: left = !(left || right); break;
            default: throw std::logic_error("operator");
            }
        }
        return left;
    }

    bool primary()
    {
        const Token token = tokens_[pos_++];
        switch (token.type)
        {
        case TokenType::CONSTANT: return token.text == "1";
        case TokenType::VAR: return values_.at(token.text);
        case TokenType::NOT: return !primary();
        case TokenType::L_PAREN:
        {
            const bool value = binary(1);
            if (tokens_[pos_++].type != TokenType::R_PAREN)
                throw std::runtime_error("Expected )");
            return value;
        }
        default: throw std::runtime_error("Unexpected token " + token.text);
        }
    }

    std::vector<Token> tokens_;
    const Expression::Variables& values_;
    std::size_t pos_ = 0;
};

std::vector<bool> table(const std::string& formula, const std::vector<std::string>& variables)
{
    std::vector<bool> rows;
    for (std::uint32_t row = 0; row < (1u << variables.size()); ++row)
    {
        Expression::Variables values;
        for (std::size_t i = 0; i < variables.size(); ++i)
            values.emplace(variables[i], ((row >> (variables.size() - 1 - i)) & 1u) != 0);
        rows.push_back(Evaluator(formula, values).run());
    }
    return rows;
}

Simplification run(const std::string& formula, const std::vector<std::string>& variables, NormalForm form)
{
    const Simplification result = simplify(*Parser(formula).parse(), variables, form);
    // Every step, the perfect and the minimal form compute the same function as the input.
    const auto expected = table(formula, variables);
    for (const SimplifyStep& step : result.steps)
        check(table(step.formula, variables) == expected, formula + ": step '" + step.law + "' gives " + step.formula);
    check(table(result.minimal, variables) == expected, formula + ": minimal form " + result.minimal);
    if (!result.perfect.empty())
        check(table(result.perfect, variables) == expected, formula + ": perfect form " + result.perfect);
    // The derivation ends at the minimal form.
    const std::string& last = result.steps.empty() ? result.start : result.steps.back().formula;
    check(last == result.minimal, formula + ": derivation ends at " + last + ", not " + result.minimal);
    return result;
}

void expect(const std::string& formula, const std::vector<std::string>& variables, NormalForm form, const std::string& minimal)
{
    const Simplification result = run(formula, variables, form);
    check(result.minimal == minimal, formula + ": expected " + minimal + ", got " + result.minimal);
}

bool usesLaw(const Simplification& result, const std::string& law)
{
    for (const SimplifyStep& step : result.steps)
        if (step.law == law)
            return true;
    return false;
}

/** Brute-force minimal cost over all sets of cubes (≤ 3 variables), for the given form. */
std::pair<int, int> bruteForceMinimum(const std::vector<bool>& rows, std::size_t count, NormalForm form)
{
    const bool dnf = form == NormalForm::Dnf;
    // A cube assigns each variable 0, 1 or "absent"; as a ДНФ term it is 1 exactly on its rows,
    // as a КНФ clause it is 0 exactly on its rows.
    std::vector<std::vector<int>> cubes;
    std::size_t total = 1;
    for (std::size_t i = 0; i < count; ++i)
        total *= 3;
    for (std::size_t code = 0; code < total; ++code)
    {
        std::vector<int> cube;
        std::size_t rest = code;
        for (std::size_t i = 0; i < count; ++i, rest /= 3)
            cube.push_back(static_cast<int>(rest % 3)); // 0, 1, 2 = absent
        cubes.push_back(cube);
    }
    const auto inCube = [count](const std::vector<int>& cube, std::uint32_t row) {
        for (std::size_t i = 0; i < count; ++i)
        {
            const int bit = static_cast<int>((row >> (count - 1 - i)) & 1u);
            if (cube[i] != 2 && cube[i] != bit)
                return false;
        }
        return true;
    };
    // Usable cubes lie entirely inside the target rows (1-rows for ДНФ, 0-rows for КНФ).
    std::vector<std::vector<int>> usable;
    for (const auto& cube : cubes)
    {
        bool ok = true;
        for (std::uint32_t row = 0; row < rows.size(); ++row)
            if (inCube(cube, row) && rows[row] != dnf)
                ok = false;
        if (ok)
            usable.push_back(cube);
    }
    // Sets of k cubes for k = 1, 2, …: the first k with a cover is the minimal number of clauses,
    // and among those covers the fewest literals wins.
    std::pair<int, int> best{1000, 1000};
    const std::size_t n = usable.size();
    std::vector<std::size_t> pick;
    std::function<void(std::size_t, std::size_t)> choose = [&](std::size_t from, std::size_t left) {
        if (left == 0)
        {
            int literals = 0;
            std::vector<bool> covered(rows.size(), false);
            for (std::size_t c : pick)
            {
                for (int value : usable[c])
                    literals += value != 2 ? 1 : 0;
                for (std::uint32_t row = 0; row < rows.size(); ++row)
                    if (inCube(usable[c], row))
                        covered[row] = true;
            }
            for (std::uint32_t row = 0; row < rows.size(); ++row)
                if (rows[row] == dnf && !covered[row])
                    return;
            best = std::min(best, std::make_pair(static_cast<int>(pick.size()), literals));
            return;
        }
        for (std::size_t c = from; c < n; ++c)
        {
            pick.push_back(c);
            choose(c + 1, left - 1);
            pick.pop_back();
        }
    };
    for (std::size_t k = 1; k <= n && best.first == 1000; ++k)
        choose(0, k);
    return best;
}
}

int main()
{
    try
    {
        const std::vector<std::string> ab{"A", "B"};
        const std::vector<std::string> abc{"A", "B", "C"};
        const std::vector<std::string> db{"D", "B"};

        expect("D ^ ~B", db, NormalForm::Cnf, "(D | ~B) & (~D | B)");
        expect("D ^ ~B", db, NormalForm::Dnf, "(D & B) | (~D & ~B)");
        expect("(A & B) | (A & ~B)", ab, NormalForm::Dnf, "A");
        expect("(A | B) & (A | ~B)", ab, NormalForm::Cnf, "A");
        expect("A -> B", ab, NormalForm::Cnf, "~A | B");
        expect("A | ~A", ab, NormalForm::Cnf, "1");
        expect("A | ~A", ab, NormalForm::Dnf, "1");
        expect("A & ~A", ab, NormalForm::Cnf, "0");
        expect("A & ~A", ab, NormalForm::Dnf, "0");
        expect("~(A & B)", ab, NormalForm::Cnf, "~A | ~B");
        expect("A ~| B", ab, NormalForm::Dnf, "~A & ~B");
        expect("(A & B) | (A & C) | (B & C)", abc, NormalForm::Cnf, "(A | B) & (A | C) & (B | C)");
        expect("(A & B) | (~A & C) | (B & C)", abc, NormalForm::Dnf, "(A & B) | (~A & C)");
        expect("A & 1 | 0", ab, NormalForm::Cnf, "A");

        // Each kind of law shows up where it should.
        check(usesLaw(run("~(A | ~B)", ab, NormalForm::Cnf), "de-morgan"), "de Morgan step");
        check(usesLaw(run("~(A | ~B)", ab, NormalForm::Cnf), "double-negation"), "double negation step");
        check(usesLaw(run("A ^ B", ab, NormalForm::Cnf), "xor"), "xor step");
        check(usesLaw(run("A == B", ab, NormalForm::Dnf), "eq"), "eq step");
        check(usesLaw(run("A | (B & C)", abc, NormalForm::Cnf), "distributive"), "distributive step");
        check(usesLaw(run("(A & B) | (A & ~B)", ab, NormalForm::Dnf), "gluing"), "gluing step");
        check(usesLaw(run("A & (A | B)", ab, NormalForm::Cnf), "absorption"), "absorption step");
        check(usesLaw(run("A | ~A | B", ab, NormalForm::Cnf), "excluded-middle"), "excluded middle step");

        // All 256 functions of three variables: minimal in clauses, then literals, for both forms.
        for (int function = 0; function < 256; ++function)
        {
            std::vector<bool> rows;
            std::string formula;
            for (std::uint32_t row = 0; row < 8; ++row)
            {
                const bool one = ((function >> row) & 1) != 0;
                rows.push_back(one);
                if (!one)
                    continue;
                std::string term;
                for (std::size_t i = 0; i < 3; ++i)
                    term += (i ? " & " : "") + std::string((row >> (2 - i)) & 1u ? "" : "~") + abc[i];
                formula += (formula.empty() ? "(" : " | (") + term + ")";
            }
            if (formula.empty())
                formula = "A & ~A";
            for (const NormalForm form : {NormalForm::Cnf, NormalForm::Dnf})
            {
                const Simplification result = run(formula, abc, form);
                check(result.exact, "search finished for function " + std::to_string(function));
                const std::string& minimal = result.minimal;
                if (minimal == "0" || minimal == "1")
                    continue;
                // Count clauses by the outer operator: КНФ clauses are joined by &, ДНФ terms by |.
                const char outer = form == NormalForm::Cnf ? '&' : '|';
                int clauses = 1;
                int literals = 0;
                for (std::size_t i = 0; i < minimal.size(); ++i)
                {
                    if (minimal[i] == outer)
                        ++clauses;
                    if (std::isalpha(static_cast<unsigned char>(minimal[i])))
                        ++literals;
                }
                const auto best = bruteForceMinimum(rows, 3, form);
                check(std::make_pair(clauses, literals) == best,
                      "function " + std::to_string(function) + (form == NormalForm::Cnf ? " КНФ " : " ДНФ ") + minimal +
                          " is not minimal (" + std::to_string(best.first) + " clauses, " + std::to_string(best.second) + " literals)");
            }
        }

        // Random larger formulas: every step stays equivalent and ends at the minimal form.
        std::mt19937 random(7);
        const std::vector<std::string> names{"A", "B", "C", "D", "E"};
        const char* operators[] = {" & ", " | ", " ^ ", " -> ", " == ", " ~& ", " ~| "};
        for (int sample = 0; sample < 300; ++sample)
        {
            std::function<std::string(int)> build = [&](int depth) -> std::string {
                if (depth == 0 || random() % 4 == 0)
                    return (random() % 3 == 0 ? "~" : "") + names[random() % names.size()];
                const std::string text = "(" + build(depth - 1) + operators[random() % 7] + build(depth - 1) + ")";
                return random() % 5 == 0 ? "~" + text : text;
            };
            const std::string formula = build(4);
            run(formula, names, sample % 2 ? NormalForm::Cnf : NormalForm::Dnf);
        }

        // Invalid input is rejected.
        bool thrown = false;
        try { simplify(*Parser("A & B").parse(), {"A"}, NormalForm::Cnf); } catch (const std::exception&) { thrown = true; }
        check(thrown, "missing variable is rejected");

        std::cout << "simplify: " << checks << " checks passed\n";
        return 0;
    }
    catch (const std::exception& error)
    {
        std::cerr << "simplify: " << error.what() << '\n';
        return 1;
    }
}
