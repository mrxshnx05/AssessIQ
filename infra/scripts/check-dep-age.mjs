#!/usr/bin/env node
/**
 * Secondary dependency-age enforcement (REQ-1.2, REQ-1.5, SYS-09).
 *
 * pnpm 12's minimumReleaseAge: 20160 is the PRIMARY guard at install time.
 * This script validates the lockfile AFTER install and provides an audit log.
 *
 * Parser: uses the "yaml" npm package for correct YAML parsing (not regex).
 * Justification: pnpm-lock.yaml uses quoted keys for scoped packages
 * (e.g. '@scope/pkg@1.0.0') and nested peer-dep suffixes that make a
 * reliable hand-rolled parser impractical and error-prone. The "yaml" package
 * (ISC license, Sep 2026, well-maintained) is a correct, battle-tested parser
 * for the YAML 1.2 spec that pnpm targets.
 *
 * Fail-closed: a package whose publish date CANNOT be determined after retries
 * is treated as failing the check, unless listed in infra/dep-age-exceptions.json.
 *
 * Usage:
 *   pnpm deps:check-age           — check all packages
 *   pnpm deps:check-age --report  — also print a table of direct deps
 *
 * Env vars:
 *   DEP_AGE_TIMEOUT_MS   — registry fetch timeout (default 15000)
 *   DEP_AGE_RETRIES      — registry fetch retries (default 3)
 *   DEP_AGE_CONCURRENCY  — concurrent registry requests (default 5)
 */

import { readFileSync } from "fs";
import { join } from "path";

// ─── Constants ────────────────────────────────────────────────────────────────

export const MIN_AGE_DAYS = 14;
export const MIN_AGE_MS = MIN_AGE_DAYS * 24 * 60 * 60 * 1000;

// ─── Pure functions (exported for unit tests) ─────────────────────────────────

/**
 * Strip the peer-dependency suffix from a pnpm snapshot key.
 * pnpm appends peer deps as nested parentheses, e.g.:
 *   @typescript-eslint/parser@8.72.0(eslint@10.15.0(supports-color@7.2.0))(typescript@6.0.3)
 * We strip everything from the FIRST '(' to the matching end.
 *
 * @param {string} key e.g. "foo@1.2.3(peer@4.5.6)" or "'@scope/foo@1.0.0'"
 * @returns {{ name: string, version: string } | null}
 */
export function parseSnapshotKey(key) {
  if (!key || typeof key !== "string") return null;

  // Strip surrounding single or double quotes (YAML parses them, but we
  // also call this on raw strings from tests).
  let entry = key.trim().replace(/^['"]|['"]$/g, "");

  // Strip peer-dependency suffix: everything from the first '(' onward.
  // This handles nested parens correctly because we just find the first '('.
  const parenIdx = entry.indexOf("(");
  if (parenIdx !== -1) {
    entry = entry.slice(0, parenIdx);
  }

  // Find the last '@' that separates package name from version.
  // '@scope/name@version' → lastIndexOf('@') is correct.
  const lastAt = entry.lastIndexOf("@");
  if (lastAt <= 0) return null; // no '@', or starts with '@' (malformed)

  const name = entry.slice(0, lastAt);
  const version = entry.slice(lastAt + 1);

  // Skip non-semver versions (file:, link:, workspace:, path segments)
  if (!version || !/^\d+\.\d+/.test(version)) return null;
  // Skip obviously invalid names
  if (!name || name.includes(" ")) return null;

  return { name, version };
}

/**
 * Parse a pnpm lockfile v9 using the "yaml" package for correctness.
 * Extracts unique (name, version) pairs from both "packages:" and "snapshots:" sections.
 *
 * We use the "yaml" package (ISC licence, documented in design.md §13.1) rather than
 * a hand-rolled regex parser because:
 *   - pnpm lockfiles use quoted YAML keys for scoped packages
 *   - Peer-dep suffixes create deeply nested parenthetical text within key strings
 *   - Regexes applied to raw YAML text are fragile and produce wrong results for
 *     edge cases (quoted colons, multiline values, etc.)
 *
 * @param {string} lockfileContent Raw content of pnpm-lock.yaml
 * @param {{ parse: (s: string) => unknown }} yamlLib The yaml parser object
 * @returns {Map<string, {name: string, version: string}>}
 */
export function parseLockfileWithYaml(lockfileContent, yamlLib) {
  const packages = new Map();

  let doc;
  try {
    // pnpm lockfiles start with '---' (YAML document separator).
    // yaml.parse() rejects multi-document streams; use parseAllDocuments and take the first doc.
    const docs = yamlLib.parseAllDocuments(lockfileContent);
    doc = docs[0]?.toJSON();
  } catch (e) {
    throw new Error(`Failed to parse pnpm-lock.yaml: ${e.message}`);
  }

  if (!doc || typeof doc !== "object") return packages;

  // pnpm v9 lockfile has both "packages" and "snapshots" sections.
  // "packages" lists declared packages; "snapshots" lists installed instances.
  // We read both and deduplicate.
  const sections = ["packages", "snapshots"];
  for (const section of sections) {
    const sectionData = doc[section];
    if (!sectionData || typeof sectionData !== "object") continue;

    for (const rawKey of Object.keys(sectionData)) {
      const parsed = parseSnapshotKey(rawKey);
      if (!parsed) continue;

      const mapKey = `${parsed.name}@${parsed.version}`;
      if (!packages.has(mapKey)) {
        packages.set(mapKey, parsed);
      }
    }
  }

  return packages;
}

/**
 * Check whether a package is too new, given its publish date, the reference
 * date (usually Date.now()), and the exceptions list.
 *
 * @param {Date} publishedAt
 * @param {Date} referenceDate
 * @param {Array<{package: string, version: string}>} exceptions
 * @param {string} packageName
 * @param {string} version
 * @returns {{ tooNew: boolean, ageDays: number }}
 */
export function checkAge(publishedAt, referenceDate, exceptions, packageName, version) {
  const isException = exceptions.some((e) => e.package === packageName && e.version === version);
  if (isException) return { tooNew: false, ageDays: Infinity };

  const ageMs = referenceDate.getTime() - publishedAt.getTime();
  const ageDays = ageMs / (24 * 60 * 60 * 1000);
  return { tooNew: ageDays < MIN_AGE_DAYS, ageDays };
}

// ─── Registry queries ─────────────────────────────────────────────────────────

/**
 * Fetch the publish date for a specific package version from the npm registry.
 * Uses the full package document's "time" map so one request gives all version dates.
 *
 * Returns null if the date cannot be determined after retries (fail-closed).
 * De-duplicates in-flight requests per package name.
 *
 * @param {string} name
 * @param {string} version
 * @param {Map<string, Map<string, Date>>} cache  Mutable per-package time cache
 * @param {Map<string, Promise<void>>} inFlight   De-duplicate concurrent fetches
 * @param {{ timeoutMs: number, retries: number }} opts
 * @returns {Promise<Date | null>}
 */
export async function fetchPublishDate(name, version, cache, inFlight, opts) {
  const { timeoutMs = 15_000, retries = 3 } = opts ?? {};

  // Check per-package cache
  if (cache.has(name)) {
    return cache.get(name)?.get(version) ?? null;
  }

  // De-duplicate: if a fetch for this package is already in flight, wait for it
  if (inFlight.has(name)) {
    await inFlight.get(name);
    return cache.get(name)?.get(version) ?? null;
  }

  const encoded = name.startsWith("@")
    ? `@${encodeURIComponent(name.slice(1))}`
    : encodeURIComponent(name);

  let resolveFlight;
  const flightPromise = new Promise((r) => {
    resolveFlight = r;
  });
  inFlight.set(name, flightPromise);

  try {
    for (let attempt = 1; attempt <= retries; attempt++) {
      try {
        const response = await fetch(`https://registry.npmjs.org/${encoded}`, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!response.ok) {
          if (attempt === retries) {
            cache.set(name, new Map());
            return null;
          }
          await sleep(2_000 * attempt);
          continue;
        }
        const data = await response.json();
        const timeMap = data?.time ?? {};

        const pkgTimes = new Map();
        for (const [v, t] of Object.entries(timeMap)) {
          if (/^\d/.test(v) && t) {
            pkgTimes.set(v, new Date(t));
          }
        }
        cache.set(name, pkgTimes);
        return pkgTimes.get(version) ?? null;
      } catch (err) {
        if (attempt === retries) {
          cache.set(name, new Map());
          return null;
        }
        await sleep(2_000 * attempt);
      }
    }
    cache.set(name, new Map());
    return null;
  } finally {
    inFlight.delete(name);
    resolveFlight?.();
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Concurrency pool ─────────────────────────────────────────────────────────

async function runWithConcurrency(tasks, concurrency) {
  const results = new Array(tasks.length);
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await tasks[i]();
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  return results;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

export async function main({
  lockfilePath,
  exceptionsPath,
  referenceDate,
  silent,
  reportDirectDeps,
} = {}) {
  const { parse: yamlParse, parseAllDocuments: yamlParseAll } = await import("yaml");
  const yamlLib = { parse: yamlParse, parseAllDocuments: yamlParseAll };

  const ROOT = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
  const lockfile = lockfilePath ?? join(ROOT, "pnpm-lock.yaml");
  const exceptionsFile = exceptionsPath ?? join(ROOT, "infra/dep-age-exceptions.json");

  const TIMEOUT = parseInt(process.env["DEP_AGE_TIMEOUT_MS"] ?? "15000", 10);
  const RETRIES = parseInt(process.env["DEP_AGE_RETRIES"] ?? "3", 10);
  const CONCURRENCY = parseInt(process.env["DEP_AGE_CONCURRENCY"] ?? "5", 10);

  let lockfileContent;
  try {
    lockfileContent = readFileSync(lockfile, "utf8");
  } catch {
    if (!silent) {
      console.error(`ERROR: No pnpm-lock.yaml found at ${lockfile}`);
      console.error(`Run pnpm install first.`);
    }
    return { exitCode: 1, tooNew: [], unverifiable: [] };
  }

  let exceptions = [];
  try {
    exceptions = JSON.parse(readFileSync(exceptionsFile, "utf8"));
  } catch {
    // No exceptions file is fine
  }

  let packages;
  try {
    packages = parseLockfileWithYaml(lockfileContent, yamlLib);
  } catch (e) {
    if (!silent) console.error(`ERROR: Failed to parse lockfile: ${e.message}`);
    return { exitCode: 1, tooNew: [], unverifiable: [] };
  }

  if (packages.size === 0) {
    if (!silent) console.log("No packages found in lockfile. Skipping check.");
    return { exitCode: 0, tooNew: [], unverifiable: [] };
  }

  const refDate = referenceDate ?? new Date();
  const tooNew = [];
  const unverifiable = [];
  const cache = new Map();
  const inFlight = new Map();
  const opts = { timeoutMs: TIMEOUT, retries: RETRIES };

  if (!silent) {
    const cutoff = new Date(refDate.getTime() - MIN_AGE_MS).toISOString().slice(0, 10);
    console.log(
      `Checking ${packages.size} packages (cutoff: ${cutoff}, timeout: ${TIMEOUT}ms, retries: ${RETRIES})...`,
    );
  }

  // Gather direct dep names for the --report flag
  let doc;
  let directDepNames = new Set();
  if (reportDirectDeps) {
    try {
      const docs = yamlLib.parseAllDocuments(lockfileContent);
      doc = docs[0]?.toJSON();
      const importer = doc?.importers?.["."] ?? {};
      for (const depType of ["dependencies", "devDependencies", "optionalDependencies"]) {
        for (const name of Object.keys(importer[depType] ?? {})) {
          directDepNames.add(name);
        }
      }
    } catch {
      /* ignore */
    }
  }

  const reportRows = [];
  const entries = [...packages.values()];

  const tasks = entries.map(({ name, version }) => async () => {
    const isException = exceptions.some((e) => e.package === name && e.version === version);
    if (isException) return;

    const publishedAt = await fetchPublishDate(name, version, cache, inFlight, opts);

    if (!publishedAt) {
      unverifiable.push(`${name}@${version}`);
      if (reportDirectDeps && directDepNames.has(name)) {
        reportRows.push({ name, version, publishedAt: "UNVERIFIABLE", ageDays: "?", direct: true });
      }
      return;
    }

    const { tooNew: isNew, ageDays } = checkAge(publishedAt, refDate, exceptions, name, version);
    if (isNew) {
      tooNew.push({
        package: name,
        version,
        ageDays: ageDays.toFixed(1),
        publishedAt: publishedAt.toISOString().slice(0, 10),
      });
    }

    if (reportDirectDeps && directDepNames.has(name)) {
      reportRows.push({
        name,
        version,
        publishedAt: publishedAt.toISOString().slice(0, 10),
        ageDays: ageDays.toFixed(1),
        direct: true,
        tooNew: isNew,
      });
    }
  });

  await runWithConcurrency(tasks, CONCURRENCY);

  if (!silent) {
    if (unverifiable.length > 0) {
      console.error(`\n❌ ${unverifiable.length} package(s) could not be verified (fail-closed):`);
      unverifiable.forEach((p) => console.error(`   ${p}`));
      console.error(`   Add to infra/dep-age-exceptions.json with a reason if approved.`);
    }

    if (tooNew.length > 0) {
      console.error(`\n❌ ${tooNew.length} package(s) are newer than ${MIN_AGE_DAYS} days:`);
      tooNew.forEach((p) =>
        console.error(
          `   ${p.package}@${p.version} published ${p.publishedAt} (${p.ageDays} days ago)`,
        ),
      );
      console.error(`\n   Add exceptions to infra/dep-age-exceptions.json if approved.`);
    }

    if (reportDirectDeps && reportRows.length > 0) {
      console.log(`\nDirect dependency age report:`);
      console.log(
        `${"Package".padEnd(45)} ${"Version".padEnd(12)} ${"Published".padEnd(12)} ${"Age(days)".padEnd(10)} Status`,
      );
      console.log("-".repeat(95));
      for (const r of reportRows.sort((a, b) => a.name.localeCompare(b.name))) {
        const status = r.tooNew
          ? "TOO NEW"
          : r.publishedAt === "UNVERIFIABLE"
            ? "UNVERIFIABLE"
            : "OK";
        console.log(
          `${r.name.padEnd(45)} ${r.version.padEnd(12)} ${r.publishedAt.padEnd(12)} ${String(r.ageDays).padEnd(10)} ${status}`,
        );
      }
    }
  }

  const failed = tooNew.length + unverifiable.length;
  if (!silent && failed === 0) {
    console.log(
      `\n✅ All ${packages.size} packages pass the ${MIN_AGE_DAYS}-day minimum age check.`,
    );
  }

  return { exitCode: failed > 0 ? 1 : 0, tooNew, unverifiable, reportRows };
}

// Guard so tests can import the module without running main()
const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith("check-dep-age.mjs") || process.argv[1].endsWith("check-dep-age"));

if (isMain) {
  const reportDirectDeps = process.argv.includes("--report");
  main({ reportDirectDeps })
    .then(({ exitCode }) => process.exit(exitCode))
    .catch((err) => {
      console.error(`FATAL: ${err.message}`);
      process.exit(1);
    });
}
