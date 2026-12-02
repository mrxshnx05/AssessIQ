// This file intentionally contains a forbidden cross-workspace import.
// It is used ONLY by the boundary lint test.
// The ESLint no-restricted-imports rule should flag this.

// Forbidden: apps/web must not import from apps/api source directly.
// Use @smvec/shared instead.
import {} from "../../apps/api/src/main";
