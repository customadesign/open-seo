# Papercuts

Small, non-blocking friction in the repository itself — the kind that will
waste the next contributor's time too. Log it in the moment; review and fix
entries in a separate, user-requested cleanup pass.

This is not a completed-work log, a bug tracker, or a place for the agent's own
sandbox/shell/network hiccups. Never include secrets, credentials, personal
data, or sensitive paths.

## Open

- [ ] `2026-11-19T14:29:00Z` — `claude` — After dependency installation, Vite served two optimized React instances and SSR failed in `HeadContent` with a null hook dispatcher. Restarting the local dev server with `--force` rebuilt the dependency cache.

- [ ] `2026-11-19T14:21:01Z` — `codex` — Vitest skips React tests named `.test.tsx`, even with an explicit file filter. Use `.test.ts` and `createElement` until the include pattern covers TSX.

- [ ] `2026-08-18T23:30:00Z` — `grok` — `src/types/schemas/reports.ts` sits on the oxlint 400-line ceiling (skipping blanks/comments), so adding a few Zod fields then running Prettier can fail `eslint/max-lines` even when the semantic change is small. Split more section schemas out of that file, or raise/disable the limit for this generated-looking contract.
- [ ] `2026-08-18T00:42:30Z` — `codex` — Running the repository's expected Graphify-first codebase lookup creates a large untracked `graphify-out/` tree when no cached graph exists, obscuring the actual feature diff. Add `graphify-out/` to `.gitignore` or document a required external output path for generated graph artifacts.
- [ ] `2026-08-17T20:24:00Z` — `codex` — The full Vitest suite can time out otherwise-fast setup tests at the global 5-second limit under concurrent local load (`src/server/lib/dataforseo/client.test.ts` non-hosted billing and `src/server/mcp/oauth-provider.test.ts` provider construction both did so while 1,395 tests passed). Give integration-heavy setup tests an evidence-based per-test timeout or reduce suite worker contention so a busy development machine does not create false failures.
- [ ] `2026-08-17T20:17:00Z` — `codex` — `pnpm db:generate:d1` needs a TTY when Drizzle asks whether similarly shaped tables are renames, but in a non-interactive shell it prints `Interactive prompts require a TTY` and still exits with status 0. The generation script should fail nonzero or document/provide a deterministic non-interactive choice so CI and agents cannot mistake an ungenerated migration for success.
- [ ] `2026-08-17T11:30:41Z` — `codex` — `node scripts/import-semrush-rank-history.mjs --help` fails with the misleading error `--help requires a value` because the importer has no help-mode branch. Add normal `--help` output that documents the required database, archive, mapping, audit, and apply flags.
- [ ] `2026-08-16T22:39:11Z` — `codex` — Copying self-host deployment data from a macOS SMB mount with `cp -a` emits an `Operation not permitted` warning for every attempted `chflags`, even though file contents copy successfully and the database passes integrity checks. Document a quieter SMB-safe backup command that preserves the metadata OpenSEO actually needs without attempting unsupported BSD flags.
- [ ] `2026-08-16T22:38:32Z` — `codex` — The repository commits `src/routeTree.gen.ts` but exposes no standalone route-generation script (`pnpm exec tsr generate` is unavailable), so deleting a route leaves stale generated imports until a Vite build happens to refresh them. Add a documented `routes:generate` script backed by the configured TanStack Router plugin.
- [ ] `2026-08-16T22:30:24Z` — `codex` — `pnpm db:generate` completes D1 generation and then fails PostgreSQL generation in non-TTY/CI shells when Drizzle detects possible table renames, with no repository-documented deterministic answer path. Document the required TTY flow or add a repo wrapper that records explicit create-versus-rename choices.
- [ ] `2026-08-16T21:58:25Z` — `codex` — A self-hosted image with precompiled `dist/` and a matching build fingerprint still fails on a fresh volume because Vite preview expects `.wrangler/deploy/config.json`, which only the skipped build creates. Treat missing deployment metadata as a rebuild condition or package the metadata with supported prebuilt images.
- [ ] `2026-08-16T21:41:58Z` — `codex` — In the fork checkout, plain `gh pr create` resolves the repository as the `upstream` remote (`every-app/open-seo`) even after the branch is pushed to and tracks `origin` (`customadesign/open-seo`), producing misleading “no commits/head ref” errors. Fork PR commands need an explicit `--repo customadesign/open-seo`, or the checkout should define/document `gh repo set-default`.
- [ ] `2026-08-16T21:16:19Z` — `codex` — Root scripts such as `pnpm db:generate` delegate to `npm run`, which emits repeated “Unknown env config” warnings for pnpm settings (`minimum-release-age`, `verify-deps-before-run`, registry/config keys). The commands still succeed, but the warning wall obscures useful migration output; invoke the underlying commands through pnpm or sanitize forwarded npm config.
- [ ] `2026-08-05T20:59:09Z` — `codex` — The documented `pnpm seed:rank-tracking` command fails before opening local D1 because `scripts/seed-rank-tracking.ts` imports the provider-aware `src/db/schema` barrel and plain `tsx` cannot load the resulting `cloudflare:workers` URL. Keep the seed script on dialect-local schema imports or run it through a Workers-compatible execution path. (Workaround: seed via raw SQL with `wrangler d1 execute DB --local`.)
- [ ] `2026-08-01T16:28:36Z` — `claude` — web's pinned wrangler 4.71.0 fails `kv namespace create` with a bare "Authentication error [code: 10000]" even though the OAuth token has workers_kv write scope; wrangler@4.118.0 succeeds with identical auth. Fix: bump wrangler in web/package.json.
- [ ] `2026-07-20T20:08:28Z` — `claude` — In a fresh git worktree, `oxlint --type-aware` crashes with `Cannot find module '@oxlint/binding-darwin-arm64'` — the platform-specific optional dep is missing from the worktree's node_modules while tsc/prettier work fine, and plain `pnpm install` reports up-to-date without restoring it; `pnpm install --force` (~22s) fixes it. Worth making the worktree-setup hook (or a documented step) run the forced install so lint doesn't die on fresh worktrees.
- [ ] `2026-07-19T04:06:52Z` — `codex` — `pnpm --dir web build` fails with `vite: command not found` when `web/node_modules` is absent, despite the root toolchain being installed. Document or enforce the package-local install required before validating the `web/` subpackage.
- [ ] `2026-07-19T02:55:56Z` — `claude` — Adding a docs folder under `web/content/docs` whose `meta.json` lists an `[Overview](...)` link renders a duplicated, double-highlighted sidebar entry, because the folder-index strip in `web/src/lib/source.ts` (`transformPageTree.folder`) is a per-folder-name allowlist. Derive it from the meta convention (or strip the index for all folders) so new sections don't need a hidden source.ts edit.
- [ ] `2026-07-14T01:28:30Z` — `claude` — Regenerating the lockfile (adding or moving a dep) makes `pnpm install` re-run the `minimumReleaseAge` gate on transitive peers already pinned at that exact version (`mysql2`, `sql-escaper`, `@aws-sdk/credential-providers`), failing the install even though nothing about them changed. `pnpm install --config.minimumReleaseAge=0` — then confirm the lockfile diff stays version-neutral — unblocks it; worth documenting that regen step so the gate doesn't re-block already-pinned versions.
- [ ] `2026-07-10T21:28:46Z` — `codex` — `pnpm --dir badseo run typecheck` works through the root toolchain but `pnpm --dir badseo run build` can't find Vite because `badseo/node_modules` is absent. Document or enforce the package-local install before validating the `badseo/` subpackage.
- [ ] `2026-07-10T21:32:10Z` — `codex` — Formatting the `badseo/` workspace with `pnpm exec prettier` fails because Prettier is only available from the repository root. Document the root-only formatter command or expose a workspace-local formatting script.
- [ ] `2026-08-18T11:56:00Z` — `claude` — Regenerating `src/routeTree.gen.ts` by calling `@tanstack/router-generator` directly (the workaround for the missing generate script) silently omits the trailing `declare module "@tanstack/react-start"` Register block that the Start plugin appends, which drops typed router inference and surfaces as unrelated `implicitly has an 'any' type` errors on `navigate({ search: (prev) => ... })` call sites. A `routes:generate` script driving the configured plugin would avoid the hand-repair.

## Resolved

Move fixed entries here, mark them checked, and append the resolving date or commit.

- [x] `2026-08-16T21:47:09Z` — `codex` — A fresh self-hosted Docker volume stalled at Wrangler's interactive migration prompt. Resolved 2026-08-16 by setting `CI=true` for the entrypoint migration command and verifying unattended migrations against both clean and existing-volume copies.
- [x] `2026-08-16T21:58:25Z` — `codex` — A self-hosted image with precompiled `dist/` and a matching build fingerprint still failed on a fresh volume because Vite preview expects `.wrangler/deploy/config.json`, which only the skipped build creates. Resolved 2026-08-18 by making missing Wrangler deployment metadata a rebuild condition.

## badseo harness vs `wrangler dev`: sitemap emits badseo.dev locs locally

`badseo/scripts/run-audit.ts` against a local `wrangler dev --port 8787` fails 4
sitemap-dependent checks (orphan page, 500, 403, duplicate-content) with
NOT CRAWLED: wrangler dev adopts the `badseo.dev` custom-domain route as the
host the worker sees, so `/sitemap.xml` emits `http://badseo.dev/...` locs that
the crawler's same-origin filter drops. Run it as
`wrangler dev --port 8787 --local-upstream "localhost:8787"` (after
`vite build`). Also: `pnpm --filter badseo audit` fails with
"Unknown option: 'recursive'" from the repo root — badseo is its own pnpm
workspace, not a root workspace member; use `npx tsx badseo/scripts/run-audit.ts`.
