import { describe, expect, it } from "vitest";
import { createBlock } from "../../core/block-tree";
import { inlinePlainText, MENTION_CHAR } from "../../core/inline-content";
import { normalizeCell } from "../../core/simple-table";
import { blockTreeToMarkdown, markdownShortcut, markdownToBlockTree } from "./adapters";
import { blockShortcut } from "./block-registry";
import { collapseInlineMarkdown, markdownInlineToContent } from "./inline-markdown";
import { slashCommands } from "./SlashMenu";

describe("an equation block", () => {
  it("is typed with $$ and picked as Equation", () => {
    expect(blockShortcut("$$")).toEqual({ kind: "math" });
    expect(markdownShortcut("$$")).toEqual({ kind: "math" });
    expect(slashCommands("equation").some((command) => command.kind === "math" && command.label === "Equation")).toBe(true);
    for (const alias of ["math", "latex", "tex", "formula", "katex"]) {
      expect(slashCommands(alias).some((command) => command.kind === "math")).toBe(true);
    }
  });

  it("keeps the TeX source as one plain run", () => {
    const block = createBlock("m", "math", { content: [{ text: "a_b", marks: { italic: true } }, { text: "c", marks: { code: true } }] });
    expect(block.content).toEqual([{ text: "a_bc" }]);
  });

  it("reads and writes a display equation", () => {
    let n = 0;
    const tree = markdownToBlockTree("$$\nE = mc^2\n$$\n$$a_b$$\n```\n$$\n```\n$$x\n", () => `b${n += 1}`);
    const blocks = Object.values(tree.by_id).toSorted((left, right) => left.order - right.order);
    expect(blocks.map((block) => block.kind)).toEqual(["math", "math", "code", "text"]);
    expect(inlinePlainText(blocks[0].content)).toBe("E = mc^2");
    expect(blocks[1].content).toEqual([{ text: "a_b" }]);
    expect(inlinePlainText(blocks[2].content)).toBe("$$");
    expect(inlinePlainText(blocks[3].content)).toBe("$$x");
    const markdown = blockTreeToMarkdown(tree, () => "");
    expect(markdown).toContain("$$\nE = mc^2\n$$");
    expect(markdown).toContain("$$\na_b\n$$");
  });

  it("writes an empty equation without a blank line inside", () => {
    const tree = markdownToBlockTree("$$\n$$", () => "e");
    const block = Object.values(tree.by_id)[0];
    expect(block.kind).toBe("math");
    expect(inlinePlainText(block.content)).toBe("");
    expect(blockTreeToMarkdown(tree, () => "")).toBe("$$\n$$");
  });

  it("drops the list indent from an equation nested under an item", () => {
    const tree = markdownToBlockTree("- item\n  $$\n  x^2\n  $$", () => "n");
    const math = Object.values(tree.by_id).find((block) => block.kind === "math");
    expect(inlinePlainText(math?.content ?? [])).toBe("x^2");
  });
});

describe("inline equations", () => {
  it("finds Inline equation in the slash menu by English and Chinese aliases", () => {
    for (const query of ["inline equation", "行内公式", "行内表达式", "formula", "tex"]) {
      expect(slashCommands(query).some((command) => command.action === "inline-math")).toBe(true);
    }
  });

  it("parses currency-safe $...$ and inline $$...$$ in Markdown and keeps TeX underscores intact", () => {
    const runs = markdownInlineToContent("设$x>0$时，$a_b + 2*c$，且$$E = mc^2$$，价格是$5 and $10、$5-$10，还有`$z$`");
    const maths = runs.filter((run) => run.mention?.kind === "math").map((run) => run.mention);
    expect(maths).toEqual([
      { kind: "math", tex: "x>0" },
      { kind: "math", tex: "a_b + 2*c" },
      { kind: "math", tex: "E = mc^2" },
    ]);
    expect(runs.find((run) => run.text === "$z$")?.marks).toEqual({ code: true });
    expect(runs.some((run) => run.text.includes("$5 and $10"))).toBe(true);
    expect(runs.some((run) => run.text.includes("$5-$10"))).toBe(true);
    expect(markdownInlineToContent("not $ 5 $ and $5 and `$z$`").some((run) => run.mention?.kind === "math")).toBe(false);
  });

  it("keeps two inline $$...$$ formulas on one line as a paragraph, and round-trips", () => {
    let n = 0;
    const tree = markdownToBlockTree("Compare $$a_1$$ and **$$b_2$$** with $\\$5$ and $u \\\\ v$.", () => `m${n += 1}`);
    const blocks = Object.values(tree.by_id);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe("text");
    expect(blocks[0].content.filter((run) => run.mention?.kind === "math").map((run) => run.mention)).toEqual([
      { kind: "math", tex: "a_1" },
      { kind: "math", tex: "b_2" },
      { kind: "math", tex: "\\$5" },
      { kind: "math", tex: "u \\\\ v" },
    ]);
    expect(blocks[0].content.find((run) => run.mention?.kind === "math" && run.mention.tex === "b_2")?.marks).toEqual({ bold: true });
    expect(blockTreeToMarkdown(tree, () => "")).toBe("Compare $a_1$ and **$b_2$** with $\\$5$ and $u \\\\ v$.");
  });

  it("collapses typed $...$ and $$...$$ without premature collapse or currency false positives", () => {
    const single = collapseInlineMarkdown([{ text: "let $x^2$" }], 9);
    expect(single?.content).toEqual([
      { text: "let " },
      { text: MENTION_CHAR, mention: { kind: "math", tex: "x^2" } },
      { text: " " },
    ]);
    expect(single?.caret).toBe(5);

    expect(collapseInlineMarkdown([{ text: "$$x$" }], 4)).toBeNull();
    const dbl = collapseInlineMarkdown([{ text: "$$x$$" }], 5);
    expect(dbl?.content[0].mention).toEqual({ kind: "math", tex: "x" });

    expect(collapseInlineMarkdown([{ text: "$x$", marks: { code: true } }], 3)).toBeNull();
    expect(collapseInlineMarkdown([{ text: "$x$5" }], 3)).toBeNull();
  });

  it("preserves inline equations in table cells as $tex$", () => {
    const cell = normalizeCell(markdownInlineToContent("Value $x_1$ here"));
    expect(cell).toEqual([{ text: "Value $x_1$ here" }]);
  });
});
