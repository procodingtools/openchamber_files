// Vue feature flags must be set before the Vue module evaluates (import order
// in main.ts guarantees that). Disables the Options-API branch and dev helpers
// in the production bundle.
const g = globalThis as typeof globalThis & Record<string, unknown>;
g.__VUE_OPTIONS_API__ = false;
g.__VUE_PROD_DEVTOOLS__ = false;
g.__VUE_PROD_HYDRATION_MISMATCH_DETAILS__ = false;
export {};
