# VisualMania v4 security review in progress

Started 2026-12-13 on v4-release from 1f38208. See [baseline](./V4_BASELINE.md) for measurements and the pre-publication checklist. This is a partial review. None of these findings establishes an escape from the interpreter.

| ID | Severity | File and line | Risk | Status | Verification |
| --- | --- | --- | --- | --- | --- |
| VM01 | Medium | public/sw.js:37 | Activation deleted unrelated caches on shared institutional origins. | Fixed for scoped caches. Legacy unscoped caches are left untouched because ownership is ambiguous. | Simulated activation with sibling caches in sandboxIntegrity.test.ts |
| VM02 | Medium | public/sw.js:10,50 | Unrelated requests, redirects and partial responses could enter offline storage. | Restricted caching to the shell and local assets. Check response status, URL, type and cache directives. | Simulated install and fetch including missing sandbox, redirect, partial, HTML fallback and no-store responses |
| VM03 | Low | src/types/traceZram.ts:69,311 | Damaged internal compressed pages could allocate excess memory or overwrite unrelated steps. | Enforce original byte length and validate step and keyframe metadata before restoration. | Short and oversized streams, successful retry and round trips in reliability.test.ts and workbench.test.ts |
| VM04 | Low | public/py-sandbox.html:251 | Initial channel relied on the parent reference and deployment headers for trust. | Also require the document host origin and one transferred port. | Real Chrome round trip with opaque iframe, Python, NumPy, Pandas and corrupt wheel rejection. Simulated invalid sources, origins, port counts and repeated initialization rejected. |
| VM05 | Low | 1f38208 CHANGELOG.md:44 and combined_00.txt | Local paths and generated files in checkout. | Removed in eb1ffc2. History retained. | Pattern scan of 727 reachable Git blobs through eb1ffc2 found paths and email-like text. No confirmed credentials. Commit metadata and external refs need separate review. |

The registry returned zero advisories for npm audit. The CI workflow uses read-only contents and push/pull_request events. The baseline uses Node's built-in runner via tsx.

## Verification checkpoint

TypeScript, 148 Node tests (zero skipped), 15 Python tests and native checks including 80 OIE exercises passed. Both production builds passed verifyBuildDist with four workers each. Standard measured 25,144,835 bytes and OIE 1,999,649 bytes. No production deployment.

## Resume phase 1

Follow-up VM06 (low): watchEval.ts:155,443,508 and oieLogicEval.ts:37,43,55 now check own bindings and limit watch length. Typecheck and 60 focused tests passed. Repeat full checks and both builds after this follow-up.

1. Finish the message schema, asset preparation and Python lifecycle review.
2. Complete line-by-line evaluation of watchEval.ts and oieLogicEval.ts. Check interpreter budgets, worker cancellation and stdout limits in both languages.
3. Finish shared URL limits, SVG and HTML export handling, CSP and hosting review. Verify the service worker in a production browser under a subpath.
4. Recheck all suites and both builds after changes. Report the phase 1 checkpoint before starting UX work. Phases 2 through 6 remain open.
