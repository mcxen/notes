// @vitest-environment happy-dom
import { expect, it, vi } from "vitest";
import { findFieldsWithin } from "./selection";

it("indexes many highlights in one read, respecting mounted editors and table cells", () => {
  const root = document.createElement("div");
  root.className = "blocks";
  root.innerHTML = `<div data-block-id="p"><p class="block__editable">top</p></div>
    <div data-block-id="tbl"><table><tbody><tr><td data-row-id='r:1' data-column-id='c 2'><div class="stbl__text">cell</div></td></tr></tbody></table></div>
    <div class="blocks"><div data-block-id="hidden"><p class="block__editable">embedded page</p></div></div>`;
  const scan = vi.spyOn(root, "querySelectorAll");
  const field = findFieldsWithin(root);
  const hit = (blockId: string) => ({ blockId, start: 0, end: 1 });
  for (let i = 0; i < 100; i++) expect(field(hit("p"))?.textContent).toBe("top");
  expect(field(hit("hidden"))).toBeNull();
  expect(field({ ...hit("tbl"), cell: { rowId: "r:1", columnId: "c 2" } })?.textContent).toBe("cell");
  expect(scan).toHaveBeenCalledTimes(1);
});
