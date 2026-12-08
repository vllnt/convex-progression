# Changelog

All notable changes to this project are documented here. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Internal: code meets @vllnt/eslint-config 2.4.0 and @vllnt/typescript with no
  loosening; no API change.

## [0.3.0] - 2026-12-02

One new public function, `eraseSubjectAllScopes`, so this is a minor release.
Nothing is removed or changed for existing callers. The `convex@^1.45.0` peer
range, the Node.js `>=20` range and the stored row shape are unchanged from
0.2.0; no migration is needed.

### Added

- `eraseSubjectAllScopes(ctx, subjectRef, batch?)` deletes a subject's progress
  in every scope, so account deletion no longer leaves rows behind in a scope
  the host does not track. It deletes in the same batches as `eraseSubject`
  (default 200, clamped to 500; a full batch schedules the next pass) and throws
  `INVALID_REF` or `INVALID_BATCH`. The README "Erase a user's progress" example
  now uses it.
- A new `by_subject_scope_key` index on the progress table backs
  `eraseSubjectAllScopes`. Convex builds it on deploy (one more index entry per
  row). If the progress table has 100,000 or more rows, Convex CLI 1.47 and
  later stop `npx convex deploy` to confirm the index backfill: it asks in a
  terminal and fails in CI unless you pass `--skip-large-indexes-check` (Convex
  1.45 and 1.46 do not run this check and reject that flag). Rolling back to
  0.2.0 drops the index and leaves the rows as they are; with 100,000 or more
  rows the CLI asks to confirm the index deletion and fails in CI unless you
  pass `--allow-deleting-large-indexes`.

### Changed

- Internal: the privacy check gives the same result on macOS as on Linux
  (unsupported pattern forms are refused instead of silently missing); scripts
  run on macOS bash 3.2; CI fails red on an invalid private-pattern secret line.
- Internal: the dev-only minimatch override moves to 11.0.9 (fixes
  GHSA-cf2h-pxjq-68xw in dev tooling; the published package is unchanged).

## [0.2.0] - 2026-11-28

One behaviour change in `recordActivity` (below); everything else is
documentation and packaging. The `convex@^1.45.0` peer range, the Node.js `>=20`
range and the stored row shape are unchanged from 0.1.0.

### Added

- The npm package documents itself for coding agents: `README.md` and `llms.txt`
  say where the shipped docs are (`docs/API.md`, plus `README.md`,
  `CHANGELOG.md`, `llms.txt` and `src/` at the package root) and that they match
  the installed version.
- The README has a table of every export, a table of every error code with its
  message, cause and fix, Limits and gotchas, Compatibility, and common tasks
  for daily streaks, awarding XP once per event, changing the level ladder,
  erasing a user and multiple mounts. A Links section lists the package page,
  release feed, package index and search, source, issues, npm, Discord, X, the
  company, the author and sponsorship.
- `docs/API.md` lists the package entry points, has one heading per export and
  `Progression` method and an errors table, and states what `streakDelta`
  reports.
- `llms.txt` adds "When to use", a link to the errors table and an Ecosystem
  block: the package page, its release feed, the @vllnt package index, package
  and docs search, vllnt and the author.
- Every public export, `Progression` method, the component config and `register`
  from `@vllnt/convex-progression/test` have a TSDoc summary; `Progression`
  links its package page with `@see`.
- The README Compatibility section says that convex 1.49 and newer need Node.js
  22 or later.

### Changed

- **Breaking:** `recordActivity` with the stored `periodKey` and an unchanged
  recomputed `level` no longer writes the row. It returns the stored state
  (`streakDelta: 0`, the stored `updatedAt`), which saves one write and a re-run
  of every `get` subscription on that row per repeat call. A changed `level` (a
  new threshold ladder) in the same period, and every new period, still write
  and refresh `updatedAt`. Hosts that read `updatedAt` as "last activity time"
  within a period must store their own timestamp. Rows written by 0.1.x have the
  same shape and need no migration: they are read as stored, and the first call
  that changes the period or the level writes them as before.
- `llms.txt` links to shipped files (`README.md`, `docs/API.md`, `CHANGELOG.md`,
  `LICENSE`) are relative, so they point at the installed version instead of
  GitHub `main`.
- The README uses the section layout shared by @vllnt packages: For coding
  agents, When to use, Install, Quick start, API, Common tasks, Errors and
  fixes, Limits and gotchas, Compatibility, Testing, Security, Related packages,
  Contributing, Links and License. The 0.1.0 Installation section is now
  Install; its Features, Usage, Configuration and limits, API Reference, React,
  Multiple mounts and Author sections are folded into the new ones. The npm and
  CI badges move to the end; the convex-component and license badges are gone.
- `package.json` `description` and `keywords` describe what the package does;
  the same description opens the README and is the `llms.txt` summary.
  `homepage` is `https://oss.vllnt.com/packages/convex-progression`.
- Internal: stricter CI and publish checks, a canary on every push to `main`,
  and more tests.

## [0.1.0] - 2026-11-23

First stable release. Earlier builds were published only to the `canary`
dist-tag.

### Added

- XP, levels and streaks per opaque `(scope, subjectRef, key)`:
  - `accrue` adds XP and reports `leveledUp` / `previousLevel`. `level` is the
    number of host-supplied `thresholds` the XP has reached.
  - `recordActivity` records a host `periodKey`. A matching `expectedPrevious`
    continues the streak, the same period leaves it unchanged, anything else
    restarts it at 1. It tracks `maxStreak`.
  - `get` returns the state or `null`, and recomputes `level` when `thresholds`
    are passed.
  - `reset` deletes one row; `eraseSubject` deletes a subject in bounded batches
    (default 200, clamped to 500) and reschedules until clean.
- Host-wrapper design: the component stores one sandboxed `progress` table and
  never reads host tables or environment. The host owns auth, refs, thresholds
  and period keys.
- Multiple named mounts with isolated tables and scheduled work.
- `@vllnt/convex-progression/test` exports `register` for `convex-test`.

### Guarantees and limits

- Fail closed: invalid input throws a `ConvexError` with a code (`INVALID_REF`,
  `INVALID_THRESHOLDS`, `INVALID_DELTA`, `INVALID_BATCH`, `XP_OVERFLOW`,
  `STREAK_OVERFLOW`). XP and streaks stay within `MAX_SAFE_INTEGER`, and an
  award that would be silently lost to floating-point precision is rejected.
- `get` returns `null` for an empty or over-long ref so reactive queries with
  placeholder values do not error; mutations reject them with `INVALID_REF`.
- Awards are not event-idempotent, periods are opaque and unordered, and erasure
  has no write fence or completion token: the host deduplicates, orders and
  fences. See [docs/API.md](docs/API.md#lifecycle-and-retries).
- Tests use the `convex-test` simulation, not a real Convex backend.

### Release process

- Stable releases are published only from a `vX.Y.Z` tag on `main` through npm
  trusted publishing with provenance. Test files are not shipped.
