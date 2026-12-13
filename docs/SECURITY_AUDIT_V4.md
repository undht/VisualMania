# VisualMania v4 security review — Team A checkpoint

Started 2026-12-13 on v4-release from 1f38208. See [baseline](./V4_BASELINE.md) for measurements and the pre-publication checklist. This is a partial review. None of these findings establishes an escape from the interpreter.

| ID | Severity | File and line | Risk | Status | Verification |
| --- | --- | --- | --- | --- | --- |
| VM01 | Medium | public/sw.js:37 | Activation deleted unrelated caches on shared institutional origins. | Fixed for scoped caches. Legacy unscoped caches are left untouched because ownership is ambiguous. | Simulated activation with sibling caches in sandboxIntegrity.test.ts |
| VM02 | Medium | public/sw.js:10,50 | Unrelated requests, redirects and partial responses could enter offline storage. | Restricted caching to the shell and local assets. Check response status, URL, type and cache directives. | Simulated install and fetch including missing sandbox, redirect, partial, HTML fallback and no-store responses |
| VM03 | Low | src/types/traceZram.ts:69,311 | Damaged internal compressed pages could allocate excess memory or overwrite unrelated steps. | Enforce original byte length and validate step and keyframe metadata before restoration. | Short and oversized streams, successful retry and round trips in reliability.test.ts and workbench.test.ts |
| VM04 | Low | public/py-sandbox.html:251 | Initial channel relied on the parent reference and deployment headers for trust. | Also require the document host origin and one transferred port. | Real Chrome round trip with opaque iframe, Python, NumPy, Pandas and corrupt wheel rejection. Simulated invalid sources, origins, port counts and repeated initialization rejected. |
| VM05 | Low | 1f38208 CHANGELOG.md:44 and combined_00.txt | Local paths and generated files in checkout. | Removed in eb1ffc2. History retained. | Pattern scan of 727 reachable Git blobs through eb1ffc2 found paths and email-like text. No confirmed credentials. Commit metadata and external refs need separate review. |
| VM06 | Low | watchEval.ts:155,443,508 and oieLogicEval.ts:37,43,55 | Inherited properties could be treated as variables. | Own bindings only. Watch and condition inputs limited to 4,096 characters. | Evaluator tests and static review of both parsers |
| VM07 | Medium | pythonTraceProtocol.ts:14 and py-sandbox.html:208 | Transport assumed parsed results belonged to the current source, input and limits. | Check envelope, output positions, keyframes, request fields and package selection. Reject invalid batches. | Negative message tests, Chrome success, syntax failure, runtime failure and step cap |
| VM08 | Low | prepare-python.mjs:42 | A missing dependency could silently disappear from the build manifest. | Validate lock entries before wheel preparation and refuse download redirects. | Pinned local build, dependency tests and corrupted wheel browser check |
| VM09 | Low | urlShare.ts:17 | Decoded size was checked only after full expansion. | Enforce output length while decoding legacy LZ URI codes. | Legacy Unicode round trips, truncation and 200,001-character input |
| VM10 | Low | exportPresentation.ts:1391 | Inline slide markup shared the presentation document. | Encode diagram as image, escape JSON and restrict document sources. | Export unit test and Chrome two-slide navigation with literal markup in narration |
| VM11 | Low | directives.ts:98 | Inherited directive names were accepted as visualizer types. | Require own entries and exclude reserved option keys. | Directive regression in reliability.test.ts |

The registry returned zero advisories for npm audit. The CI workflow uses read-only contents and push/pull_request events. The baseline uses Node's built-in runner via tsx.

## Verification checkpoint

TypeScript, 152 Node tests (zero skipped), 15 Python tests and native checks including 80 OIE exercises passed. Both production builds passed verifyBuildDist with four workers each. Chrome loaded each build at /course/ and reloaded offline after warming the cache. Local preview does not establish production header behavior.

## Scope and remaining checks

The C++ and fast Python runners terminate workers on timeout or cancellation. Tests simulate the 15-second deadline and check that a fresh worker handles the next run. Trace budgets account for output and retained snapshots. Fast Python caps its recursion setting at 2,000. C++ still depends on host stack limits for deep recursion. Team B should review that boundary alongside engine changes.

The Python iframe checks both channel endpoints and uses local assets. Its timeout depends on the browser scheduling the parent. A trace budget does not cap total browser heap or native library allocations. The response checks cover the transport and step metadata, not every nested Python value. Recheck after merging engine changes.

Shared links remain temporary until the user runs them. The viewer accepts bounded, typed input. SVG labels are escaped by exporters. The HTML deck renders diagrams in image context. Confirm headers, preview build controls, history cleanup and contributor email preferences with the repository owners before public release. Four distinct author email addresses occur in local history. No history was rewritten.
