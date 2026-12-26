import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
      // Ratchet (2026-12-26): 99 pre-existing `any` uses in 12 files,
      // mostly Supabase row mapping in profileStore/applications.
      // Rewriting them all at once is risky, so this is a warning for
      // now and CI caps total warnings at the current baseline, so
      // the count cannot grow. Burn them down file by file, lower
      // the CI cap as they go, then restore this to "error".
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
);
