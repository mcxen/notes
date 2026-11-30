package markdown

import (
	"fmt"
	"strings"
	"testing"
)

func ids() func() string {
	n := 0
	return func() string { n++; return fmt.Sprintf("block_%03d", n) }
}

func noName(map[string]any) string { return "" }

func TestMarkdownReadsTheShapesTheEditorWrites(t *testing.T) {
	src := `# Plan
## Goals
- one
  - nested
1. first
2. second
- [ ] open
- [x] done
> quoted
> second line
---
` + "```go\nfmt.Println(1)\n```" + `
plain paragraph`
	blocks := FromMarkdown(src, ids())
	kinds := []string{}
	for _, b := range blocks {
		kinds = append(kinds, b.Kind)
	}
	want := []string{"heading1", "heading2", "bullet", "bullet", "numbered", "numbered", "todo", "todo", "quote", "divider", "code", "text"}
	if fmt.Sprint(kinds) != fmt.Sprint(want) {
		t.Fatalf("kinds = %v, want %v", kinds, want)
	}
	// The nested bullet is under the bullet above it; the rest are at the top.
	if blocks[3].ParentID != blocks[2].ID {
		t.Errorf("nested bullet parent = %q, want %q", blocks[3].ParentID, blocks[2].ID)
	}
	if blocks[6].Checked || !blocks[7].Checked {
		t.Errorf("to-do boxes: %v %v", blocks[6].Checked, blocks[7].Checked)
	}
	if blocks[8].Runs[0].Text != "quoted\nsecond line" {
		t.Errorf("quote = %q", blocks[8].Runs[0].Text)
	}
	if blocks[10].Language != "go" || blocks[10].Runs[0].Text != "fmt.Println(1)" {
		t.Errorf("code = %q %q", blocks[10].Language, blocks[10].Runs[0].Text)
	}
}

func TestMarksAreRead(t *testing.T) {
	runs := inline("a **bold** and *ital* and `code` and ~~gone~~ and [site](https://x.test)")
	var bold, ital, code, strike, link bool
	for _, r := range runs {
		bold = bold || (r.Text == "bold" && r.Bold)
		ital = ital || (r.Text == "ital" && r.Italic)
		code = code || (r.Text == "code" && r.Code)
		strike = strike || (r.Text == "gone" && r.Strike)
		link = link || (r.Text == "site" && r.Link == "https://x.test")
	}
	if !bold || !ital || !code || !strike || !link {
		t.Fatalf("marks not read: %+v", runs)
	}
}

func TestWritingAndReadingBackKeepsTheText(t *testing.T) {
	src := "# Title\n- a\n  - b\n1. one\n2. two\n- [x] yes\n> q\n---\nend"
	blocks := FromMarkdown(src, ids())
	out := ToMarkdown(blocks, noName)
	if out != src {
		t.Fatalf("round trip:\n%s\n---\n%s", out, src)
	}
}

func TestNumberedRestartsAfterAnotherLine(t *testing.T) {
	blocks := FromMarkdown("1. a\n2. b\n- x\n1. c", ids())
	out := ToMarkdown(blocks, noName)
	if out != "1. a\n2. b\n- x\n1. c" {
		t.Fatalf("numbers: %q", out)
	}
}

func TestRecordsRoundTrip(t *testing.T) {
	b := Block{ID: "b1", Kind: "todo", Checked: true, Order: 1024, Runs: []Run{{Text: "word", Bold: true}, {Text: " more"}}}
	back := FromRecord("b1", b.ToRecord())
	if back.Kind != "todo" || !back.Checked || len(back.Runs) != 2 || !back.Runs[0].Bold || back.Runs[1].Text != " more" {
		t.Fatalf("record round trip: %+v", back)
	}
}

func TestMentionsAreNamed(t *testing.T) {
	page := map[string]any{"kind": "page", "page_id": "p1"}
	blocks := []Block{{ID: "x", Kind: "text", Order: 1024, Runs: []Run{{Text: "see "}, {Mention: page}}}}
	out := ToMarkdown(blocks, func(m map[string]any) string { return "Other" })
	if out != "see [[Other]]" {
		t.Fatalf("mention: %q", out)
	}
	if !blocks[0].HasMentionsOrFiles() {
		t.Error("a page link is something Markdown cannot carry back")
	}
}

func TestWordsThatOnlyLookLikeAListStayWords(t *testing.T) {
	src := "**Summary:** the plan\n*note* in italics\n3.14 is pi\n2026.11.13 log\n-5 degrees\n+1 from me"
	blocks := FromMarkdown(src, ids())
	for _, b := range blocks {
		if b.Kind != "text" {
			t.Errorf("%q was read as %s, want text", plainText(b.Runs), b.Kind)
		}
	}
	if out := ToMarkdown(blocks, noName); out != src {
		t.Fatalf("round trip:\n%s\n---\n%s", out, src)
	}
	// A mark alone on its line is still an empty item, as the editor writes one.
	kinds := []string{}
	for _, b := range FromMarkdown("-\n1.\n- item\n2) item", ids()) {
		kinds = append(kinds, b.Kind)
	}
	if want := []string{"bullet", "numbered", "bullet", "numbered"}; fmt.Sprint(kinds) != fmt.Sprint(want) {
		t.Fatalf("kinds = %v, want %v", kinds, want)
	}
}

func TestANameInDoubleBracketsIsALinkToItsPage(t *testing.T) {
	resolve := func(name string) map[string]any {
		if name == "Plan *B*" {
			return map[string]any{"kind": "page", "page_id": "p1"}
		}
		return nil
	}
	blocks := LinkPages(FromMarkdown("**see [[Plan *B*]] and [[Nothing]]** then `[[Plan *B*]]`\n```\n[[Plan *B*]]\n```", ids()), resolve)
	first := blocks[0].Runs
	if len(first) != 5 || first[0].Text != "see " || !first[0].Bold || first[1].Mention["page_id"] != "p1" ||
		first[2].Text != " and [[Nothing]]" || !first[2].Bold || first[3].Text != " then " || !first[4].Code || first[4].Text != "[[Plan *B*]]" {
		t.Fatalf("runs: %+v", first)
	}
	if blocks[1].Kind != "code" || len(blocks[1].Runs) != 1 || blocks[1].Runs[0].Mention != nil {
		t.Fatalf("code: %+v", blocks[1])
	}
	name := func(map[string]any) string { return "Plan *B*" }
	if out := ToMarkdown(blocks[:1], name); out != "**see **[[Plan *B*]]** and [[Nothing]]** then `[[Plan *B*]]`" {
		t.Fatalf("written: %q", out)
	}
	if words := Words(blocks[0], name); words != "see Plan *B* and [[Nothing]] then [[Plan *B*]]" {
		t.Fatalf("words: %q", words)
	}
}

func TestADisplayEquation(t *testing.T) {
	blocks := FromMarkdown("$$\nE = mc^2\n$$\n$$a_b$$\n$$*c*$$\n```\n$$\n```\n$$x\n", ids())
	kinds := []string{}
	for _, b := range blocks {
		kinds = append(kinds, b.Kind)
	}
	if want := []string{"math", "math", "math", "code", "text"}; fmt.Sprint(kinds) != fmt.Sprint(want) {
		t.Fatalf("kinds = %v, want %v", kinds, want)
	}
	if blocks[0].Runs[0].Text != "E = mc^2" || blocks[0].Runs[0].Italic || blocks[0].Runs[0].Code {
		t.Fatalf("fenced: %+v", blocks[0].Runs)
	}
	if blocks[1].Runs[0].Text != "a_b" || blocks[1].Runs[0].Italic {
		t.Fatalf("single line: %+v", blocks[1].Runs)
	}
	if blocks[2].Runs[0].Text != "*c*" || blocks[2].Runs[0].Italic {
		t.Fatalf("source is not marked: %+v", blocks[2].Runs)
	}
	if blocks[3].Runs[0].Text != "$$" {
		t.Fatalf("$$ inside code: %+v", blocks[3])
	}
	if plainText(blocks[4].Runs) != "$$x" {
		t.Fatalf("unclosed: %+v", blocks[4])
	}
	if out := ToMarkdown(blocks[:1], noName); out != "$$\nE = mc^2\n$$" {
		t.Fatalf("written: %q", out)
	}
	if out := ToMarkdown(blocks[1:2], noName); out != "$$\na_b\n$$" {
		t.Fatalf("single line written back: %q", out)
	}
	if words := Words(blocks[0], noName); words != "E = mc^2" {
		t.Fatalf("words: %q", words)
	}
	empty := FromMarkdown("$$\n$$", ids())
	if len(empty) != 1 || empty[0].Kind != "math" || plainText(empty[0].Runs) != "" {
		t.Fatalf("empty: %+v", empty)
	}
	if out := ToMarkdown(empty, noName); out != "$$\n$$" {
		t.Fatalf("empty written: %q", out)
	}
	nested := FromMarkdown("- item\n  $$\n  x^2\n  $$", ids())
	if len(nested) != 2 || nested[1].Kind != "math" || nested[1].ParentID != nested[0].ID || plainText(nested[1].Runs) != "x^2" {
		t.Fatalf("nested: %+v", nested)
	}
	linked := LinkPages(FromMarkdown("$$[[Plan]]$$", ids()), func(string) map[string]any {
		return map[string]any{"kind": "page", "page_id": "p1"}
	})
	if linked[0].Kind != "math" || linked[0].Runs[0].Mention != nil || linked[0].Runs[0].Text != "[[Plan]]" {
		t.Fatalf("a name in an equation stays source: %+v", linked[0].Runs)
	}
}

func TestTheOutlineIsInReadingOrder(t *testing.T) {
	blocks := FromMarkdown("# Title\n- a\n  - b\n1. one\n2. two", ids())
	var got []string
	for _, entry := range Outline(blocks, noName) {
		got = append(got, fmt.Sprintf("%d:%s", entry.Depth, entry.Text()))
	}
	if want := []string{"0:# Title", "0:- a", "1:- b", "0:1. one", "0:2. two"}; fmt.Sprint(got) != fmt.Sprint(want) {
		t.Fatalf("outline = %v, want %v", got, want)
	}
}

// Columns are a layout: the lines in them are read one after another where the
// frame stands, not one level in, and neither frame nor column writes a line.
func TestColumnsAreReadAsTheirLinesInOrder(t *testing.T) {
	text := func(id, parent string, order float64, words string) Block {
		return Block{ID: id, Kind: "text", ParentID: parent, Order: order, Runs: []Run{{Text: words}}}
	}
	blocks := []Block{
		text("before", "", 1, "before"),
		{ID: "frame", Kind: "columns", Order: 2},
		{ID: "right", Kind: "column", ParentID: "frame", Order: 2},
		{ID: "left", Kind: "column", ParentID: "frame", Order: 1},
		text("c", "right", 1, "right one"),
		{ID: "a", Kind: "bullet", ParentID: "left", Order: 1, Runs: []Run{{Text: "left item"}}},
		text("a2", "a", 1, "under the item"),
		text("after", "", 3, "after"),
	}
	want := "before\n- left item\n  under the item\nright one\nafter"
	if got := ToMarkdown(blocks, noName); got != want {
		t.Fatalf("markdown = %q, want %q", got, want)
	}
	var depths []string
	for _, entry := range Outline(blocks, noName) {
		if entry.Block.Kind != "columns" && entry.Block.Kind != "column" {
			depths = append(depths, fmt.Sprintf("%s@%d", entry.Block.ID, entry.Depth))
		}
	}
	if fmt.Sprint(depths) != "[before@0 a@0 a2@1 c@0 after@0]" {
		t.Fatalf("depths = %v", depths)
	}
}

func TestAMermaidDiagramIsACodeBlockThatKeepsItsLanguageBothWays(t *testing.T) {
	src := "```mermaid\nflowchart LR\n  A --> B\n```"
	blocks := FromMarkdown(src, ids())
	if len(blocks) != 1 || blocks[0].Kind != "code" || blocks[0].Language != "mermaid" {
		t.Fatalf("blocks = %+v, want one code block of language mermaid", blocks)
	}
	if got := ToMarkdown(blocks, noName); got != src {
		t.Fatalf("markdown = %q, want %q", got, src)
	}
}

func TestPipeTablesRoundTripAndHandleEdgeCases(t *testing.T) {
	src := "| Name | Score |\n| --- | --- |\n| **Ada** | 100 |"
	blocks := FromMarkdown(src, ids())
	if len(blocks) != 1 || blocks[0].Kind != "table" {
		t.Fatalf("blocks = %+v, want one table block", blocks)
	}
	if blocks[0].Table["header_row"] != true {
		t.Errorf("header_row = %v, want true", blocks[0].Table["header_row"])
	}
	if got := ToMarkdown(blocks, noName); got != src {
		t.Fatalf("round trip:\n%s\n--- want\n%s", got, src)
	}

	// Single-column table, escaped pipe, outer-pipe-less 2-column table, nested table.
	cases := []struct {
		name string
		in   string
		want string
	}{
		{"one column", "| only |\n| --- |\n| cell |", "| only |\n| --- |\n| cell |"},
		{"escaped pipe", "| A | B |\n| :--- | ---: |\n| x \\| y | z \\| |", "| A | B |\n| --- | --- |\n| x \\| y | z \\| |"},
		{"no outer pipes", "A | B\n--- | ---\n1 | 2", "| A | B |\n| --- | --- |\n| 1 | 2 |"},
		{"nested under bullet", "- item\n  | A | B |\n  | --- | --- |\n  | 1 | 2 |", "- item\n  | A | B |\n  | --- | --- |\n  | 1 | 2 |"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			b := FromMarkdown(tc.in, ids())
			if len(b) == 0 {
				t.Fatal("no blocks parsed")
			}
			last := b[len(b)-1]
			if last.Kind != "table" {
				t.Fatalf("kind = %s, want table (%+v)", last.Kind, b)
			}
			if got := ToMarkdown(b, noName); got != tc.want {
				t.Fatalf("got:\n%s\nwant:\n%s", got, tc.want)
			}
		})
	}

	// A line with a pipe followed by a plain divider is not a table.
	nonTable := FromMarkdown("a | b\n---", ids())
	if len(nonTable) != 2 || nonTable[0].Kind != "text" || nonTable[1].Kind != "divider" {
		t.Fatalf("nonTable = %+v, want text + divider", nonTable)
	}

	// Oversized tables fall back safely to a code block.
	wideHeader := "|" + strings.Repeat(" C |", maxTableColumns+1)
	wideSep := "|" + strings.Repeat(" --- |", maxTableColumns+1)
	wide := FromMarkdown(wideHeader+"\n"+wideSep, ids())
	if len(wide) != 1 || wide[0].Kind != "code" {
		t.Fatalf("wide table = %+v, want code block fallback", wide)
	}

	var tall strings.Builder
	tall.WriteString("| A | B |\n| --- | --- |")
	for r := 1; r <= maxTableRows; r++ {
		fmt.Fprintf(&tall, "\n| %d | v |", r)
	}
	overRows := FromMarkdown(tall.String(), ids())
	if len(overRows) != 1 || overRows[0].Kind != "code" {
		t.Fatalf("tall table = %+v, want code block fallback", overRows)
	}
}

func TestAnInlineEquation(t *testing.T) {
	src := "设$x>0$时，$a_b + 2*c$，还有**$y$**和$$E=mc^2$$，价格是$5 and $10、$5-$10，还有`$z$`"
	blocks := FromMarkdown(src, ids())
	if len(blocks) != 1 || blocks[0].Kind != "text" {
		t.Fatalf("blocks = %+v, want 1 text block", blocks)
	}
	var maths []string
	var boldMath bool
	var codeZ bool
	for _, r := range blocks[0].Runs {
		if r.Mention != nil && str(r.Mention["kind"]) == "math" {
			tex := str(r.Mention["tex"])
			maths = append(maths, tex)
			if tex == "y" && r.Bold {
				boldMath = true
			}
		}
		if r.Code && r.Text == "$z$" {
			codeZ = true
		}
	}
	wantMaths := []string{"x>0", "a_b + 2*c", "y", "E=mc^2"}
	if fmt.Sprint(maths) != fmt.Sprint(wantMaths) {
		t.Fatalf("maths = %v, want %v (runs = %+v)", maths, wantMaths, blocks[0].Runs)
	}
	if !boldMath || !codeZ {
		t.Fatalf("boldMath=%v codeZ=%v runs=%+v", boldMath, codeZ, blocks[0].Runs)
	}
	if blocks[0].HasMentionsOrFiles() {
		t.Error("inline math alone must remain round-trippable in Markdown")
	}
	if words := Words(blocks[0], noName); !strings.Contains(words, "a_b + 2*c") {
		t.Fatalf("Words = %q", words)
	}
	if out := ToMarkdown(blocks, noName); out != "设$x>0$时，$a_b + 2*c$，还有**$y$**和$E=mc^2$，价格是$5 and $10、$5-$10，还有`$z$`" {
		t.Fatalf("ToMarkdown = %q", out)
	}

	currency := Inline("not $ 5 $ and $5 and `$z$`")
	for _, r := range currency {
		if r.Mention != nil {
			t.Fatalf("unexpected math mention in currency test: %+v", currency)
		}
	}

	multi := FromMarkdown("Compare $$a_1$$ and $$b_2$$", ids())
	if len(multi) != 1 || multi[0].Kind != "text" {
		t.Fatalf("multi inline $$ = %+v, want text", multi)
	}
}
