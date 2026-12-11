// ESLint flat config: type-checked strict + stylistic (sound null safety),
// plus zone rules for the guest/host split. `bun run lint` stays clean.
//
// Zones:
// - JS (`**/*.mjs|cjs|js`, incl. this file and `scripts/`): plain recommended
//   rules, no type checking (`disableTypeChecked`), Node globals declared.
// - TS common (`**/*.ts`): `strictTypeChecked` + `stylisticTypeChecked` plus
//   promise-correctness and hygiene rules (each tuned below with its reason).
// - `panel/**` + `status/**`: guest sandbox. No `fetch` (the sandbox throws;
//   see docs/agents/constraints.md — use `svc()`/`host.*`), no Node globals,
//   no direct network APIs, no `console` (debug via host toast markers).
// - `service/**`: host Node runtime. Node globals allowed, DOM banned.
//
// Bundles (`panel/main.js`, ...) are committed artifacts, never linted.
// Pin `typescript ^5.9` — the TS 7 native port breaks `typescript-eslint`
// ("does not support TS 7.0").
import js from "@eslint/js";
import tseslint from "typescript-eslint";

// The `globals` package is deliberately not a dependency: the names each
// zone may touch are listed here explicitly so the sandbox contract stays
// visible in this file. All entries are read-only; nothing assigns globals.
const nodeGlobals = {
  console: "readonly",
  process: "readonly",
  Buffer: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  TextEncoder: "readonly",
  TextDecoder: "readonly",
  Blob: "readonly",
  File: "readonly",
  FormData: "readonly",
  Headers: "readonly",
  Request: "readonly",
  Response: "readonly",
  fetch: "readonly",
  crypto: "readonly",
  structuredClone: "readonly",
  AbortController: "readonly",
  AbortSignal: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  setImmediate: "readonly",
  clearImmediate: "readonly",
  queueMicrotask: "readonly",
  performance: "readonly",
  __dirname: "readonly",
  __filename: "readonly",
  module: "readonly",
  exports: "readonly",
  require: "readonly",
  global: "readonly",
  globalThis: "readonly",
};

// Bare browser globals the guest UI actually touches (`document`, `window`,
// viewport sizes, observers, rAF, codecs...). Declared for documentation;
// the TS blocks do not run `no-undef` (tsc owns name resolution there).
const guestGlobals = {
  window: "readonly",
  document: "readonly",
  navigator: "readonly",
  location: "readonly",
  history: "readonly",
  localStorage: "readonly",
  sessionStorage: "readonly",
  innerWidth: "readonly",
  innerHeight: "readonly",
  outerWidth: "readonly",
  outerHeight: "readonly",
  devicePixelRatio: "readonly",
  matchMedia: "readonly",
  getComputedStyle: "readonly",
  requestAnimationFrame: "readonly",
  cancelAnimationFrame: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  queueMicrotask: "readonly",
  performance: "readonly",
  TextEncoder: "readonly",
  TextDecoder: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  Blob: "readonly",
  File: "readonly",
  FileReader: "readonly",
  DOMParser: "readonly",
  MutationObserver: "readonly",
  ResizeObserver: "readonly",
  IntersectionObserver: "readonly",
  HTMLElement: "readonly",
  SVGElement: "readonly",
  Element: "readonly",
  Node: "readonly",
  Event: "readonly",
  KeyboardEvent: "readonly",
  MouseEvent: "readonly",
  PointerEvent: "readonly",
  InputEvent: "readonly",
  ClipboardEvent: "readonly",
  DragEvent: "readonly",
  FocusEvent: "readonly",
  alert: "readonly",
  confirm: "readonly",
  globalThis: "readonly",
};

export default tseslint.config(
  {
    ignores: [
      "node_modules/",
      "panel/main.js",
      "service/main.js",
      "status/main.js",
      "dist/",
      "coverage/",
      ".playwright-mcp/",
      ".impeccable/",
      ".opencode/",
    ],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: "error" },
  },
  js.configs.recommended,
  // ---- Plain JS (scripts, this config): no type information available. ----
  {
    files: ["**/*.js", "**/*.mjs", "**/*.cjs"],
    extends: [tseslint.configs.disableTypeChecked],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: nodeGlobals,
    },
    rules: {
      "no-undef": "error",
      "no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      // CLI scripts report to stdout/stderr; only the guest UI bans console.
      "no-console": "off",
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
      "no-template-curly-in-string": "error",
      eqeqeq: ["error", "always"],
      curly: ["error", "multi-line"],
      "no-var": "error",
      "prefer-const": "error",
      "prefer-template": "error",
      "object-shorthand": "error",
      "prefer-promise-reject-errors": "error",
      "no-duplicate-imports": "error",
    },
  },
  // ---- TypeScript common to every zone. ----
  {
    files: ["**/*.ts"],
    extends: [
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // The panel intentionally uses `?? ""` / `||` fallbacks for host data;
      // keep the rule but allow the common logical-or fallback shape.
      "@typescript-eslint/prefer-nullish-coalescing": "off",
      // UI code builds strings from numbers everywhere (`px + "px"`); that is
      // never a bug. Still flag any/boolean/nullish/RegExp coercion.
      "@typescript-eslint/restrict-plus-operands": ["error", { allowNumberAndString: true }],
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true }],
      // Promise correctness: `toast`/`storeSet`/`copyText`/`saveAutoSave` are
      // the only sanctioned fire-and-forget sinks (they swallow rejections
      // internally). Everything else must be awaited, returned, or `void`ed.
      "@typescript-eslint/no-floating-promises": "error",
      // Catches `if (promise)`, spreading a promise, and `&&`-chained
      // promises. `checksVoidReturn` stays off: Vue render props (`onPress`,
      // `onDone`, ...) accept `() => void`, and wrapping every async handler
      // in `void` would drown the call sites; direct floats are still caught
      // by `no-floating-promises` above.
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: false }],
      "@typescript-eslint/await-thenable": "error",
      // Null-safety architecture: `svc()` returns `unknown` narrowed at use
      // sites with `asRecord`/`asString`/..., never `any`, never `!`.
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/no-unnecessary-type-assertion": "error",
      "@typescript-eslint/no-unnecessary-type-parameters": "error",
      "@typescript-eslint/no-duplicate-type-constituents": "error",
      "@typescript-eslint/no-redundant-type-constituents": "error",
      // `no-unnecessary-condition` stays off: host/storage values are typed
      // optimistically (older hosts omit fields), so defensive checks that
      // look "unnecessary" to tsc are load-bearing at runtime.
      "@typescript-eslint/no-unnecessary-condition": "off",
      // Complements `restrict-template-expressions`: no `[object Object]`
      // or `Symbol()` sneaking into user-facing strings.
      "@typescript-eslint/no-base-to-string": "error",
      "@typescript-eslint/no-unnecessary-template-expression": "error",
      // Errors only: `throw "msg"` / `Promise.reject("msg")` lose stacks.
      "@typescript-eslint/only-throw-error": "error",
      "prefer-promise-reject-errors": "error",
      // Discriminated unions (`HostClient`, `GuestItem`, ...) must stay
      // exhaustive when switched on.
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      // `return await` inside try/catch/finally preserves rejection timing;
      // outside it the extra microtask is pointless.
      "@typescript-eslint/return-await": ["error", "in-try-catch"],
      // ESM only: `require()` would bypass the bundler.
      "@typescript-eslint/no-require-imports": "error",
      // Type-only imports must say so (`isolatedModules` erases them per
      // file, so an explicit `import type` keeps bundling predictable).
      "@typescript-eslint/consistent-type-imports": "error",
      // `delete obj.prop` on a required prop is almost always a bug; use
      // `Map`/`Set` methods (`.delete()`) or optional props instead.
      "@typescript-eslint/no-dynamic-delete": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      // No `eval`/`new Function`/string-timeout/`javascript:` URLs anywhere.
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
      "no-script-url": "error",
      "no-template-curly-in-string": "error",
      "no-duplicate-imports": "error",
      eqeqeq: ["error", "always"],
      // Single-line `if (x) return;` matches the codebase style; anything
      // spanning lines needs braces (dangling-else insurance).
      curly: ["error", "multi-line"],
      "no-var": "error",
      "prefer-const": "error",
      "prefer-template": "error",
      "object-shorthand": "error",
      // Preview security (Markdown/SVG/HTML rendering): `document.write`
      // is never the way to inject markup.
      "no-restricted-properties": [
        "error",
        {
          object: "document",
          property: "write",
          message: "Never inject markup via document.write; build escaped strings or Vue vnodes instead.",
        },
      ],
    },
  },
  // ---- Guest sandbox: panel + status (runs in an iframe, no Node). ----
  {
    files: ["panel/**/*.ts", "status/**/*.ts"],
    languageOptions: { globals: guestGlobals },
    rules: {
      // Guest UI reports via host toasts, never the devtools console.
      "no-console": "error",
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message: "The panel sandbox provides no fetch (it throws); use svc() or host.* instead. See docs/agents/constraints.md.",
        },
        {
          name: "XMLHttpRequest",
          message: "No direct network from the guest sandbox; use svc() or host.* instead.",
        },
        {
          name: "WebSocket",
          message: "No direct network from the guest sandbox; use svc() or host.* instead.",
        },
        {
          name: "EventSource",
          message: "No direct network from the guest sandbox; use svc() or host.* instead.",
        },
        {
          name: "process",
          message: "No Node globals in the guest sandbox (present in @types/node, absent at runtime).",
        },
        {
          name: "Buffer",
          message: "No Node globals in the guest sandbox; use Uint8Array/TextEncoder instead.",
        },
        {
          name: "require",
          message: "ESM only; require() bypasses the bundler.",
        },
        {
          name: "__dirname",
          message: "No Node globals in the guest sandbox.",
        },
        {
          name: "__filename",
          message: "No Node globals in the guest sandbox.",
        },
        {
          name: "module",
          message: "No Node globals in the guest sandbox.",
        },
        {
          name: "exports",
          message: "No Node globals in the guest sandbox.",
        },
      ],
    },
  },
  // ---- Host runtime: service (Node, no DOM). ----
  {
    files: ["service/**/*.ts"],
    languageOptions: { globals: nodeGlobals },
    rules: {
      // Server-side logging is legitimate; the console ban is guest-only.
      "no-console": "off",
      "no-restricted-globals": [
        "error",
        {
          name: "document",
          message: "The service runs in the host Node runtime: no DOM. Keep rendering in panel/.",
        },
        {
          name: "window",
          message: "The service runs in the host Node runtime: no DOM. Keep rendering in panel/.",
        },
        {
          name: "navigator",
          message: "The service runs in the host Node runtime: no DOM.",
        },
        {
          name: "location",
          message: "The service runs in the host Node runtime: no DOM (use the request URL).",
        },
        {
          name: "localStorage",
          message: "The service runs in the host Node runtime: no DOM storage.",
        },
        {
          name: "sessionStorage",
          message: "The service runs in the host Node runtime: no DOM storage.",
        },
        {
          name: "alert",
          message: "The service runs in the host Node runtime: no dialogs.",
        },
        {
          name: "confirm",
          message: "The service runs in the host Node runtime: no dialogs.",
        },
      ],
    },
  },
);
