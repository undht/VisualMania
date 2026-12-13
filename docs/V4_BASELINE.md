# VisualMania v4 baseline

Measured on Windows on 2026-12-13 from `origin/main` at `1f38208` with existing dependencies and a local contributor guide override. The Git tree measurement uses committed blob sizes, excluding line-ending conversions, ignored files and local edits.

| Metric | Before cleanup |
| --- | ---: |
| Tracked files | 197 |
| Git tree | 96,933,520 bytes |
| Local Git metadata and objects | 41,181,163 bytes |
| Standard dist | 25,144,518 bytes |
| OIE dist | 1,999,561 bytes |

Both Wrangler configurations publish the same dist directory under separate Worker names. Measure and verify each edition immediately after its build.

| Check | Result |
| --- | --- |
| TypeScript | Passed |
| Node test runner via tsx | 144 passed, 1 browser test skipped, 0 failed |
| Python unittest | 15 passed |
| Native C++ | Passed, including 80 OIE exercises |
| Standard and OIE production builds | Both passed, each verified against four worker header rules |

The initial inventory scanned all tracked files. A static import review found no clear removal candidates. The native OIE suite uses caseInputs.ts, TypeScript uses vite-env.d.ts and prepare-python.mjs copies Pyodide assets. Runtime behavior still needs scenario tests.

The 94,371,840-byte combined_00.txt included compiled assets, local paths, email-like strings and dependency binaries. Apparent key prefixes occurred inside longer binary strings. No credential was confirmed by this check. The existing combined*.txt rule already covers this file. The 36,595,843-byte node:fs artifact was already absent from HEAD.

The original README omitted the license. Its new wording reflects [PolyForm Noncommercial](../LICENSE). The noncommercial restriction conflicts with section 6 of the [Open Source Definition](https://opensource.org/osd).

## Before making the repository public

Review all refs and rotate any confirmed exposed credentials first. Coordinate with contributors and back up the repository. Only after explicit authorization, in a fresh mirror with git-filter-repo installed, use `git filter-repo --invert-paths --path combined_00.txt --path 'node:fs'`. Verify rewritten refs and review any additional sensitive history separately. This cleanup has not rewritten history.
