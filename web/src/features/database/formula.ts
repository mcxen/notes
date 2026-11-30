import type { DatabaseProperty, NotePage } from "../../core/types";

/* A small, Notion-like formula language for a database's Formula column.

     prop("Price") * prop("Qty")
     if(prop("Done") == "Yes", "✓", concat(round(prop("Score") / 10 * 100), "%"))

   Values are numbers, text and true/false. `prop("Name")` (or `{Name}`) reads
   another column of the same row; numeric text counts as a number, so a Text
   column holding "12" can be added to. Operators: + - * / % ^, == != < <= > >=,
   and / or / not (also && || !); `+` joins text. Functions: if, concat, round,
   floor, ceil, abs, sqrt, pow, min, max, sum, length, upper, lower, trim,
   contains, replace, empty, toNumber, format, today, now, dateBetween. */

type Value = number | string | boolean;

type Node =
  | { k: "lit"; v: Value }
  | { k: "prop"; name: string }
  | { k: "un"; op: string; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; fn: string; args: Node[] };

class FormulaError extends Error {}

/* ── Tokens ────────────────────────────────────────────────────────────── */

type Token = { t: "num" | "str" | "id" | "ref" | "op" | "end"; v: string };

const OPERATORS = ["==", "!=", "<=", ">=", "&&", "||", "+", "-", "*", "/", "%", "^", "<", ">", "(", ")", ",", "!", "&"];

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) { i += 1; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(source.slice(i));
      if (!m) throw new FormulaError(`Unexpected "${c}"`);
      tokens.push({ t: "num", v: m[0] });
      i += m[0].length;
      continue;
    }
    if (c === '"' || c === "'" || c === "“" || c === "”") {
      const close = c === "“" ? "”" : c;
      let out = "";
      i += 1;
      for (;;) {
        if (i >= source.length) throw new FormulaError("Text is missing its closing quote");
        const d = source[i];
        if (d === "\\" && i + 1 < source.length) { out += source[i + 1] === "n" ? "\n" : source[i + 1]; i += 2; continue; }
        if (d === close || (close === "”" && d === "“")) { i += 1; break; }
        out += d;
        i += 1;
      }
      tokens.push({ t: "str", v: out });
      continue;
    }
    if (c === "{") {
      const end = source.indexOf("}", i);
      if (end < 0) throw new FormulaError("{ is missing its }");
      tokens.push({ t: "ref", v: source.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    if (/[\p{L}_]/u.test(c)) {
      const m = /^[\p{L}\p{N}_]+/u.exec(source.slice(i))!;
      tokens.push({ t: "id", v: m[0] });
      i += m[0].length;
      continue;
    }
    // Full-width punctuation typed with a Chinese IME reads as its ASCII twin.
    const twin = ({ "（": "(", "）": ")", "，": ",", "＋": "+", "－": "-", "＊": "*", "／": "/" } as Record<string, string>)[c];
    const op = twin ?? OPERATORS.find((candidate) => source.startsWith(candidate, i));
    if (!op) throw new FormulaError(`Unexpected "${c}"`);
    tokens.push({ t: "op", v: op });
    i += twin ? 1 : op.length;
  }
  tokens.push({ t: "end", v: "" });
  return tokens;
}

/* ── Parser (precedence climbing) ──────────────────────────────────────── */

const BINARY: Record<string, [number, boolean]> = {
  "||": [1, false], or: [1, false],
  "&&": [2, false], and: [2, false],
  "==": [3, false], "!=": [3, false],
  "<": [4, false], "<=": [4, false], ">": [4, false], ">=": [4, false],
  "&": [5, false], "+": [5, false], "-": [5, false],
  "*": [6, false], "/": [6, false], "%": [6, false],
  "^": [8, true],
};

function parse(source: string): Node {
  const tokens = tokenize(source);
  let at = 0;
  const peek = () => tokens[at];
  const next = () => tokens[at++];
  const binaryOp = (token: Token): string | null => {
    if (token.t === "op" && BINARY[token.v]) return token.v;
    if (token.t === "id" && (token.v === "and" || token.v === "or")) return token.v;
    return null;
  };

  const expression = (min: number): Node => {
    let left = unary();
    for (;;) {
      const op = binaryOp(peek());
      if (!op) return left;
      const [prec, right] = BINARY[op];
      if (prec < min) return left;
      next();
      const rhs = expression(right ? prec : prec + 1);
      left = { k: "bin", op, a: left, b: rhs };
    }
  };
  const unary = (): Node => {
    const token = peek();
    if (token.t === "op" && (token.v === "-" || token.v === "!")) {
      next();
      return { k: "un", op: token.v, a: unary() };
    }
    if (token.t === "id" && token.v === "not") {
      next();
      return { k: "un", op: "!", a: unary() };
    }
    return primary();
  };
  const primary = (): Node => {
    const token = next();
    if (token.t === "num") return { k: "lit", v: Number(token.v) };
    if (token.t === "str") return { k: "lit", v: token.v };
    if (token.t === "ref") return { k: "prop", name: token.v };
    if (token.t === "op" && token.v === "(") {
      const inner = expression(0);
      if (next().v !== ")") throw new FormulaError("Missing )");
      return inner;
    }
    if (token.t === "id") {
      const lower = token.v.toLowerCase();
      if (peek().v === "(" && peek().t === "op") {
        next();
        const args: Node[] = [];
        if (peek().v === ")" && peek().t === "op") next();
        else {
          for (;;) {
            args.push(expression(0));
            const sep = next();
            if (sep.t === "op" && sep.v === ")") break;
            if (!(sep.t === "op" && sep.v === ",")) throw new FormulaError(`Expected , or ) in ${token.v}(…)`);
          }
        }
        if (lower === "prop") {
          const only = args[0];
          if (args.length !== 1 || only.k !== "lit" || typeof only.v !== "string") throw new FormulaError('prop() takes a column name in quotes, like prop("Price")');
          return { k: "prop", name: only.v };
        }
        return { k: "call", fn: lower, args };
      }
      if (lower === "true") return { k: "lit", v: true };
      if (lower === "false") return { k: "lit", v: false };
      throw new FormulaError(`Unknown name "${token.v}" — write a column as prop("${token.v}")`);
    }
    throw new FormulaError(token.t === "end" ? "The formula ends too soon" : `Unexpected "${token.v}"`);
  };

  const tree = expression(0);
  if (peek().t !== "end") throw new FormulaError(`Unexpected "${peek().v}"`);
  return tree;
}

/* ── Evaluation ────────────────────────────────────────────────────────── */

export interface FormulaContext {
  row: NotePage;
  properties: readonly DatabaseProperty[];
}

const toNum = (value: Value): number => {
  if (typeof value === "number") return value;
  if (typeof value === "boolean") return value ? 1 : 0;
  const trimmed = value.trim();
  if (trimmed === "") return 0;
  const n = Number(trimmed.replace(/,/g, ""));
  if (Number.isNaN(n)) throw new FormulaError(`"${value}" is not a number`);
  return n;
};
const toBool = (value: Value): boolean => (typeof value === "string" ? value !== "" && value !== "false" : Boolean(value));
export function formatFormulaValue(value: Value): string {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new FormulaError("The result is not a finite number");
    return String(Number(value.toPrecision(12)));
  }
  return String(value);
}
const toText = formatFormulaValue;
const isoDay = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const toDate = (value: Value): number => {
  const text = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!m) throw new FormulaError(`"${text}" is not a date`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
};

function readProp(name: string, ctx: FormulaContext, stack: string[]): Value {
  const target = ctx.properties.find((p) => p.name === name) ?? ctx.properties.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (!target) throw new FormulaError(`There is no column named "${name}"`);
  if (target.type === "formula") {
    if (stack.includes(target.id)) throw new FormulaError(`"${name}" refers back to itself`);
    const result = run(target.formula ?? "", ctx, [...stack, target.id]);
    return typeof result === "string" && result.trim() !== "" && !Number.isNaN(Number(result)) ? Number(result) : result;
  }
  const raw = ctx.row.properties?.[target.id];
  const text = typeof raw === "string" ? raw : "";
  if (target.type === "text" && text.trim() !== "" && !Number.isNaN(Number(text.trim().replace(/,/g, "")))) return Number(text.trim().replace(/,/g, ""));
  return text;
}

function evaluate(node: Node, ctx: FormulaContext, stack: string[]): Value {
  switch (node.k) {
    case "lit": return node.v;
    case "prop": return readProp(node.name, ctx, stack);
    case "un": {
      const a = evaluate(node.a, ctx, stack);
      return node.op === "-" ? -toNum(a) : !toBool(a);
    }
    case "bin": {
      if (node.op === "&&" || node.op === "and") return toBool(evaluate(node.a, ctx, stack)) && toBool(evaluate(node.b, ctx, stack));
      if (node.op === "||" || node.op === "or") return toBool(evaluate(node.a, ctx, stack)) || toBool(evaluate(node.b, ctx, stack));
      const a = evaluate(node.a, ctx, stack);
      const b = evaluate(node.b, ctx, stack);
      switch (node.op) {
        case "+":
          return typeof a === "string" && a !== "" && Number.isNaN(Number(a)) || typeof b === "string" && b !== "" && Number.isNaN(Number(b))
            ? toText(a) + toText(b)
            : toNum(a) + toNum(b);
        case "&": return toText(a) + toText(b);
        case "-": return toNum(a) - toNum(b);
        case "*": return toNum(a) * toNum(b);
        case "/": {
          const d = toNum(b);
          if (d === 0) throw new FormulaError("Division by zero");
          return toNum(a) / d;
        }
        case "%": return toNum(a) % toNum(b);
        case "^": return toNum(a) ** toNum(b);
        case "==": case "!=": {
          const same = typeof a === "number" || typeof b === "number" ? toNum(a) === toNum(b) : toText(a) === toText(b);
          return node.op === "==" ? same : !same;
        }
        default: {
          const numeric = (typeof a === "number" || a === "" || !Number.isNaN(Number(a))) && (typeof b === "number" || b === "" || !Number.isNaN(Number(b)));
          const [x, y] = numeric ? [toNum(a), toNum(b)] : [toText(a), toText(b)];
          return node.op === "<" ? x < y : node.op === "<=" ? x <= y : node.op === ">" ? x > y : x >= y;
        }
      }
    }
    case "call": return call(node, ctx, stack);
  }
}

function call(node: Extract<Node, { k: "call" }>, ctx: FormulaContext, stack: string[]): Value {
  const { fn } = node;
  const arity = (min: number, max = min) => {
    if (node.args.length < min || node.args.length > max) throw new FormulaError(`${fn}() takes ${min === max ? min : `${min}–${max === Infinity ? "any number of" : max}`} argument${max === 1 ? "" : "s"}`);
  };
  if (fn === "if") {
    arity(3);
    return evaluate(toBool(evaluate(node.args[0], ctx, stack)) ? node.args[1] : node.args[2], ctx, stack);
  }
  const args = node.args.map((arg) => evaluate(arg, ctx, stack));
  switch (fn) {
    case "concat": return args.map(toText).join("");
    case "round": {
      arity(1, 2);
      const digits = args[1] === undefined ? 0 : toNum(args[1]);
      const f = 10 ** digits;
      return Math.round((toNum(args[0]) + Number.EPSILON) * f) / f;
    }
    case "floor": arity(1); return Math.floor(toNum(args[0]));
    case "ceil": arity(1); return Math.ceil(toNum(args[0]));
    case "abs": arity(1); return Math.abs(toNum(args[0]));
    case "sqrt": arity(1); return Math.sqrt(toNum(args[0]));
    case "pow": arity(2); return toNum(args[0]) ** toNum(args[1]);
    case "min": arity(1, Infinity); return Math.min(...args.map(toNum));
    case "max": arity(1, Infinity); return Math.max(...args.map(toNum));
    case "sum": arity(1, Infinity); return args.map(toNum).reduce((a, b) => a + b, 0);
    case "length": arity(1); return [...toText(args[0])].length;
    case "upper": arity(1); return toText(args[0]).toUpperCase();
    case "lower": arity(1); return toText(args[0]).toLowerCase();
    case "trim": arity(1); return toText(args[0]).trim();
    case "contains": arity(2); return toText(args[0]).includes(toText(args[1]));
    case "replace": arity(3); return toText(args[0]).split(toText(args[1])).join(toText(args[2]));
    case "empty": arity(1); return toText(args[0]).trim() === "";
    case "tonumber": arity(1); return toNum(args[0]);
    case "format": arity(1); return toText(args[0]);
    case "today": arity(0); return isoDay(new Date());
    case "now": arity(0); return new Date().toISOString().slice(0, 16).replace("T", " ");
    case "datebetween": {
      arity(2, 3);
      const days = Math.round((toDate(args[0]) - toDate(args[1])) / 86_400_000);
      const unit = args[2] === undefined ? "days" : toText(args[2]).toLowerCase();
      if (unit === "days") return days;
      if (unit === "weeks") return Math.trunc(days / 7);
      throw new FormulaError(`dateBetween() unit must be "days" or "weeks"`);
    }
    default: throw new FormulaError(`Unknown function ${fn}()`);
  }
}

function run(source: string, ctx: FormulaContext, stack: string[]): Value {
  if (!source.trim()) return "";
  return evaluate(parse(source), ctx, stack);
}

/** A formula's result for a row, as text — or the reason it has none. */
export function computeFormula(source: string, ctx: FormulaContext, id?: string): { ok: true; value: string } | { ok: false; error: string } {
  try {
    return { ok: true, value: formatFormulaValue(run(source, ctx, id ? [id] : [])) };
  } catch (error) {
    if (error instanceof FormulaError) return { ok: false, error: error.message };
    if (error instanceof RangeError) return { ok: false, error: "The formula is too deeply nested" };
    throw error;
  }
}

/** A formula's value as a cell shows it: its result, or "#ERROR". */
export function formulaText(property: DatabaseProperty, row: NotePage, properties: readonly DatabaseProperty[]): string {
  const result = computeFormula(property.formula ?? "", { row, properties }, property.id);
  return result.ok ? result.value : "#ERROR";
}
