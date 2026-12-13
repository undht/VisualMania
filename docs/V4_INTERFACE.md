# Team A handoff

Branch `v4-interface` started at `146e2ff`. Keep `v4-release` as the shared base until the two branches are integrated. The security checkpoint is `ec59e82`. See [security review](./SECURITY_AUDIT_V4.md) for limitations.

## Phase 2 checkpoint

Standard uses the existing leftPanePct setting for editor width (default 40%). The canvas receives the remaining width. Standard shows input and output below the editor. Variables and watches open below the canvas. OIE keeps its original lesson layout and drawer. Both editions use StructureTable. The view reads the current value pool and supports chunked arrays without flattening full matrices.

The inspector pin still means pin in the inspector. Connecting a structure to the canvas requires Team B's stable scope-aware IDs and selection contract. Keep those actions distinct. Do not fork the focus logic in the inspector. The code for generating a prediction prompt lives in src/analysis/predictionPrompt.ts. The store can decide whether to pause without loading the dialog.

## Next steps

1. Finish phase 2. Verify keyboard navigation and narrow-screen layout, review error text and defaults, then refine playback controls. Check the light theme and English copy. Keep the team's visualizer controls in sync with the new layout.
2. Coordinate scope-aware canvas pins, cross-highlighting and step snapshots with Team B. Test random jumps across ZRAM page boundaries before merging. Review DataFrame and NumPy lenses on the interface branch.
3. Run the full visual scenario suite after integration. The current local smoke script is .qa-visual/check.mts (ignored). It uses Playwright Core with installed Chrome on a production preview under /course/. It checks offline reload, page width at 1280×720, 1440×900 and 1920×1080, the More menu, limits, history, a 10-element vector, row and column paging on a 30×28 matrix, a two-slide export and OIE Escape handling. This is separate from the final visual review.
4. Repeat CI checks, review deployment controls, and finish the public release checklist. No production deployment is part of this checkpoint.
