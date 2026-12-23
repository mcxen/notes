// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "../../app/App";
import { UiProvider } from "../../app/ui-context";
import { useWorkspace, WorkspaceProvider, type WorkspaceContextValue } from "../../app/workspace-context";
import { createBlock, newPage } from "../../core/block-tree";
import { TABLE_BYTE_BUDGET } from "../../core/simple-table";
import { emptyWorkspace } from "../../core/workspace-state";
import { setLanguage } from "../../i18n";
import { pageRecords, PERSONAL, recordValue } from "../../platform/records";
import { committed, database } from "../../platform/storage";

let root: Root;
let mount: HTMLElement;
let selectPage: (id: string) => void;
let workspace: WorkspaceContextValue;

function WithSelection() {
  workspace = useWorkspace();
  selectPage = workspace.selectPage;
  return <App />;
}

function element<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw Error("Missing element: " + selector);
  return found;
}

const status = () => element(".findbar__status").textContent;
const click = (selector: string) => act(() => element(selector).click());
const input = () => element<HTMLInputElement>(".findbar input");
const cells = () => Array.from(document.querySelectorAll(".stbl__text"), (el) => el.textContent);
function type(field: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const eventually = (assertion: () => void) => vi.waitFor(async () => {
  await act(async () => {});
  assertion();
}, { timeout: 2000, interval: 20 });

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLanguage("en");
  window.history.replaceState(null, "", "/");
  const state = emptyWorkspace();
  const stamp = { now: "2026-12-23T00:00:00Z", author: "test" };
  const page = { ...newPage("note", "document", null, stamp, "unused"), title: "Materials" };
  const table = createBlock("grid", "table", {
    order: 1024, table: {
      columns: [{ id: "first" }, { id: "second" }],
      rows: { row: { order: 1024, cells: {
        first: [{ text: "metal metal" }],
        second: [{ text: "metal" }],
      } } },
    },
  });
  page.block_tree = { by_id: {
    grid: table,
    body: createBlock("body", "text", { order: 2048, content: [{ text: "metal" }] }),
  } };
  const readonly = { ...newPage("archived", "document", null, stamp, "unused"), title: "Archived", archived: true };
  readonly.block_tree = { by_id: { grid: { ...table, id: "grid" } } };
  state.pages = { note: page, archived: readonly };
  state.roots = [page.id, readonly.id];
  const db = await database();
  const tx = db.transaction("records", "readwrite");
  const done = committed(tx);
  const records = tx.objectStore("records");
  records.clear();
  for (const id of Object.keys(state.pages)) {
    for (const ref of pageRecords(state, id)) records.put({ scope: PERSONAL, ...ref, value: recordValue(state, ref) });
  }
  const roots = { collection: "workspace_settings", id: "roots" } as const;
  records.put({ scope: PERSONAL, ...roots, value: recordValue(state, roots) });
  await done;

  mount = document.createElement("div");
  document.body.append(mount);
  root = createRoot(mount);
  await act(async () => { root.render(<WorkspaceProvider><UiProvider><WithSelection /></UiProvider></WorkspaceProvider>); });
  await eventually(() => expect(element(".doc__title").textContent).toBe("Materials"));
});

afterEach(async () => {
  await act(async () => { await workspace.document?.flush(); });
  await act(async () => root.unmount());
  mount.remove();
  vi.unstubAllGlobals();
});

async function openFind(query: string, replace?: string) {
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", {
    key: "f", code: "KeyF", metaKey: true, altKey: replace !== undefined, bubbles: true, cancelable: true,
  })));
  await eventually(() => expect(input().value).toBe(""));
  type(input(), query);
  if (replace !== undefined) type(element<HTMLInputElement>('.findbar [aria-label="Replace with"]'), replace);
}

it("replace one in a cell skips matches introduced by its own replacement", async () => {
  await openFind("metal", "metal-metal");
  expect(status()).toBe("1 of 4");
  click('.findbar [aria-label="Replace"]');
  await eventually(() => {
    expect(cells()).toEqual(["metal-metal metal", "metal"]);
    expect(status()).toBe("3 of 5");
  });
  click('.findbar [aria-label="Replace"]');
  await eventually(() => {
    expect(cells()).toEqual(["metal-metal metal-metal", "metal"]);
    expect(status()).toBe("5 of 6");
  });
});

it("refuses an over-budget table in Replace All without altering cells or surrounding text", async () => {
  await openFind("metal", "x".repeat(TABLE_BYTE_BUDGET));
  expect(status()).toBe("1 of 4");
  click('.findbar [aria-label="Replace all"]');
  await eventually(() => {
    expect(document.body.textContent).toContain("This table is full");
    expect(cells()).toEqual(["metal metal", "metal"]);
    expect(element('[data-block-id="body"] .block__editable').textContent).toBe("metal");
    expect(status()).toBe("1 of 4");
  });
});

it("searches table cells on a read-only page and does not expose replacement", async () => {
  act(() => selectPage("archived"));
  await eventually(() => expect(element(".doc__title").textContent).toBe("Archived"));
  act(() => window.dispatchEvent(new KeyboardEvent("keydown", {
    key: "f", code: "KeyF", metaKey: true, altKey: true, bubbles: true, cancelable: true,
  })));
  await eventually(() => expect(input().value).toBe(""));
  type(input(), "metal");
  expect(status()).toBe("1 of 3");
  expect(document.querySelector('.findbar [aria-label="Show replace"]')).toBeNull();
  expect(document.querySelector('.findbar [aria-label="Replace with"]')).toBeNull();
  click('.findbar [aria-label="Next match"]');
  expect(status()).toBe("2 of 3");
  expect(cells()).toEqual(["metal metal", "metal"]);
});

it("paints the current cell's range and returns selection to that cell when Find closes", async () => {
  const highlights = new Map<string, Range[]>();
  vi.stubGlobal("CSS", Object.assign(Object.create(CSS), { highlights }));
  vi.stubGlobal("Highlight", class extends Array<Range> { add(range: Range) { this.push(range); return this; } });
  {
    await openFind("metal");
    click('.findbar [aria-label="Next match"]');
    click('.findbar [aria-label="Next match"]');
    expect(status()).toBe("3 of 4");
    const current = highlights.get("find-current");
    expect(current).toHaveLength(1);
    expect(current?.[0].toString()).toBe("metal");
    expect(current?.[0].startContainer.parentElement?.closest("td")?.dataset.columnId).toBe("second");
    expect(highlights.get("find-match")).toHaveLength(3);
    click('.findbar [aria-label="Close"]');
    expect(window.getSelection()?.toString()).toBe("metal");
    expect(window.getSelection()?.anchorNode?.parentElement?.closest("td")?.dataset.columnId).toBe("second");
    expect(highlights.has("find-current")).toBe(false);
  }
});
