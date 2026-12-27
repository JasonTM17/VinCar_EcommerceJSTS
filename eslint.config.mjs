// Flat config (ESLint 10). TypeScript sources are already covered by
// `pnpm typecheck`; this config lints plain JS/MJS (scripts, configs) with
// core rules only, so it needs no extra parser plugins.
const nodeGlobals = {
  console: "readonly",
  process: "readonly",
  Buffer: "readonly",
  fetch: "readonly",
  AbortSignal: "readonly",
  AbortController: "readonly",
  Request: "readonly",
  Response: "readonly",
  Headers: "readonly",
  URL: "readonly",
  URLSearchParams: "readonly",
  setTimeout: "readonly",
  clearTimeout: "readonly",
  setInterval: "readonly",
  clearInterval: "readonly",
  queueMicrotask: "readonly",
  structuredClone: "readonly",
  crypto: "readonly",
  TextEncoder: "readonly",
  TextDecoder: "readonly",
  atob: "readonly",
  btoa: "readonly",
  global: "readonly",
  setImmediate: "readonly",
  clearImmediate: "readonly",
  performance: "readonly",
  FormData: "readonly",
  Blob: "readonly",
  File: "readonly",
  Event: "readonly",
  EventTarget: "readonly",
  ReadableStream: "readonly",
  WritableStream: "readonly",
  WebSocket: "readonly",
  BroadcastChannel: "readonly",
  MessageChannel: "readonly",
  MessagePort: "readonly",
};

const cjsGlobals = {
  ...nodeGlobals,
  __dirname: "readonly",
  __filename: "readonly",
  module: "readonly",
  require: "readonly",
  exports: "writable",
};

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next*/**",
      "**/coverage/**",
      "plans/**",
      "archive/**",
      "apps/web/public/**",
      "apps/api/prisma/migrations/**",
    ],
  },
  {
    files: ["**/*.{js,mjs}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: nodeGlobals,
    },
  },
  {
    files: ["**/*.cjs", "apps/api/jest.config.js", "packages/outbox/src/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: cjsGlobals,
    },
  },
  {
    files: ["**/*.{js,mjs,cjs}"],
    rules: {
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "no-undef": "error",
      "no-redeclare": "error",
      "no-dupe-keys": "error",
      "no-dupe-args": "error",
      "no-unreachable": "error",
      "no-constant-condition": ["error", { checkLoops: false }],
      eqeqeq: ["error", "allow-null"],
      "no-var": "error",
      "prefer-const": "warn",
    },
  },
];
