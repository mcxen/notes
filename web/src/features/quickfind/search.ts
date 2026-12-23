/* What ⌘K finds. Pure: pages in, hits out, so that it can be tested and so
   that agents of the window can find pages the same way. */

import { blocksInOrder, pageName } from "../../core/block-tree";
import { inlinePlainText, inlineReadableText } from "../../core/inline-content";
import { pageAncestry } from "../../core/page-tree";
import { tableCells, tableGrid } from "../../core/simple-table";
import type { NotePage } from "../../core/types";
import { readableDescriber } from "../editor/mentions";

/** The longest list of hits. */
export const MAX_HITS = 30;
/** The width of the line shown under a hit, in characters. */
const EXCERPT = 110;

export interface Excerpt {
  text: string;
  /** Where the words searched for are in `text`, as [start, end) pairs. */
  marks: Array<[number, number]>;
}

export interface Hit {
  page: NotePage;
  crumb: string;
  /** The first line that holds the words, cut around them. */
  excerpt?: Excerpt;
  /** The block of that line: the page opens scrolled to it. */
  blockId?: string;
  /** How many lines of the page hold the words (more than one is said). */
  lines: number;
}

/** A word is literal, with the same Unicode simple case folding as ⌘F.
 *  Match the original text, never a lower-cased copy: e.g. İ expands to
 *  two code points when lower-cased, shifting every offset after it. */
function literal(word: string): string {
  return word.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** The distinct words of a query, retaining their spelling wherever a
 *  lower-case spelling would change the Unicode-insensitive match. */
export function queryWords(query: string): string[] {
  const words = query.split(/\s+/).filter(Boolean).map((word) => {
    const folded = word.toUpperCase().toLowerCase();
    return new RegExp(`^${literal(word)}$`, "iu").test(folded) ? folded : word;
  });
  return [...new Set(words)];
}

/** Where `words` occur in `text`, merged and in order. */
export function markRanges(text: string, words: readonly string[]): Array<[number, number]> {
  const found: Array<[number, number]> = [];
  for (const word of words) {
    if (!word) continue;
    for (const match of text.matchAll(new RegExp(literal(word), "giu"))) {
      found.push([match.index, match.index + match[0].length]);
    }
  }
  found.sort((left, right) => left[0] - right[0] || right[1] - left[1]);
  const merged: Array<[number, number]> = [];
  for (const range of found) {
    const last = merged.at(-1);
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

/** `text` cut to about `EXCERPT` characters around its first match, with the
 *  words marked. A line that fits is shown whole. */
export function excerptOf(text: string, words: readonly string[], focusWords = words): Excerpt {
  const flat = text.replace(/\s+/g, " ").trim();
  const marks = markRanges(flat, words);
  if (flat.length <= EXCERPT) return { text: flat, marks };
  const first = (focusWords === words ? marks : markRanges(flat, focusWords))[0]?.[0] ?? 0;
  let start = Math.max(0, Math.min(first - Math.floor(EXCERPT / 4), flat.length - EXCERPT));
  let end = Math.min(flat.length, start + EXCERPT);
  // A cut must not split an astral character into two surrogate halves.
  if (start > 0 && flat.charCodeAt(start) >= 0xdc00 && flat.charCodeAt(start) <= 0xdfff) start--;
  if (end < flat.length && flat.charCodeAt(end) >= 0xdc00 && flat.charCodeAt(end) <= 0xdfff) end++;
  const prefix = start > 0 ? "…" : "";
  const cut = `${prefix}${flat.slice(start, end)}${end < flat.length ? "…" : ""}`;
  // Clip original ranges rather than matching the generated ellipsis again.
  const visible = marks
    .filter(([from, to]) => from < end && to > start)
    .map(([from, to]): [number, number] => [
      Math.max(start, from) - start + prefix.length, Math.min(end, to) - start + prefix.length,
    ]);
  return { text: cut, marks: visible };
}

/** Trashing a parent also trashes every descendant (even if only the
 *  parent carries archived). Visit the whole forest once per search. */
function pagesOutsideTrash(allPages: Record<string, NotePage>): NotePage[] {
  const children = new Map<string, string[]>();
  const trashed = new Set<string>();
  const queue: string[] = [];
  const pages = Object.values(allPages);
  for (const page of pages) {
    if (page.parent_id) {
      const siblings = children.get(page.parent_id);
      if (siblings) siblings.push(page.id);
      else children.set(page.parent_id, [page.id]);
    }
    if (page.archived) {
      trashed.add(page.id);
      queue.push(page.id);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    for (const id of children.get(queue[i]) ?? []) {
      if (trashed.has(id)) continue;
      trashed.add(id);
      queue.push(id);
    }
  }
  return pages.filter((page) => !trashed.has(page.id));
}

/** What ⌘K finds for `query`: names that start with it, then names that hold
 *  all its words, then pages with a line that holds them all (that line, cut
 *  around the words), then pages whose names and lines hold them between them — at most
 *  `MAX_HITS`, each with the pages above it. Without words, the eight pages
 *  changed last. Pages in the trash are never found. */
export function quickFind(allPages: Record<string, NotePage>, query: string): Hit[] {
  const words = queryWords(query);
  const pages = pagesOutsideTrash(allPages);
  const describe = (page: NotePage): string => pageAncestry(allPages, page.id)
    .slice(0, -1)
    .map((item) => pageName(item))
    .join(" / ");

  if (!words.length) {
    return pages
      .toSorted((left, right) => right.updated_at.localeCompare(left.updated_at))
      .slice(0, 8)
      .map((page) => ({ page, crumb: describe(page), lines: 0 }));
  }

  const patterns = words.map((word) => new RegExp(literal(word), "iu"));
  const phrasePrefix = new RegExp(`^${literal(words.join(" "))}`, "iu");
  const wordPrefix = new RegExp(`^${literal(words[0])}`, "iu");
  // A mention is found — and shown — by the title it reads as.
  const readable = readableDescriber((pageId) => {
    const target = allPages[pageId];
    return target ? pageName(target) : "";
  });
  const scored: Array<{ hit: Hit; rank: number; updated: string }> = [];
  for (const page of pages) {
    // A block is a page, found by its name — or, unnamed, its first line.
    const title = pageName(page);
    const missing = patterns.map((pattern, i) => pattern.test(title) ? -1 : i).filter((i) => i >= 0);
    if (!missing.length && (phrasePrefix.test(title) || wordPrefix.test(title))) {
      scored.push({ hit: { page, crumb: describe(page), lines: 0 }, rank: 0, updated: page.updated_at });
      continue;
    }
    if (!missing.length) {
      scored.push({ hit: { page, crumb: describe(page), lines: 0 }, rank: 1, updated: page.updated_at });
      continue;
    }
    // Children of indentation, folded toggles and columns are still body
    // blocks. Read them in the same recursive order as the document.
    const stillMissing = new Set(missing);
    let whole: { blockId: string; text: string } | undefined;
    let wholeCount = 0;
    let some: { blockId: string; text: string } | undefined;
    for (const block of blocksInOrder(page.block_tree)) {
      const text = block.kind === "table"
        ? tableCells(tableGrid(block.table)).flat().map(inlinePlainText).filter(Boolean).join(" · ")
        : inlineReadableText(block.content, readable);
      if (!text) continue;
      const found = patterns.map((pattern) => pattern.test(text));
      if (found.every(Boolean)) {
        whole ??= { blockId: block.id, text };
        wholeCount++;
      }
      for (const i of missing) {
        if (found[i]) {
          some ??= { blockId: block.id, text };
          stillMissing.delete(i);
        }
      }
    }
    if (whole) {
      scored.push({
        hit: { page, crumb: describe(page), excerpt: excerptOf(whole.text, words), blockId: whole.blockId, lines: wholeCount },
        rank: 2,
        updated: page.updated_at,
      });
      continue;
    }
    // A page can also hold the terms between its title and several lines.
    // In that case reveal a line supplying a word that its title did not.
    if (some && stillMissing.size === 0) {
      scored.push({
        hit: { page, crumb: describe(page), excerpt: excerptOf(some.text, words, missing.map((i) => words[i])), blockId: some.blockId, lines: 0 },
        rank: 3,
        updated: page.updated_at,
      });
    }
  }
  return scored
    .toSorted((left, right) => left.rank - right.rank || right.updated.localeCompare(left.updated))
    .slice(0, MAX_HITS)
    .map((entry) => entry.hit);
}
