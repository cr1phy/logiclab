#ifndef MIHO_C_H
#define MIHO_C_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct MihoVariable
{
    const char* name;
    int value; /* Exactly 0 or 1. */
} MihoVariable;

enum MihoStatus
{
    MIHO_OK = 0,
    MIHO_INVALID_ARGUMENT = 1,
    MIHO_EXPRESSION_ERROR = 2,
    MIHO_INTERNAL_ERROR = 3,
    MIHO_BUFFER_TOO_SMALL = 4
};

/* Evaluate a NUL-terminated expression. No allocations cross the ABI.
 * source and result must not be NULL. variables may be NULL only when count is 0.
 * Each name must be a nonempty NUL-terminated string; duplicate names are invalid.
 * error may be NULL only when error_capacity is 0. Otherwise it must point to
 * error_capacity writable bytes; the message is truncated and NUL-terminated.
 * result is set to 0 on failure and 0/1 on success. No C++ exceptions escape.
 * Callers own all buffers, must keep them valid during the call, and must not
 * overlap input/output buffers. Calls with separate buffers are thread-safe.
 */
int miho_evaluate(const char* source, const MihoVariable* variables, size_t count,
                  int* result, char* error, size_t error_capacity);

/* Simplify a NUL-terminated expression to a minimal normal form, with a law-by-law derivation.
 * variables: count NUL-terminated names in truth-table order (the first is the high bit), at most 12,
 * unique, covering every variable of the expression. variables may be NULL only when count is 0.
 * form: 0 = conjunctive (КНФ), 1 = disjunctive (ДНФ).
 * On success writes a NUL-terminated JSON object into out and returns MIHO_OK:
 *   {"form":"cnf","start":"…","steps":[{"law":"…","formula":"…"}],"minimal":"…","perfect":"…","exact":true}
 * Formulas are in core notation; "perfect" is empty when it would have more than 256 clauses;
 * "exact" is false when the minimal cover search hit its limit. See simplify.hpp for the laws.
 * If out_capacity is too small, returns MIHO_BUFFER_TOO_SMALL and writes nothing to out;
 * in every case required (if not NULL) receives the size needed, including the NUL.
 * out may be NULL only when out_capacity is 0. Errors are reported as for miho_evaluate.
 */
int miho_simplify(const char* source, const char* const* variables, size_t count, int form,
                  char* out, size_t out_capacity, size_t* required, char* error, size_t error_capacity);

#ifdef __cplusplus
}
#endif

#endif
