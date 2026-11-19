# AI Visibility workflow startup failure

Branch: `marketingcad/aivis-start`, based on `052dfea` (`main`). No production writes or paid provider calls.

## Root cause and fix

The manual server function sends its whole TanStack middleware `context` as `billingCustomer`. TanStack's `safeObjectMerge()` constructs that context with `Object.create(null)`. workerd's workflow RPC rejects that object, before workflow initialization, with:

```text
DataCloneError: Could not serialize object of type "Object". This type does not support serialization.
```

A minimal plain billing object successfully started a workflow; the actual server-function request for the reported AOK config reproduced the error and persisted the original generic failure with 21 observations. Node's `structuredClone()` accepts a null-prototype object, so a Node clone-only test would miss this runtime boundary.

`beginAiVisibilityRun()` now constructs a plain billing object containing only `userId`, `userEmail`, `organizationId`, and optional `projectId`. Startup errors now persist `Failed to start AI visibility workflow: <sanitized message>` and log the same cause with the run ID. URL/authorization/credential patterns are redacted; messages are bounded and flattened. Existing cleanup and rethrow behavior remains.

## Files changed

- `src/server/features/ai-visibility/services/aiVisibilityRunGuards.ts`: plain workflow billing payload and sanitized startup diagnostics.
- `src/server/features/ai-visibility/services/aiVisibilityRunGuards.test.ts`: null-prototype context regression, stored/logged underlying cause, credential redaction.
- `HANDOFF.md`: this handoff.

## Local reproduction

All data and logs are inside this worktree. The production source was only copied, never opened for writes. No NAS SSH, Docker commands, migrations, or environment changes were performed.

1. Copy `/Volumes/docker/open-seo/data/state/v3/d1/miniflare-D1DatabaseObject/8776b4b8f1ef4325faa1c4edcc1d76726313abcd813c380a6b567bfe699b1f34.sqlite` to the same relative path under this worktree's `.wrangler/state/v3/d1/`. If the source has active `-wal`/`-shm` files, copy those too; this reproduction's source had neither active sidecar.
2. Create a local ignored `.dev.vars` with `AUTH_MODE=local_noauth`, `SINGLE_TENANT=true`, and a dummy `DATAFORSEO_API_KEY=mock-not-a-real-key`. No real credentials are needed. Local delegated auth accesses AOK's existing `shared-workspace`; the serialization failure is independent of auth mode.
3. Temporarily stub `runAiVisibilityCollection()` in `src/server/workflows/aiVisibilityPaths.ts` to return its initial zero-valued `stats` immediately before any provider work. This is a reproduction-only edit and must never ship.
4. Run `VITE_SHOW_DEVTOOLS=false pnpm exec vite build`, then `VITE_SHOW_DEVTOOLS=false X_LOCAL_EXPLORER=false pnpm exec vite preview --host 127.0.0.1 --port 4317`. This uses persisted Miniflare state, as the Docker `vite preview` entrypoint does. Do not run `pnpm preview` or the entrypoint: the former rebuilds and the latter applies migrations.
5. Serialize `{data: {projectId: "d75cfa5a-b757-431e-bed4-7da0daeb8680", configId: "7cea9555-6893-42ae-8a11-a1527828bc0a", maxCostCredits: 455}}` with Seroval `toJSONAsync()` into `.logs/aivis/request.json`. The installed import used was `./node_modules/.pnpm/seroval@1.5.6/node_modules/seroval/dist/esm/production/index.mjs`.
6. POST that file to `http://127.0.0.1:4317/_serverFn/3c59ce754fd791e60bd9872087951ef606e3ddae7dc62be419e492deead5b18c`, with `Content-Type: application/json`, `Origin: http://127.0.0.1:4317`, and `x-tsr-serverFn: true`. If a future build changes the function ID, find `triggerAiVisibilityRun` in `dist/server/assets/ai-visibility-*.js`.
7. Before the fix, the response serializes `INTERNAL_ERROR`; `.logs/aivis/preview-before.log` records the exact DataCloneError above. The copied D1 contains a new failed 21-observation run with the generic error. After the fix, the same request enqueued and completed run `176b834b-d316-48c9-81c9-318f834bb4dc` with 21 planned observations, zero mocked observations, $0 cost, and no error. Evidence: `.logs/aivis/serverfn-fixed.json` and `.logs/aivis/preview-fixed.log`.
8. Restore the collector before committing or shipping. The built mock bundle was moved to `.logs/aivis/dist-repro/` after verification, so a fresh build is required before serving or shipping this checkout. The dummy root `.dev.vars` was also moved to `.logs/aivis/dev.vars-repro`; no reproduction environment file is left in the build context. No repro endpoint is required; an initial minimal-payload diagnostic endpoint was removed before the fixed preview build.

## Validation

- Failing tests observed before implementation: 2 tests failed (billing object's prototype, and missing underlying error). Logs: `.logs/aivis/test-root-red.log`; initial diagnostic-only failure: `.logs/aivis/test-red.log`.
- Focused tests after implementation: 3 passed (`.logs/aivis/test-green.log`).
- Persisted-state `vite preview` before/after: the same real server-function request failed before and completed after the fix. All three configured providers (`chatgpt_search`, `gemini`, `google_ai_mode`) passed through startup. Collection was stubbed; source stub and initial diagnostic endpoint are removed from the final diff.
- Initial full test run: 224 files passed, 3 failed; 1,878 tests passed, 6 failed. Five failures were timeouts in OAuth/DataForSEO tests while checks and the build competed for resources; the sixth was an OAuth JSON parse failure. The two-worker full rerun completed with 225 files / 1,882 tests passing and two unrelated 5-second import-time timeout failures (`oauth-provider.test.ts` and `dataforseo/client.test.ts`), `.logs/aivis/tests-final.log`.
- Isolated retry after the other checks finished: both timeout files plus the new regression file passed, 3 files / 28 tests, with default timeouts and one worker (`.logs/aivis/tests-isolated.log`). Every test case passed across the full run and isolated retry; a single entirely green full-suite invocation was not obtained.
- Final source `pnpm types:check`: passed (exit 0), `.logs/aivis/types-final.log`. The initial typecheck caught an error in temporary unreachable collector code; restoring that source removed it.
- Changed-file type-aware lint: zero warnings/errors (`.logs/aivis/lint-changed.log`). Final `pnpm lint`: 11 pre-existing errors, all in files verified unchanged from `HEAD`/base (`.logs/aivis/lint-final.log`). Seven initial test typing errors introduced here were fixed. Existing violations include rank-tracking UI complexity/type assertions and auth/runtime environment assertions; this branch does not change them.

## Related evidence and limits

The copy contains 2,770 completed rank-check runs, five failed rank-check runs with the historical `AUTUMN_SECRET_KEY` message, and one completed report run. Workflow bindings are not universally unable to start. The single-tenant billing bypass is present in `assertUsageCreditsCover()` and was not changed. Other workflow guards also pass billing context directly and merit a separate check of manual triggers; this branch is scoped to AI Visibility.

Paid task posting, polling, and actual LLM results were deliberately not tested. The provider collector is mocked for runtime verification. Production deployment and a paid end-to-end run remain for the supervisor.

## Deployment and documentation

Only a rebuilt image is required. No migration, NAS environment change, or persisted state reset is required. Previously failed runs stay failed; the user can start a fresh approved estimate after deployment. Do not merge or push `main` from this branch.

Obsidian project area: `/Users/harrymurphy/.claude/projects/-Users-harrymurphy/memory/Docs/Projects/Products/OpenSEO`. This worktree's handoff is exposed there with a link under `_Working/2026-11-19 Briefs/`.
