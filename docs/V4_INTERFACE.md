# VisualMania 4.0 interface

Standard places the editor and I/O on the left (40% by default) and the visualization and inspector on the right. OIE retains its lesson panel and drawer. Both editions use the shared step store and paged inspector tables.

## Selection and playback

- Select a visible structure by name in Variables or in the tray. Auto releases the manual selection. An inspector pin keeps a row in the inspector. A tray pin keeps a view on the canvas.
- WorkbenchSelection shares the current selection, lens preferences and hover context. Trace changes reset these preferences. Step changes clear hover. Current descriptors resolve through the same candidate extractor when maximized.
- Array and DP cell highlights use the structure ID and exact indices. The inspector binds visible top-frame and global names. Nested fields remain selectable in the structure tray. See [engine integration](./V4_INTEGRATION_B.md).
- Compressed jumps prepare the new step before publication and retain its predecessor across a page boundary. An older asynchronous jump cannot overwrite a newer selection.
- NumPy and Pandas schemas distinguish full shape from sample counts.

## Release checks

Production previews in Chrome covered initial layout, the original Javi SparseTable query, recursive/lazy/iterative segment trees, memoized recursion and backtracking, Dijkstra, knapsack, sliding window, Pandas, NumPy, inspector pagination, syntax and loop errors, and the OIE lesson and practice judge. The local judge does not verify acceptance on an external contest site.

Run the commands in [README](../README.md) for both builds. Browser captures and local automation in .qa-visual are ignored. See [security review](./SECURITY_AUDIT_V4.md) for limitations.
