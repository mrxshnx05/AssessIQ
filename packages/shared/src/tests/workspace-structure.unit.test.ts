import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

// Vitest runs from the repository root (all config files live there).
const ROOT = process.cwd();

describe("Monorepo structure (REQ-1.1)", () => {
  it("pnpm-workspace.yaml declares workspace packages covering apps/* and packages/*", () => {
    const content = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
    expect(content).toContain('"apps/*"');
    expect(content).toContain('"packages/*"');
  });

  it("pnpm-workspace.yaml sets minimumReleaseAge to 20160 (14 days in minutes)", () => {
    const content = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
    expect(content).toMatch(/minimumReleaseAge:\s*20160/);
  });

  it("pnpm-workspace.yaml allows the esbuild build script", () => {
    const content = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
    expect(content).toMatch(/allowBuilds:/);
    expect(content).toMatch(/esbuild:\s*true/);
  });
});

describe("TypeScript configuration (REQ-1.2)", () => {
  it("tsconfig.base.json has strict: true", () => {
    const tsconfig = JSON.parse(readFileSync(join(ROOT, "tsconfig.base.json"), "utf8")) as {
      compilerOptions?: { strict?: boolean; noUncheckedIndexedAccess?: boolean };
    };
    expect(tsconfig.compilerOptions?.strict).toBe(true);
  });

  it("tsconfig.base.json has noUncheckedIndexedAccess: true", () => {
    const tsconfig = JSON.parse(readFileSync(join(ROOT, "tsconfig.base.json"), "utf8")) as {
      compilerOptions?: { noUncheckedIndexedAccess?: boolean };
    };
    expect(tsconfig.compilerOptions?.noUncheckedIndexedAccess).toBe(true);
  });

  it("root package.json engines.node is a compatible range for Node 26", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      engines?: { node?: string };
    };
    // Must accept 26.x and not allow 25.x or 27.x
    expect(pkg.engines?.node).toMatch(/>=26/);
    expect(pkg.engines?.node).toMatch(/<27/);
  });

  it("root package.json packageManager field pins pnpm@12.24.0", () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      packageManager?: string;
    };
    expect(pkg.packageManager).toBe("pnpm@12.24.0");
  });

  it(".nvmrc pins the Node 26 major", () => {
    const nvmrc = readFileSync(join(ROOT, ".nvmrc"), "utf8").trim();
    // Allow "26" or "26.x.y" format — both are valid nvmrc values
    expect(nvmrc).toMatch(/^26/);
  });
});

describe("ESLint flat config (REQ-1.3, D-5)", () => {
  it("eslint.config.mjs exists (ESLint 9 flat config)", () => {
    const content = readFileSync(join(ROOT, "eslint.config.mjs"), "utf8");
    expect(content.length).toBeGreaterThan(100);
    // Must use tseslint.config() not module.exports
    expect(content).toContain("tseslint.config");
  });

  it(".eslintrc.cjs does not exist (old cascading config must be absent)", () => {
    expect(() => readFileSync(join(ROOT, ".eslintrc.cjs"), "utf8")).toThrow();
  });

  it("eslint.config.mjs includes the hex-literal restriction for web source", () => {
    const content = readFileSync(join(ROOT, "eslint.config.mjs"), "utf8");
    expect(content).toContain("no-restricted-syntax");
    expect(content).toContain("tokens.css");
  });
});

describe("Workspace boundary enforcement (F6)", () => {
  it("apps/web tsconfig does not reference apps/api", () => {
    const tsconfig = JSON.parse(readFileSync(join(ROOT, "apps/web/tsconfig.json"), "utf8")) as {
      references?: Array<{ path: string }>;
    };
    const refs = tsconfig.references ?? [];
    const hasApiRef = refs.some((r) => r.path.includes("api"));
    expect(hasApiRef).toBe(false);
  });

  it("apps/web tsconfig does not reference apps/worker", () => {
    const tsconfig = JSON.parse(readFileSync(join(ROOT, "apps/web/tsconfig.json"), "utf8")) as {
      references?: Array<{ path: string }>;
    };
    const refs = tsconfig.references ?? [];
    const hasWorkerRef = refs.some((r) => r.path.includes("worker"));
    expect(hasWorkerRef).toBe(false);
  });

  it("eslint.config.mjs contains the no-restricted-imports rule banning apps/api imports from apps/web", () => {
    const content = readFileSync(join(ROOT, "eslint.config.mjs"), "utf8");
    expect(content).toContain("no-restricted-imports");
    expect(content).toContain("apps/api");
    expect(content).toContain("@smvec/shared");
  });
});
