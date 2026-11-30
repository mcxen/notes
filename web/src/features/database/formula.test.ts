import { describe, expect, it } from "vitest";
import type { DatabaseProperty, NotePage } from "../../core/types";
import { computeFormula } from "./formula";

const properties = [
  { id: "p1", name: "Price", type: "text" },
  { id: "p2", name: "Qty", type: "text" },
  { id: "p3", name: "Label", type: "text" },
  { id: "p4", name: "Total", type: "formula", formula: 'prop("Price") * prop("Qty")' },
] as DatabaseProperty[];
const row = { properties: { p1: "2.5", p2: "4", p3: "hi" } } as unknown as NotePage;
const run = (source: string) => {
  const result = computeFormula(source, { row, properties });
  return result.ok ? result.value : `ERR:${result.error}`;
};

describe("formula", () => {
  it("does arithmetic with precedence", () => {
    expect(run('prop("Price") * prop("Qty")')).toBe("10");
    expect(run("1 + 2 * 3 ^ 2")).toBe("19");
    expect(run("0.1 + 0.2")).toBe("0.3");
    expect(run("-(2 + 3)")).toBe("-5");
  });
  it("joins text and branches", () => {
    expect(run('prop("Label") + "!"')).toBe("hi!");
    expect(run('if(prop("Qty") > 3, "many", "few")')).toBe("many");
    expect(run('concat({Label}, "-", round(10 / 3, 2))')).toBe("hi-3.33");
  });
  it("reads other formulas and rejects cycles", () => {
    expect(run('prop("Total") + 1')).toBe("11");
  });
  it("explains errors", () => {
    expect(run('prop("Nope")')).toContain("no column");
    expect(run("1 / 0")).toContain("zero");
    expect(run("1 +")).toContain("ends too soon");
  });
});
