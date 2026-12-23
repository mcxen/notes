# Long-document editor checks

These checks use generated local notes, not an existing notebook. They exercise the production web UI (including real IndexedDB) and the desktop Go vault separately. They do not measure native WebView frame rate, GPU usage or physical input devices.

## What changed

- Ordinary edits within the same owning page write the changed block and metadata directly. Moving, cutting, creating and deleting blocks, including nested pages, retain the structural transaction path.
- Local IndexedDB writers use the value returned from the committed transaction instead of reloading the vault. Peers, other tabs and backup restoration still refresh; desktop writes use the existing ordered, atomic format.
- Repeated page links share backlink counts per immutable index. Unchanged collapsed link rows retain their props.
- Each real edit host, labelled margin button and table cell stays mounted. The editor delegates margin hints and draws the plus/grip with CSS instead of allocating thousands of SVG trees and closed tooltip instances.
- For large pages ordinary root paragraphs isolate **layout only**. In Chromium, skipping offscreen content with `content-visibility:auto` removed faraway text fields or their contents from the accessibility tree, so this build deliberately does **not** use that technique, hidden replicas or virtual spacers.
- Tables consume the width supplied by ResizeObserver; passive tables do not synchronously measure every row for invisible grips. Selection, moving and hover obtain row geometry when needed. The sidebar only measures its settings menu anchor on open and reveals an out-of-view selected row after layout.
- A native click places the caret without the editor manually hit-testing or toggling every row's selection styles. The editor bridges a drag only when it crosses editable hosts; ordinary single-paragraph selection does not enumerate other paragraphs.
- A broad Find query builds a paint-local lookup keyed by block/row/column IDs instead of querying the entire editor once per match. An editor does not borrow its embedded child editor's fields. When no collaborator has a visible selection, no remote-caret observers or position reads are needed.

## Reproduce

Use the project's Node version (24+) and locked dependencies. In each worktree's `web` directory:

```sh
npm ci
npm test
npm run build
VITE_NOTES_LONG_BENCH=1 npx vitest run src/features/editor/long-page.perf.test.ts --disableConsoleIntercept --maxWorkers=1
```

Copy the contents of the base revision's `web/dist/` into an empty comparison directory's `base/`, and the patched `web/dist/` into its `fixed/`. If using the first local performance candidate, build it against the same base (`2685d449`) and put its output in `candidate/`. The browser test requires Python Playwright and a local Chromium executable. It binds a loopback-only server, blocks external requests and uses a new browser context per measurement.

```sh
python web/long-page-browser-bench.py /path/to/comparison /path/to/chromium 100 1000 5000 --builds base fixed --check-editor
# Include --builds base candidate fixed for a three-way comparison.
go test ./internal/vault -bench BenchmarkLongPageSave -benchtime=5x
```

The UI fixture contains marked Chinese text, many references to one page, tables and local PNGs. Opening is measured from navigation until the last row is attached and two animation-frame opportunities have passed. The next measurement is the median of six characters typed one at a time, waiting for each character's committed value in IndexedDB and two more animation-frame opportunities. Long tasks are recorded separately before and after the opening marker: the latter includes focusing the field, editing and saving. There is no artificial CPU throttling. Timings depend on host load; DOM counts, model contents and UI assertions are more repeatable.

The editor interaction check also covers an offscreen textbox and its value in the Chromium accessibility tree, browser-driven Chinese composition, physical-pointer simulation across editing hosts, rich copy/cut, copying across distant rows, undo/redo, a folded distant match, many highlights, a local image, table controls and a viewport resize. The main timing script checks two real tabs and a reload on its 100-block patched run. These checks are not a screen-reader listening test or a native desktop IME test.

The Go benchmark edits one line, forces the normal atomic page-file flush, then reopens the temporary vault and compares all records outside the timed section. A serial writer is intentional; worker threads cannot draw DOM or preserve write order for free. Extreme pages can still incur perceptible main-thread tasks, especially with many complex media/table blocks in view.
