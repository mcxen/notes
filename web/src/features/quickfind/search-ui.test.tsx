// @vitest-environment happy-dom
import "fake-indexeddb/auto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { App } from "../../app/App";
import { UiProvider } from "../../app/ui-context";
import { WorkspaceProvider } from "../../app/workspace-context";
import { createBlock, newPage } from "../../core/block-tree";
import { emptyWorkspace } from "../../core/workspace-state";
import { setLanguage } from "../../i18n";
import { pageRecords, PERSONAL, recordValue } from "../../platform/records";
import { committed, database } from "../../platform/storage";
import { clearReveal } from "./reveal";

const stamp = { now: "2026-12-23T00:00:00Z", author: "test" };
const makePage = (id: string, title: string, parentId: string | null = null) =>
  ({ ...newPage(id, "document", parentId, stamp, id + "-intro"), title });
const body = (id: string, text: string, parent_id: string | null, order: number) =>
  createBlock(id, "text", { parent_id, order, content: [{ text }] });

async function seed() {
  const state = emptyWorkspace();
  const start = makePage("start", "首页");
  const page = makePage("research", "材料实验");
  page.block_tree = { by_id: {
    top: body("top", "实验目录 协同记录", null, 1024),
    fold: createBlock("fold", "toggle", {
      order: 2048, collapsed: true, content: [{ text: "折叠目录" }],
    }),
    nested: createBlock("nested", "toggle", {
      parent_id: "fold", collapsed: true, content: [{ text: "折叠子目录" }],
    }),
    target: body("target", "纳米氧化锌", "nested", 1024),
    foreign: body("foreign", "İxneedleStop", null, 3072),
    grid: createBlock("grid", "table", {
      order: 4096, table: {
        columns: [{ id: "first" }, { id: "second" }],
        rows: {
          row: { order: 1024, cells: {
            first: [{ text: "蓝宝石 蓝宝石" }],
            second: [{ text: "蓝宝石" }],
          } },
        },
      },
    }),
  } };
  const trash = { ...makePage("trash", "废纸篓父页"), archived: true };
  const child = makePage("trash-child", "旧行程东京", "trash");
  state.pages = Object.fromEntries([start, page, trash, child].map((p) => [p.id, p]));
  state.roots = [start.id, page.id, trash.id];
  const db = await database();
  const tx = db.transaction("records", "readwrite");
  const done = committed(tx);
  const records = tx.objectStore("records");
  records.clear();
  for (const pageId of Object.keys(state.pages)) {
    for (const ref of pageRecords(state, pageId)) {
      records.put({ scope: PERSONAL, ...ref, value: recordValue(state, ref) });
    }
  }
  const roots = { collection: "workspace_settings", id: "roots" } as const;
  records.put({ scope: PERSONAL, ...roots, value: recordValue(state, roots) });
  await done;
}

function element<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw Error("Missing element: " + selector);
  return found;
}
const results = () => [...document.querySelectorAll(".quickfind [role=option] .menu__label")]
  .map((el) => el.textContent);
const title = () => element(".doc__title").textContent;
const cells = () => [...document.querySelectorAll(".stbl__table .stbl__text")].map((el) => el.textContent);
const status = () => element(".findbar__status").textContent;
const marks = () => [...document.querySelectorAll(".quickfind mark")].map((el) => el.textContent);
const quickInput = () => element<HTMLInputElement>(".quickfind input");
const findInput = () => element<HTMLInputElement>(".findbar input");
const click = (selector: string) => act(() => { element(selector).click(); });
function key(key: string, code: string, target: EventTarget = window, metaKey = false) {
  act(() => { target.dispatchEvent(new KeyboardEvent("keydown", { key, code, metaKey, bubbles: true, cancelable: true })); });
}
function type(input: HTMLInputElement, value: string) {
  act(() => {
    // Native assignment bypasses React's value tracker; dispatch the actual input event.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const eventually = (assertion: () => void) => vi.waitFor(async () => {
  await act(async () => {});
  assertion();
}, { timeout: 2000, interval: 20 });

let mount: HTMLElement;
let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLanguage("en");
  window.history.replaceState(null, "", "/");
  clearReveal();
  await seed();
  mount = document.createElement("div");
  document.body.append(mount);
  root = createRoot(mount);
  await act(async () => { root.render(<WorkspaceProvider><UiProvider><App /></UiProvider></WorkspaceProvider>); });
  await eventually(() => expect(title()).toBe("首页"));
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  mount.remove();
  clearReveal();
  vi.unstubAllGlobals();
});

async function search(query: string, sidebar = false) {
  if (sidebar) click('[aria-label="Search"]');
  else key("k", "KeyK", window, true);
  await eventually(() => expect(quickInput().value).toBe(""));
  type(quickInput(), query);
}
async function enterHit(query: string) {
  await search(query, true);
  expect(results()).toEqual(["材料实验"]);
  key("Enter", "Enter", quickInput());
  await eventually(() => {
    expect(title()).toBe("材料实验");
    expect(document.querySelector(".quickfind")).toBeNull();
  });
}

it("searches the title and body together using the sidebar search", async () => {
  await enterHit("材料实验 协同记录");
});

it("finds and reveals a Chinese match hidden under two folded toggles", async () => {
  await enterHit("纳米氧化锌");
  await eventually(() => {
    expect(element('[data-block-id="target"]').textContent).toContain("纳米氧化锌");
    expect(element('[data-block-id="target"]').classList.contains("is-found")).toBe(true);
  });
});

it("excludes descendants of trashed pages from recent results and query results", async () => {
  await search("");
  expect(results()).toEqual(expect.arrayContaining(["材料实验", "首页"]));
  expect(results()).not.toContain("旧行程东京");
  type(quickInput(), "旧行程东京");
  expect(results()).toEqual([]);
});

it("highlights the matching text at original Unicode offsets", async () => {
  await search("needle");
  expect(results()).toEqual(["材料实验"]);
  expect(marks()).toEqual(["needle"]);
});

it("finds and navigates table words, replaces all cells, and undoes the edit once", async () => {
  await enterHit("材料实验");
  expect(cells()).toEqual(["蓝宝石 蓝宝石", "蓝宝石"]);
  key("f", "KeyF", window, true);
  await eventually(() => expect(findInput().value).toBe(""));
  type(findInput(), "蓝宝石");
  expect(status()).toBe("1 of 3");
  click('.findbar [aria-label="Next match"]');
  expect(status()).toBe("2 of 3");
  click('.findbar [aria-label="Next match"]');
  expect(status()).toBe("3 of 3");
  click('.findbar [aria-label="Show replace"]');
  type(element<HTMLInputElement>('.findbar [aria-label="Replace with"]'), "红宝石");
  click('.findbar [aria-label="Replace all"]');
  await eventually(() => {
    expect(status()).toBe("No results");
    expect(cells()).toEqual(["红宝石 红宝石", "红宝石"]);
  });
  click('.findbar [aria-label="Close"]');
  await eventually(() => expect(document.querySelector(".findbar")).toBeNull());
  act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
  key("z", "KeyZ", window, true);
  await eventually(() => expect(cells()).toEqual(["蓝宝石 蓝宝石", "蓝宝石"]));
});
