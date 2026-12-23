/* Find and replace within one page. Pure: a tree and a query in, matches out;
   matches and a replacement in, one transaction out — so that it can be tested,
   and so that "Replace all" is a single step to undo. */

import { blocksInOrder } from "../../core/block-tree";
import { inlinePlainText, MENTION_CHAR, replaceRange } from "../../core/inline-content";
import type { Block, BlockTree, InlineContent, TableRow } from "../../core/types";
import { normalizeCell, normalizeSimpleTable, tableGrid } from "../../core/simple-table";
import { blockDefinition } from "./block-registry";
import type { EditorTransaction } from "./editor-commands";
import { updateBlockContent } from "./editor-commands";

export interface FindOptions {
  caseSensitive: boolean;
  /** A match must not touch a letter or digit on either side. */
  wholeWord: boolean;
}

export const FIND_DEFAULTS: FindOptions = { caseSensitive: false, wholeWord: false };

/** Where the words searched for are: a block, and a [start, end) range of
 *  its plain text (a mention counts as one character, as everywhere). */
export interface FindMatch {
  blockId: string;
  /** Stable row and column IDs, not positions that may change after a move. */
  cell?: { rowId: string; columnId: string };
  start: number;
  end: number;
}

const WORD = String.raw`[\p{L}\p{N}_]`;

/** The pattern for `query`, or null when there is nothing to look for. The
 *  words are taken literally, never as a pattern; the mention's invisible
 *  character is not something to search for. */
function patternFor(query: string, options: FindOptions): RegExp | null {
  const words = query.replaceAll(MENTION_CHAR, "");
  if (!words) return null;
  const literal = words.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const before = options.wholeWord && new RegExp(`^${WORD}`, "u").test(words) ? `(?<!${WORD})` : "";
  const after = options.wholeWord && new RegExp(`${WORD}$`, "u").test(words) ? `(?!${WORD})` : "";
  // `i` with `u` folds case one character to one, so offsets stay the text's own.
  return new RegExp(`${before}${literal}${after}`, options.caseSensitive ? "gu" : "giu");
}

/** Where `query` occurs in `text`, in order, never overlapping. */
export function findInText(text: string, query: string, options: FindOptions = FIND_DEFAULTS): Array<[number, number]> {
  const pattern = patternFor(query, options);
  if (!pattern) return [];
  return [...text.matchAll(pattern)].map((match) => [match.index, match.index + match[0].length] as [number, number]);
}

/** Whether a block's words can be found and changed. */
function searchable(block: Block): boolean {
  return blockDefinition(block.kind).editable && block.content.length > 0;
}

/** Every match on the page, in reading order. A match is within one block's
 *  words: one that would cross two lines is not a match. */
export function findInTree(tree: BlockTree, query: string, options: FindOptions = FIND_DEFAULTS): FindMatch[] {
  const pattern = patternFor(query, options);
  if (!pattern) return [];
  const found: FindMatch[] = [];
  const scan = (blockId: string, content: InlineContent, cell?: FindMatch["cell"]) => {
    for (const match of inlinePlainText(content).matchAll(pattern)) {
      found.push({ blockId, ...(cell ? { cell } : {}), start: match.index, end: match.index + match[0].length });
    }
  };
  for (const block of blocksInOrder(tree)) {
    if (block.kind === "table") {
      const grid = tableGrid(block.table);
      for (const row of grid.rows) {
        for (const column of grid.columns) {
          scan(block.id, row.cells[column.id] ?? [], { rowId: row.id, columnId: column.id });
        }
      }
    } else if (searchable(block)) scan(block.id, block.content);
  }
  return found;
}

/** A replacement previews a block transaction; table rows are also supplied
 *  separately so that the editor persists those rows only, in the same undo
 *  step as changes to paragraphs. */
export interface FindReplacement extends EditorTransaction {
  tableRows: Map<string, string[]>;
}

function substitute(content: InlineContent, matches: readonly FindMatch[], replacement: string): InlineContent {
  for (const match of matches.toSorted((left, right) => right.start - left.start)) {
    content = replaceRange(content, match.start, match.end, replacement);
  }
  return content;
}

/** The change that puts `replacement` in place of every one of `matches`: a
 *  new run takes the marks the words had where they began. Each match is
 *  applied within its own field, from last to first so offsets remain valid. */
export function replaceMatches(tree: BlockTree, matches: readonly FindMatch[], replacement: string): FindReplacement | null {
  const byBlock = new Map<string, FindMatch[]>();
  for (const match of matches) {
    const list = byBlock.get(match.blockId);
    if (list) list.push(match);
    else byBlock.set(match.blockId, [match]);
  }
  const mutations: EditorTransaction["mutations"] = [];
  const tableRows = new Map<string, string[]>();
  for (const [blockId, inBlock] of byBlock) {
    const block = tree.by_id[blockId];
    if (!block) continue;
    if (block.kind === "table") {
      const table = block.table ?? normalizeSimpleTable(undefined);
      const grid = tableGrid(table);
      const rows = new Map(grid.rows.map((row) => [row.id, row]));
      const columns = new Set(grid.columns.map((column) => column.id));
      const byCell = new Map<string, FindMatch[]>();
      for (const match of inBlock) {
        if (!match.cell || !rows.has(match.cell.rowId) || !columns.has(match.cell.columnId)) continue;
        const key = JSON.stringify([match.cell.rowId, match.cell.columnId]);
        const list = byCell.get(key);
        if (list) list.push(match);
        else byCell.set(key, [match]);
      }
      const changed = new Map<string, TableRow>();
      for (const inCell of byCell.values()) {
        const { rowId, columnId } = inCell[0].cell!;
        const row = changed.get(rowId) ?? rows.get(rowId)!;
        const content = normalizeCell(substitute(row.cells[columnId] ?? [], inCell, replacement));
        const cells = { ...row.cells };
        if (content.length) cells[columnId] = content;
        else delete cells[columnId];
        changed.set(rowId, { order: row.order, cells });
      }
      if (changed.size) {
        const rows = { ...table.rows, ...Object.fromEntries(changed) };
        mutations.push({ action: "put", block: { ...block, table: { ...table, rows } } });
        tableRows.set(blockId, [...changed.keys()]);
      }
      continue;
    }
    const change = updateBlockContent(tree, blockId, substitute(block.content, inBlock.filter((match) => !match.cell), replacement));
    if (change) mutations.push(...change.mutations);
  }
  return mutations.length ? { mutations, tableRows } : null;
}
