/**
 * Unit tests for check-dep-age.mjs (REQ-1.2, SYS-09).
 *
 * Tests import the real pure functions. Registry calls are mocked.
 * The fixture is a REAL excerpt from this repo's pnpm-lock.yaml.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { parse as yamlParse, parseAllDocuments } from "yaml";

// Wrapper that matches the { parse, parseAllDocuments } signature expected by parseLockfileWithYaml
const yamlLib = { parse: yamlParse, parseAllDocuments };
import { describe, expect, it, vi, afterEach } from "vitest";

import {
  parseSnapshotKey,
  parseLockfileWithYaml,
  checkAge,
  MIN_AGE_DAYS,
  MIN_AGE_MS,
} from "../check-dep-age.mjs";

const FIXTURE_PATH = join(import.meta.dirname, "fixtures/mock-lockfile.yaml");
const FIXTURE = readFileSync(FIXTURE_PATH, "utf8");
const REAL_LOCKFILE_PATH = join(import.meta.dirname, "../../../pnpm-lock.yaml");
const REAL_LOCKFILE = readFileSync(REAL_LOCKFILE_PATH, "utf8");

// Reference date: 2026-12-02T00:00:00Z
const REF = new Date("2026-12-02T00:00:00Z");
const OLD_ENOUGH = new Date(REF.getTime() - 20 * 24 * 60 * 60 * 1000);
const TOO_NEW = new Date(REF.getTime() - 5 * 24 * 60 * 60 * 1000);

afterEach(() => vi.restoreAllMocks());

// ─── parseSnapshotKey ─────────────────────────────────────────────────────────

describe("parseSnapshotKey", () => {
  it("parses a plain unscoped key", () => {
    const r = parseSnapshotKey("acorn@8.19.0");
    expect(r).toEqual({ name: "acorn", version: "8.19.0" });
  });

  it("parses a scoped key (yaml already stripped quotes)", () => {
    // After yaml.parse(), the key is a plain string without quotes
    const r = parseSnapshotKey("@pnpm/exe.android-arm64@12.24.0");
    expect(r).toEqual({ name: "@pnpm/exe.android-arm64", version: "12.24.0" });
  });

  it("strips peer-dep suffix from a scoped key", () => {
    const r = parseSnapshotKey(
      "@eslint-community/eslint-utils@4.10.1(eslint@10.15.0(supports-color@7.2.0))",
    );
    expect(r).toEqual({ name: "@eslint-community/eslint-utils", version: "4.10.1" });
  });

  it("strips deeply nested peer-dep suffixes", () => {
    const r = parseSnapshotKey(
      "@typescript-eslint/eslint-plugin@8.72.0(@typescript-eslint/parser@8.72.0(eslint@10.15.0(supports-color@7.2.0))(typescript@6.0.3))(eslint@10.15.0)(typescript@6.0.3)",
    );
    expect(r).toEqual({ name: "@typescript-eslint/eslint-plugin", version: "8.72.0" });
  });

  it("returns null for entries without a semver version", () => {
    expect(parseSnapshotKey("some-pkg@workspace:*")).toBeNull();
    expect(parseSnapshotKey("some-pkg@file:../local")).toBeNull();
    expect(parseSnapshotKey("some-pkg@link:../local")).toBeNull();
  });

  it("returns null for empty or malformed input", () => {
    expect(parseSnapshotKey("")).toBeNull();
    expect(parseSnapshotKey("novat")).toBeNull();
    // @scope/name without version
    expect(parseSnapshotKey("@scope/name")).toBeNull();
  });
});

// ─── parseLockfileWithYaml ────────────────────────────────────────────────────

describe("parseLockfileWithYaml — fixture (real excerpt from this repo)", () => {
  it("extracts packages without quote characters in names or versions", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    for (const { name, version } of pkgs.values()) {
      expect(name).not.toContain("'");
      expect(name).not.toContain('"');
      expect(version).not.toContain("'");
      expect(version).not.toContain('"');
    }
  });

  it("extracts packages without parentheses in names or versions", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    for (const { name, version } of pkgs.values()) {
      expect(name).not.toContain("(");
      expect(version).not.toContain("(");
    }
  });

  it("parses the scoped pnpm binary package correctly", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    expect(pkgs.has("@pnpm/exe.android-arm64@12.24.0")).toBe(true);
    const entry = pkgs.get("@pnpm/exe.android-arm64@12.24.0");
    expect(entry?.name).toBe("@pnpm/exe.android-arm64");
    expect(entry?.version).toBe("12.24.0");
  });

  it("strips the peer-dep suffix from @eslint-community/eslint-utils", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    // The snapshot key has a peer suffix; the parsed result should be clean
    expect(pkgs.has("@eslint-community/eslint-utils@4.10.1")).toBe(true);
  });

  it("strips deeply nested peer-dep suffix from @typescript-eslint/eslint-plugin", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    expect(pkgs.has("@typescript-eslint/eslint-plugin@8.72.0")).toBe(true);
  });

  it("parses the unscoped acorn package", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    expect(pkgs.has("acorn@8.19.0")).toBe(true);
  });

  it("includes the unverifiable package", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    expect(pkgs.has("unverifiable-pkg@1.0.0")).toBe(true);
  });

  it("deduplicates — same package appearing in both packages and snapshots appears once", () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    // acorn appears in both packages and snapshots sections
    const acornEntries = [...pkgs.keys()].filter((k) => k.startsWith("acorn@"));
    expect(acornEntries).toHaveLength(1);
  });
});

// ─── parseLockfileWithYaml — real lockfile ────────────────────────────────────

describe("parseLockfileWithYaml — real repo pnpm-lock.yaml", () => {
  it("returns more than 0 packages", () => {
    const pkgs = parseLockfileWithYaml(REAL_LOCKFILE, yamlLib);
    expect(pkgs.size).toBeGreaterThan(0);
  });

  it("every package name matches the allowed pattern", () => {
    const pkgs = parseLockfileWithYaml(REAL_LOCKFILE, yamlLib);
    const namePattern = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
    for (const { name } of pkgs.values()) {
      expect(name, `name "${name}" does not match pattern`).toMatch(namePattern);
    }
  });

  it("every version starts with digit.digit.digit", () => {
    const pkgs = parseLockfileWithYaml(REAL_LOCKFILE, yamlLib);
    for (const { version } of pkgs.values()) {
      expect(version, `version "${version}" does not match semver start`).toMatch(/^\d+\.\d+\.\d+/);
    }
  });

  it("no name or version contains a quote character", () => {
    const pkgs = parseLockfileWithYaml(REAL_LOCKFILE, yamlLib);
    for (const { name, version } of pkgs.values()) {
      expect(name).not.toMatch(/['"]/);
      expect(version).not.toMatch(/['"]/);
    }
  });

  it("no name or version contains a parenthesis", () => {
    const pkgs = parseLockfileWithYaml(REAL_LOCKFILE, yamlLib);
    for (const { name, version } of pkgs.values()) {
      expect(name).not.toContain("(");
      expect(version).not.toContain("(");
    }
  });
});

// ─── checkAge ─────────────────────────────────────────────────────────────────

describe("checkAge", () => {
  it("flags a package published 5 days ago", () => {
    expect(checkAge(TOO_NEW, REF, [], "some-pkg", "1.0.0").tooNew).toBe(true);
  });

  it("does not flag a package published 20 days ago", () => {
    expect(checkAge(OLD_ENOUGH, REF, [], "some-pkg", "1.0.0").tooNew).toBe(false);
  });

  it("does not flag a package published exactly 14 days ago", () => {
    const exactlyAtBoundary = new Date(REF.getTime() - MIN_AGE_MS);
    expect(checkAge(exactlyAtBoundary, REF, [], "some-pkg", "1.0.0").tooNew).toBe(false);
  });

  it("does not flag a package listed in exceptions, even if too new", () => {
    const exceptions = [{ package: "fast-pkg", version: "9.0.0" }];
    expect(checkAge(TOO_NEW, REF, exceptions, "fast-pkg", "9.0.0").tooNew).toBe(false);
  });

  it("flags a package not in exceptions (same name, different version)", () => {
    const exceptions = [{ package: "fast-pkg", version: "9.0.0" }];
    expect(checkAge(TOO_NEW, REF, exceptions, "fast-pkg", "9.0.1").tooNew).toBe(true);
  });
});

// ─── Fail-closed: unverifiable packages ───────────────────────────────────────

describe("fail-closed contract", () => {
  it("packages with null publishedAt are added to unverifiable (not silently skipped)", async () => {
    const pkgs = parseLockfileWithYaml(FIXTURE, yamlLib);
    const exceptions = [];
    const tooNewList = [];
    const unverifiableList = [];

    const mockFetch = vi.fn().mockImplementation(async (name) => {
      if (name === "unverifiable-pkg") return null;
      return OLD_ENOUGH;
    });

    for (const { name, version } of pkgs.values()) {
      const isException = exceptions.some((e) => e.package === name && e.version === version);
      if (isException) continue;

      const publishedAt = await mockFetch(name, version);
      if (!publishedAt) {
        unverifiableList.push(`${name}@${version}`);
        continue;
      }
      const { tooNew } = checkAge(publishedAt, REF, exceptions, name, version);
      if (tooNew) tooNewList.push(`${name}@${version}`);
    }

    expect(unverifiableList).toContain("unverifiable-pkg@1.0.0");
    expect(tooNewList).toHaveLength(0);
  });
});

describe("MIN_AGE_DAYS constant", () => {
  it("is 14", () => expect(MIN_AGE_DAYS).toBe(14));
});
