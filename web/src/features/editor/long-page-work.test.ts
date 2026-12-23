import { expect, it } from "vitest";
import { createBlock, newPage, pageLine } from "../../core/block-tree";
import { emptyWorkspace } from "../../core/workspace-state";
import { recordsOfPath } from "../../platform/records";
import { composeTree, routeTransaction } from "./composite";
import { updateBlockContent } from "./editor-commands";
import { referenceIndex, outsideLinks } from "./mentions";

const stamp = { now: "2026-01-01T00:00:00Z", author: "test" };
const options = { ...stamp, newId() { throw new Error("unexpected creation"); } };
const noScan = () => { throw new Error("unexpected whole-document traversal"); };

it("edits the root and a nested line of a shown page without walking unrelated lines", () => {
  const root = newPage("home", "document", null, stamp, "rootLine");
  const child = newPage("child", "document", "home", stamp, "lifted");
  root.block_tree.by_id.link = pageLine("link", "child", { expanded: true });
  child.block_tree.by_id.nested = createBlock("nested", "text", { parent_id: "lifted" });
  const pages = { home: root, child };
  const composed = composeTree(pages, root, () => true);
  composed.tree = { by_id: new Proxy(composed.tree.by_id, { ownKeys: noScan }) };
  for (const [id, owner, parent] of [["rootLine","home",null],["lifted","child",null],["nested","child","lifted"]] as const) {
    const edit = updateBlockContent(composed.tree, id, [{ text: "修改", marks: { bold: true } }])!;
    const writes = routeTransaction(composed, pages, edit, options);
    expect(writes).toEqual([
      { type: "set", path: ["pages",owner,"block_tree","by_id",id], value: { ...composed.tree.by_id[id], parent_id: parent, content: [{ text:"修改", marks:{bold:true} }] } },
      { type:"set", path:["pages",owner,"updated_at"], value:stamp.now },
      { type:"set", path:["pages",owner,"updated_by"], value:stamp.author },
    ]);
  }
});

it("routes page metadata without enumerating the body, but enumerates it for whole-page writes", () => {
  const state = emptyWorkspace(), p = newPage("p","document",null,stamp,"b");
  state.pages.p = p;
  expect(recordsOfPath(state,["pages","p"])).toHaveLength(2);
  p.block_tree = { by_id: new Proxy(p.block_tree.by_id, { ownKeys:noScan }) };
  expect(recordsOfPath(state,["pages","p","updated_at"])).toEqual([{ collection:"pages", id:"p" }]);
});

it("shares a link list only while the index and home match and deduplicates repeated mentions", () => {
  const a = newPage("a","document",null,stamp,"x"), target = newPage("t","document",null,stamp,"z");
  const linked = pageLine("ln","t"); linked.content = [...linked.content,...linked.content];
  a.block_tree.by_id.ln = linked;
  const pages = { a,t:target }, index = referenceIndex(pages);
  const refs = outsideLinks(index,"t",null);
  expect(refs).toEqual([{pageId:"a",paragraphId:"ln"}]); expect(outsideLinks(index,"t",null)).toBe(refs);
  expect(outsideLinks(index,"t","a")).toEqual([]);
  const updated = { ...a, block_tree: {by_id:{}} };
  expect(outsideLinks(referenceIndex({ ...pages, a:updated }),"t",null)).toEqual([]);
});
