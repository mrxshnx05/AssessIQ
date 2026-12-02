export default {
  // Type-aware linting on staged TS files
  "**/*.{ts,tsx}": ["eslint --fix --max-warnings=0", "prettier --write"],
  // Format-only for other file types
  "**/*.{js,mjs,json,md,yaml,yml}": ["prettier --write"],
  // CSS
  "**/*.css": ["prettier --write"],
};
