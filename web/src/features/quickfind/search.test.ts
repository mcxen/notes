import { describe, expect, it } from "vitest";
import { createBlock } from "../../core/block-tree";
import type { NotePage } from "../../core/types";
import { excerptOf, markRanges, queryWords, quickFind } from "./search";

function page(id: string, title: string, lines: string[] = [], options: Partial<NotePage> = {}): NotePage {
  const by_id = Object.fromEntries(lines.map((text, index) => [`${id}_b${index}`, createBlock(`${id}_b${index}`, "text", {
    order: (index + 1) * 1024, content: [{ text }],
  })]));
  return {
    id, title, icon: "", kind: "document", parent_id: null, block_tree: { by_id },
    created_at: "2026-09-21T00:00:00Z", updated_at: `2026-09-2${lines.length}T00:00:00Z`, created_by: "a", updated_by: "a",
    ...options,
  };
}

const pages = (...list: NotePage[]) => Object.fromEntries(list.map((item) => [item.id, item]));

describe("what ⌘K finds", () => {
  it("ranks names that start with the words above names that hold them above lines", () => {
    const all = pages(
      page("a", "Weekly plan", ["nothing here"]),
      page("b", "Plan for the week"),
      page("c", "Groceries", ["a plan for dinner"]),
    );
    expect(quickFind(all, "plan").map((hit) => hit.page.id)).toEqual(["b", "a", "c"]);
  });

  it("needs every word, in the title or in one line, or spread over the page", () => {
    const all = pages(
      page("one", "Trip", ["book the flight to Lisbon", "pack a coat"]),
      page("two", "Notes", ["flight booked", "Lisbon hotel"]),
      page("three", "Other", ["flight only"]),
    );
    const hits = quickFind(all, "flight lisbon");
    expect(hits.map((hit) => hit.page.id)).toEqual(["one", "two"]);
    expect(hits[0].blockId).toBe("one_b0");
    expect(hits[0].lines).toBe(1);
  });

  it("finds text in nested and folded blocks and chooses the first match in reading order", () => {
    const note = page("p", "材料实验");
    note.block_tree.by_id = {
      toggle: createBlock("toggle", "toggle", { collapsed: true, order: 1, content: [{ text: "实验目录" }] }),
      nested: createBlock("nested", "text", { parent_id: "toggle", content: [{ text: "纳米氧化锌" }] }),
      deep: createBlock("deep", "text", { parent_id: "nested", content: [{ text: "纳米氧化锌晶体" }] }),
      later: createBlock("later", "text", { order: 2, content: [{ text: "纳米氧化锌" }] }),
    };
    const [hit] = quickFind(pages(note), "纳米氧化锌");
    expect(hit.blockId).toBe("nested");
    expect(hit.lines).toBe(3);
    expect(hit.excerpt).toEqual({ text: "纳米氧化锌", marks: [[0, 5]] });
  });

  it("combines terms across title and body, ranks complete lines first and reveals a line supplying a missing term", () => {
    const all = pages(
      page("mixed", "材料实验", ["材料实验背景", "协同记录已完成", "明日复查"]),
      page("title", "材料实验 协同记录"),
      page("line", "笔记", ["材料实验 协同记录"]),
      page("incomplete", "材料实验", ["背景"]),
    );
    const hits = quickFind(all, "材料实验 协同记录");
    expect(hits.map((hit) => hit.page.id)).toEqual(["title", "line", "mixed"]);
    expect(hits[2].blockId).toBe("mixed_b1");
    expect(hits[2].excerpt).toEqual({ text: "协同记录已完成", marks: [[0, 4]] });
    expect(quickFind(all, "材料实验 协同记录 明日复查").map((hit) => hit.page.id)).toEqual(["mixed"]);
    expect(quickFind(all, "材料实验 缺失词")).toEqual([]);
  });

  it("cuts the line around the match, and marks the words", () => {
    const long = `${"filler ".repeat(40)}needle ${"filler ".repeat(40)}`;
    const excerpt = excerptOf(long, ["needle"]);
    expect(excerpt.text.startsWith("…")).toBe(true);
    expect(excerpt.text.length).toBeLessThan(130);
    const [[from, to]] = excerpt.marks;
    expect(excerpt.text.slice(from, to)).toBe("needle");
  });

  it("merges overlapping marks", () => {
    expect(markRanges("banana", ["ban", "nan", "xyz"])).toEqual([[0, 5]]);
  });

  it("matches Unicode words literally and marks the original text offsets", () => {
    const text = "İxneedleStop";
    const all = pages(page("one", text), page("two", "Body", [text, "İ [a+b] ſigma Σ"]));
    const hits = quickFind(all, "needle");
    expect(hits.map((hit) => hit.page.id)).toEqual(["one", "two"]);
    expect(markRanges(text, queryWords("NEEDLE"))).toEqual([[2, 8]]);
    expect(hits[1].excerpt?.marks).toEqual([[2, 8]]);
    expect(quickFind(all, "İ").map((hit) => hit.page.id)).toEqual(["one", "two"]);
    expect(quickFind(all, "[a+b] SIGMA σ").map((hit) => hit.page.id)).toEqual(["two"]);
    expect(markRanges("İ [a+b] ſigma Σ", queryWords("[a+b] SIGMA σ"))).toEqual([[2, 7], [8, 13], [14, 15]]);
    expect(quickFind(pages(page("latin", "Straße İ")), "strasse")).toEqual([]);
    expect(queryWords("Needle NEEDLE İ i")).toEqual(["needle", "İ", "i"]);
  });

  it("does not split an emoji at an excerpt boundary or mark generated ellipses", () => {
    const text = "a".repeat(12) + "😀" + "a".repeat(26) + "needle" + "a".repeat(150);
    const excerpt = excerptOf(text, ["needle"]);
    expect(excerpt.text.startsWith("…😀")).toBe(true);
    expect(excerpt.text.slice(...excerpt.marks[0])).toBe("needle");
    const clipped = excerptOf("a".repeat(150) + "…" + "a".repeat(40), ["…"]);
    expect(clipped.marks.flatMap(([a, b]) => clipped.text.slice(a, b))).toEqual(["…"]);
  });

  it("hides descendants of trashed pages for both queries and recents; handles loops", () => {
    const all = pages(
      page("live", "活跃"),
      page("root", "废纸篓", [], { archived: true }),
      page("child", "旧行程东京", [], { parent_id: "root" }),
      page("leaf", "旧行程上海", ["东京景点"], { parent_id: "child" }),
      page("cycle", "废纸篓循环", [], { parent_id: "loop", archived: true }),
      page("loop", "旧行程循环", [], { parent_id: "cycle" }),
    );
    expect(quickFind(all, "旧行程")).toEqual([]);
    expect(quickFind(all, "东京")).toEqual([]);
    expect(quickFind(all, "").map((hit) => hit.page.id)).toEqual(["live"]);
  });

  it("keeps both the ranked 30-hit limit and eight recent pages", () => {
    const all = pages(...Array.from({ length: 40 }, (_, index) => page(String(index), "关键词")));
    expect(quickFind(all, "关键词")).toHaveLength(30);
    expect(quickFind(all, "")).toHaveLength(8);
  });

  it("leaves the trash out, and lists recent pages for no words", () => {
    const all = pages(page("a", "Old"), page("b", "New", ["x"]), page("t", "Trashed", [], { archived: true } as Partial<NotePage>));
    expect(quickFind(all, "trashed")).toEqual([]);
    expect(quickFind(all, "  ").map((hit) => hit.page.id)).toEqual(["b", "a"]);
  });
});
