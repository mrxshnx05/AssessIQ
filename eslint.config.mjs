// @ts-check
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  // Global ignores — these files are never linted
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/build/**",
      "**/.pnpm-store/**",
      // Config files at the root are plain JS/TS; excluded from type-aware linting below
      "eslint.config.mjs",
      "vitest.config.unit.ts",
      "vitest.config.integration.ts",
      ".lintstagedrc.mjs",
      // infra scripts are plain Node scripts, type-aware linting would need their own tsconfig
      "infra/scripts/**",
      // Test fixtures that deliberately contain errors (used to test lint rules)
      "**/tests/fixtures/forbidden-import.ts",
    ],
  },

  // 1. Base recommended rules for all JS/TS files (no type-aware rules yet)
  eslint.configs.recommended,

  // 2. TypeScript strict rules WITHOUT type-awareness for files not covered by a tsconfig
  //    (config files, test fixtures outside tsconfig, etc.)
  ...tseslint.configs.strict,

  // 3. Type-aware rules for app source files that ARE covered by a tsconfig
  {
    files: [
      "apps/api/src/**/*.ts",
      "apps/worker/src/**/*.ts",
      "packages/shared/src/**/*.ts",
      // apps/web source files (not test fixtures outside tsconfig)
      "apps/web/src/**/*.ts",
      "apps/web/src/**/*.tsx",
    ],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },

  // 4. Node globals for backend packages
  {
    files: ["apps/api/**/*.ts", "apps/worker/**/*.ts", "packages/shared/**/*.ts"],
    languageOptions: {
      globals: { ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "sort-imports": ["error", { ignoreDeclarationSort: true }],
    },
  },

  // 5. Browser globals + workspace boundary enforcement for apps/web
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser },
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "sort-imports": ["error", { ignoreDeclarationSort: true }],
      // Enforce workspace boundary: apps/web must not import from apps/api or apps/worker source.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/apps/api/**", "../../api/**", "../api/**"],
              message: "apps/web must not import from apps/api source. Use @smvec/shared instead.",
            },
            {
              group: ["**/apps/worker/**", "../../worker/**", "../worker/**"],
              message:
                "apps/web must not import from apps/worker source. Use @smvec/shared instead.",
            },
          ],
        },
      ],
    },
  },

  // 6. Hex literal ban for web component files (design system enforcement)
  {
    files: ["apps/web/src/**/*.{ts,tsx}"],
    // Exclude the tokens file itself — it IS the source of hex values
    ignores: ["apps/web/src/styles/tokens.css"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Literal[value=/^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/]",
          message:
            "Use CSS custom properties from tokens.css instead of hardcoded hex colour values.",
        },
      ],
    },
  },

  // 7. Relax some strict rules in test files
  {
    files: ["**/*.test.ts", "**/*.spec.ts", "**/*.test.tsx", "**/*.spec.tsx"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unsafe-return": "off",
    },
  },
);
