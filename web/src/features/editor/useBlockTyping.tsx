import type { ClipboardEvent } from "react";
import { t } from "../../i18n";
import { caretAnchor } from "../../hooks/useAnchoredPosition";
import { createId } from "../../core/ids";
import {
  concatInlineContent,
  inlineFromText,
  inlinePlainText,
  insertMention,
  isWebAddress,
  replaceRange,
  sliceInlineContent,
  splitInlineContent,
} from "../../core/inline-content";
import type { Block, BlockMutation, BlockTree, InlineContent, Mention } from "../../core/types";
import type { HistoryFocus } from "../../core/workspace-history";
import { markdownShortcut } from "./adapters";
import { isSourceBlock } from "./block-registry";
import { plainTextToFragment, readBlocks, type CopiedBlocks } from "./block-clipboard";
import { codeLanguage, lastCodeLanguage, PLAIN_TEXT, rememberCodeLanguage } from "./code-highlight";
import { detectCodeLanguage } from "./detect-language";
import { consumeClipboardMatch, takeClipboardItem } from "./clipboard-store";
import { readGrid } from "./table-clipboard";
import {
  applyEditorTransaction,
  embedPage,
  insertBlockAfter,
  lineIsOnlyLink,
  newColumns,
  pageFromBlocks,
  pasteFragment,
  updateBlockContent,
  updateBlockFields,
  type EditorTransaction,
} from "./editor-commands";
import { collapseInlineMarkdown, mentionQueryAt, resumeTyping, slashQueryAt } from "./inline-markdown";
import { mentionItems, pageFromLink, type MentionItem } from "./mentions";
import { linkifyContent, linkTypedAddress } from "../../core/autolink";
import { embedFromUrl } from "../../core/embeds";
import { caretOffset, caretRect, editableWithin, placeCaretNear, selectionOffsets } from "./selection";
import { slashCommands, type Command } from "./SlashMenu";
import { newDatabaseConfig } from "../database/database-model";
import { createBlock, orderedBlocks } from "../../core/block-tree";
import { newSimpleTable } from "../../core/simple-table";
import { markFreshTable, tableEntryCell } from "./SimpleTable";
import { markFresh } from "../database/fresh";
import type { Editor, PendingFocus } from "./editor-state";
import type { ImageSlot } from "./html-paste";
import type { ClipboardPayload } from "../../platform/mygo";

/** What a new Mermaid diagram starts as: a flowchart, to change. */
const MERMAID_SAMPLE = "flowchart LR\n  A[Idea] --> B{Worth doing?}\n  B -- Yes --> C[Build it]\n  B -- No --> D[Write it down]";
import { settleImages } from "./paste-images";
import type { useMedia } from "./useMedia";

/* The content with an arrow in place of the "->" or "<-" just typed before
   the caret, or null. Not inside inline code. */
function typedArrow(content: InlineContent, caret: number): InlineContent | null {
  const text = inlinePlainText(content);
  const typed = text.slice(Math.max(0, caret - 2), caret);
  const arrow = typed === "->" ? "→" : typed === "<-" ? "←" : null;
  if (!arrow || sliceInlineContent(content, caret - 2, caret).some((run) => run.marks?.code)) return null;
  return replaceRange(content, caret - 2, caret, arrow);
}

function caretAt(pageId: string, blockId: string, offset: number): HistoryFocus {
  return { kind: "text", pageId, ranges: [{ blockId, start: offset, end: offset }] };
}

function fileFromBase64(data: string, name: string, type: string): File {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type });
}

/** Typing in a block: what is typed, and what it turns into — Markdown
 *  that writes a heading or a list, "/" and "@" and "[[" opening their
 *  menus, an arrow for "->" — what is pasted into it, the slash commands,
 *  and the caret going on past a line into the next. */
export function blockTyping(editor: Editor & Pick<ReturnType<typeof useMedia>, "placeFiles" | "latestTree">) {
  const {
    page, tree, rows, embed, blocksRef, pagesRef, caretX, slash, setSlash, setSlashIndex, slashDismissed, mention,
    setMention, setMentionIndex, mentionDismissed, setFormat, resume, pendingTextSelection, ownerOf, createPage,
    checkpointHistory, annotateHistory, execute, runReplace, replaceSelection, applyMarkToBlocks, placeFiles,
    pastedBlocks, adoptCutPages, offerCard, latestTree, toast,
  } = editor;

  /** The pictures a pasted web page named, fetched behind the paste: each
   *  replaces the line that stands for it — its words as a link — unless that
   *  line was changed meanwhile. Those that cannot be had stay links, and the
   *  person is told how many. */
  const settlePastedImages = (images: readonly ImageSlot[]) => {
    if (!images.length) return;
    void settleImages(
      images,
      (image) => {
        const block = latestTree().by_id[image.blockId];
        return Boolean(block) && inlinePlainText(block.content) === image.label;
      },
      (file, image) => placeFiles([file], { kind: "line", blockId: image.blockId, edge: "fill" }),
    ).then((missed) => {
      if (missed) toast(t("{n} picture(s) could not be downloaded and stay as links.", { n: missed }));
    });
  };

  /* ── Block editing ──────────────────────────────────────────────────── */

  const openSlash = (block: Block, element: HTMLElement, from: number, query: string) => {
    const rect = caretRect(element);
    setSlash((current) => ({
      blockId: block.id,
      from,
      query,
      anchor: current?.blockId === block.id && current.from === from
        ? current.anchor
        : caretAnchor(rect),
    }));
    setSlashIndex(0);
  };

  const onBlockChange = (block: Block, typed: InlineContent, text: string, element: HTMLElement, composing: boolean) => {
    setFormat(null);
    const caret = caretOffset(element);

    // Straight after `*word*` collapses, the browser types into the new
    // italic run. What is typed there gets back the marks from before the
    // delimiters, and the block is drawn again — or, while an input method is
    // composing, once it lets go (InlineEditor draws it then).
    let content = typed;
    let redraw: PendingFocus | undefined;
    const pending = resume.current;
    if (pending) {
      const resumed = pending.blockId === block.id ? resumeTyping(pending, typed, caret) : null;
      if (resumed) content = resumed.content;
      if (resumed?.changed && !composing) redraw = { id: block.id, start: caret, force: true };
      if (!resumed || !composing) resume.current = null;
    }

    // `-`, `#`, `1.`, `[]`, `>>`… and then a space: a line that was exactly the
    // trigger and now has the space after it. (Not a line that lost a character
    // and came to end in one, as "- x" does at Backspace.)
    const lineBefore = inlinePlainText(block.content);
    const lineNow = element.textContent ?? "";
    if (!composing && block.kind === "text" && /[ \u00a0\u3000]$/.test(lineNow)
      && lineNow.slice(0, -1) === lineBefore && applyBlockShortcut(block, element, content)) {
      return;
    }

    // "->" and "<-" become arrows as they are typed, as in Notion — and ⌘Z
    // gives the two characters back.
    const arrow = isSourceBlock(block.kind) ? null : typedArrow(content, caret);
    if (arrow) {
      execute(updateBlockContent(tree, block.id, content));
      checkpointHistory(caretAt(page.id, block.id, caret));
      execute(updateBlockContent(tree, block.id, arrow), { id: block.id, start: caret - 1, force: true });
      setSlash(null);
      return;
    }

    const collapsedMarkdown = isSourceBlock(block.kind) ? null : collapseInlineMarkdown(content, caret);
    if (collapsedMarkdown) {
      // The characters as typed are a step of their own, so ⌘Z turns the
      // formatting back into them — the way Notion's undo does.
      execute(updateBlockContent(tree, block.id, content));
      checkpointHistory(caretAt(page.id, block.id, caret));
      execute(updateBlockContent(tree, block.id, collapsedMarkdown.content), {
        id: block.id,
        start: collapsedMarkdown.caret,
        force: true,
      });
      resume.current = collapsedMarkdown.resume ? { blockId: block.id, ...collapsedMarkdown.resume } : null;
      setSlash(null);
      return;
    }

    // A web address becomes a link as the space after it is typed, as in
    // Notion — and ⌘Z gives it back as the words it was typed as. Not while
    // an input method is still composing: that space may be one of its own.
    const linkedAddress = isSourceBlock(block.kind) || composing ? null : linkTypedAddress(content, caret);
    if (linkedAddress) {
      execute(updateBlockContent(tree, block.id, content));
      checkpointHistory(caretAt(page.id, block.id, caret));
      execute(updateBlockContent(tree, block.id, linkedAddress), { id: block.id, start: caret, force: true });
      setSlash(null);
      return;
    }

    execute(updateBlockContent(tree, block.id, content), redraw);
    const query = isSourceBlock(block.kind) || block.kind === "file" ? null : slashQueryAt(text, caret);
    const dismissed = slashDismissed.current;
    let slashOpen = false;
    if (!query) {
      slashDismissed.current = null;
      setSlash(null);
    } else if (dismissed?.blockId === block.id && dismissed.from === query.from) {
      setSlash(null);
    } else if (/\s$/.test(query.query) && !slashCommands(query.query).length) {
      slashDismissed.current = { blockId: block.id, from: query.from };
      setSlash(null);
    } else {
      openSlash(block, element, query.from, query.query);
      slashOpen = true;
    }

    /* `@` and `[[` open the mention menu the same way. An `@` typed in
       passing — "meet @ 5", "@everyone " with no such page — lets go at the
       next space; `[[` is only ever typed to link, so it stays for a name
       with spaces in it until Escape. */
    const found = slashOpen || isSourceBlock(block.kind) ? null : mentionQueryAt(text, caret);
    const waved = mentionDismissed.current;
    if (!found) {
      mentionDismissed.current = null;
      setMention(null);
    } else if (waved?.blockId === block.id && waved.from === found.from) {
      setMention(null);
    } else if (found.trigger === "@" && /\s$/.test(found.query)
      && !mentionItems(found.query, "@", pagesRef.current, page.id).some((item) => item.kind !== "new")) {
      mentionDismissed.current = { blockId: block.id, from: found.from };
      setMention(null);
    } else {
      const rect = caretRect(element);
      setMention((current) => ({
        blockId: block.id,
        from: found.from,
        query: found.query,
        trigger: found.trigger,
        anchor: current?.blockId === block.id && current.from === found.from
          ? current.anchor
          : caretAnchor(rect),
      }));
      setMentionIndex(0);
    }
  };

  /** Puts the chosen page or date where `@query` (or `[[query`) was typed —
   *  making the page first, when it is a new one. What was typed stays a
   *  step of its own, so ⌘Z gives it back, as Notion's undo does. */
  const chooseMention = (block: Block, item: MentionItem) => {
    const current = tree.by_id[block.id];
    if (!mention || !current) return;
    let target: Mention;
    if (item.kind === "page") target = { kind: "page", page_id: item.page.id };
    else if (item.kind === "date") target = { kind: "date", date: item.date };
    else {
      const created = createPage(ownerOf(block.id), "document", { select: false, title: item.title });
      if (!created) return;
      target = { kind: "page", page_id: created };
    }
    const end = mention.from + mention.trigger.length + mention.query.length;
    const inserted = insertMention(current.content, mention.from, end, target);
    setMention(null);
    checkpointHistory(caretAt(page.id, block.id, end));
    execute(updateBlockContent(tree, block.id, inserted.content), { id: block.id, start: inserted.caret, force: true });
  };

  /** `# `, `- `, `1. `, `[] `, `> `, `"` — applied on the space that closes
   *  the trigger, and only when the caret is at the end of an untouched
   *  paragraph. */
  const applyBlockShortcut = (block: Block, element: HTMLElement, typed?: InlineContent): boolean => {
    if (block.kind !== "text") return false;
    const whole = element.textContent ?? "";
    // `typed`: the line as the browser already wrote it, the space in it. That is
    // how a space arrives from an input method (a Chinese one gives the Space key
    // no keydown of its own), a phone's keyboard or a text expansion.
    const text = typed ? whole.replace(/[ \u00a0\u3000]$/, "") : whole;
    if (typed && text === whole) return false;
    if (caretOffset(element) !== whole.length) return false;
    const shortcut = markdownShortcut(text);
    if (!shortcut) return false;
    // A fence that names its language (```python) sets it — and is the
    // language the next code block starts in, as one picked from the menu is.
    if (shortcut.language) rememberCodeLanguage(shortcut.language);
    const converted = updateBlockFields(tree, block.id, {
      kind: shortcut.kind,
      content: [],
      checked: shortcut.kind === "todo" ? shortcut.checked ?? false : undefined,
      language: shortcut.kind === "code" ? shortcut.language ?? lastCodeLanguage() : undefined,
    });
    const inserted = shortcut.kind === "divider" ? insertBlockAfter(tree, block.id, createId("block")) : null;
    if (!converted || (shortcut.kind === "divider" && !inserted)) return false;
    // The space that set the shortcut off is written first, as typing, so ⌘Z
    // gives back "# " rather than a heading — the way Notion's undo does.
    execute(updateBlockContent(tree, block.id, typed ?? replaceRange(block.content, text.length, text.length, " ")));
    annotateHistory("insert");
    checkpointHistory(caretAt(page.id, block.id, text.length + 1));
    element.innerHTML = "";
    if (inserted) {
      execute({ mutations: [...converted.mutations, ...inserted.mutations], focus: inserted.focus });
    } else {
      execute(converted, { id: block.id, start: 0, force: true });
    }
    setSlash(null);
    return true;
  };

  const currentRangeForBlock = (targetBlock: Block, explicitRange?: { start: number; end: number }): { start: number; end: number } => {
    if (explicitRange) return explicitRange;
    const element = editableWithin(blocksRef.current, targetBlock.id);
    if (element) {
      const selected = selectionOffsets(element);
      if (selected) return selected;
      const caret = caretOffset(element);
      return { start: caret, end: caret };
    }
    const end = inlinePlainText(targetBlock.content).length;
    return { start: end, end };
  };

  const commitPastedFragment = (
    base: BlockTree,
    cleared: BlockMutation[],
    targetId: string,
    pasteRange: { start: number; end: number },
    pasted: { incoming: CopiedBlocks | null; fragment: BlockTree; images: ImageSlot[] },
    rawPlain: string,
  ): boolean => {
    const transaction = pasteFragment(base, targetId, pasteRange, pasted.fragment, () => createId("block"));
    if (!transaction) return false;
    adoptCutPages(pasted.incoming, pasted.fragment, targetId);
    setFormat(null);
    setSlash(null);
    const focus = transaction.focus;
    // The line the caret was in changed under it, and so may the block the
    // caret ends in: both are redrawn before the caret is placed.
    if (focus) {
      pendingTextSelection.current = {
        ranges: [{ blockId: focus.id, start: focus.offset, end: focus.offset }],
        forceIds: [targetId, focus.id],
      };
    }
    consumeClipboardMatch(rawPlain);
    execute({ mutations: [...cleared, ...transaction.mutations] });
    settlePastedImages(pasted.images);
    return true;
  };

  /** Pastes plain text at the caret or selection, removing every inline mark
   *  and avoiding Markdown/link interpretation. */
  const pastePlainText = (block: Block, text: string, targetRange?: { start: number; end: number }) => {
    const live = latestTree();
    const target = live.by_id[block.id] ?? block;
    const range = currentRangeForBlock(target, targetRange);
    if (isSourceBlock(target.kind)) {
      const normalized = text.replace(/\r\n?/g, "\n");
      const code = inlinePlainText(target.content);
      const next = code.slice(0, range.start) + normalized + code.slice(range.end);
      /* Code pasted into a block that has no language yet — or one left
         plain, with nothing in it — has its language read from the code. A
         language the block was given stays: it was chosen. One step of undo
         brings back the words and the language together. */
      const unset = !target.language || (codeLanguage(target.language).id === PLAIN_TEXT && !code.trim());
      const detected = target.kind === "code" && unset ? detectCodeLanguage(next) : null;
      const updated = detected
        ? updateBlockFields(live, target.id, { content: inlineFromText(next), language: detected })
        : updateBlockContent(live, target.id, inlineFromText(next));
      execute(updated, { id: target.id, start: range.start + normalized.length, force: true });
      consumeClipboardMatch(text);
      return;
    }

    const fragment = plainTextToFragment(text, () => createId("block"));
    if (fragment) {
      let base = live;
      let cleared: BlockMutation[] = [];
      let targetId = target.id;
      let pasteRange = range;
      const across = replaceSelection();
      if (across?.focus) {
        base = applyEditorTransaction(live, across);
        cleared = across.mutations;
        targetId = across.focus.id;
        pasteRange = { start: across.focus.offset, end: across.focus.offset };
      }
      commitPastedFragment(base, cleared, targetId, pasteRange, { incoming: null, fragment: fragment.tree, images: fragment.images }, text);
      return;
    }

    const normalized = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
    const line = /\n/.test(normalized) ? normalized.replace(/\n+/g, " ") : normalized;
    const across = replaceSelection(inlineFromText(line));
    if (across) {
      consumeClipboardMatch(text);
      runReplace(across);
      return;
    }
    if (!line && range.start === range.end) return;
    const [left] = splitInlineContent(target.content, range.start);
    const [, right] = splitInlineContent(target.content, range.end);
    const nextContent = concatInlineContent(concatInlineContent(left, inlineFromText(line)), right);
    setFormat(null);
    consumeClipboardMatch(text);
    execute(updateBlockContent(live, target.id, nextContent), { id: target.id, start: range.start + line.length, force: true });
  };

  /** Pastes structured clipboard data (files, links, HTML/Markdown blocks, or
   *  single-line text) without ever letting raw browser HTML into the DOM. */
  const pasteClipboardData = (
    block: Block,
    data: Pick<DataTransfer, "getData"> & { files: FileList | readonly File[] },
    targetRange?: { start: number; end: number },
  ) => {
    const live = latestTree();
    const target = live.by_id[block.id] ?? block;
    // Code and an equation take what is pasted as their own characters, lines
    // and indentation intact — never as blocks, and never as the markup a
    // browser would paste.
    if (isSourceBlock(target.kind)) {
      pastePlainText(target, data.getData("text/plain"), targetRange);
      return;
    }
    const range = currentRangeForBlock(target, targetRange);
    // A picture or file on the clipboard — a screenshot, an image copied from
    // a web page — is uploaded as a block. Copied text that also carries a
    // picture of itself (a spreadsheet's cells) is pasted as the text.
    const pastedFiles = [...data.files];
    const pastedText = data.getData("text/plain").trim();
    const pastedHtml = data.getData("text/html");
    if (pastedFiles.length && !readBlocks(data)
      && (!pastedText || (/<img\b/i.test(pastedHtml) && !pastedHtml.replace(/<[^>]*>/g, "").trim()))) {
      consumeClipboardMatch("");
      /* Pictures stand among the words at the caret, as in Google Docs; an
         empty line — a list item's too — takes them as its own. A file, or a
         caption's caret, puts each on a line of its own after this one. */
      const blank = !inlinePlainText(target.content) && (target.kind !== "file" || !target.file);
      if (blank) {
        void placeFiles(pastedFiles, { kind: "line", blockId: target.id, edge: "fill" });
      } else if (target.kind === "file") {
        void placeFiles(pastedFiles, { kind: "line", blockId: target.id, edge: "after" });
      } else {
        void placeFiles(pastedFiles, { kind: "words", blockId: target.id, ...range });
      }
      return;
    }
    // A link to a page of this workspace — a block is a page — pasted on its
    // own, mentions it: what Notion offers first for a page link.
    const linked = pageFromLink(data.getData("text/plain"), pagesRef.current, window.location);
    if (linked && range.start === range.end && !replaceSelection()) {
      consumeClipboardMatch(data.getData("text/plain"));
      const inserted = insertMention(target.content, range.start, range.start, { kind: "page", page_id: linked });
      execute(updateBlockContent(live, target.id, inserted.content), { id: target.id, start: inserted.caret, force: true });
      return;
    }
    // A link pasted over selected words links them, as in Notion.
    const url = data.getData("text/plain").trim();
    if (range.start !== range.end && isWebAddress(url)) {
      consumeClipboardMatch(url);
      applyMarkToBlocks([{ blockId: target.id, start: range.start, end: range.end }], "link", url);
      return;
    }
    const pasted = pastedBlocks(data);
    if (!pasted) {
      const plain = data.getData("text/plain");
      consumeClipboardMatch(plain);
      const across = replaceSelection(linkifyContent(inlineFromText(plain)));
      if (across) {
        runReplace(across);
        return;
      }
      const line = plain.replace(/\r?\n$/, "");
      if (!line && range.start === range.end) return;
      const inserted = replaceRange(target.content, range.start, range.end, line);
      const withLinks = linkifyContent(inserted, range.start, range.start + line.length);
      setFormat(null);
      execute(updateBlockContent(live, target.id, withLinks), { id: target.id, start: range.start + line.length, force: true });
      // A link that makes a card, pasted onto an empty line: its card is
      // offered, the link kept if it is not taken.
      const href = withLinks.find((run) => run.marks?.link)?.marks?.link;
      if (href && !inlinePlainText(target.content).trim() && embedFromUrl(href) && lineIsOnlyLink({ ...target, content: withLinks }, href)) {
        offerCard(target.id, href);
      }
      return;
    }
    let base = live;
    let cleared: BlockMutation[] = [];
    let targetId = target.id;
    let pasteRange = range;
    const across = replaceSelection();
    if (across?.focus) {
      base = applyEditorTransaction(live, across);
      cleared = across.mutations;
      targetId = across.focus.id;
      pasteRange = { start: across.focus.offset, end: across.focus.offset };
    }
    commitPastedFragment(base, cleared, targetId, pasteRange, pasted, data.getData("text/plain"));
  };

  /** Pastes a ClipboardPayload read from OS/Browser clipboard into a block. */
  const pasteClipboardPayload = (block: Block, payload: ClipboardPayload, targetRange?: { start: number; end: number }) => {
    const files = payload.kind === "image" && payload.image
      ? [fileFromBase64(payload.image, payload.imageName || "clipboard.png", payload.imageType || "image/png")]
      : [];
    const html = payload.html ?? "";
    const text = payload.text ?? "";
    pasteClipboardData(block, {
      files,
      getData: (type: string) => (type === "text/html" ? html : type === "text/plain" ? text : ""),
    }, targetRange);
  };

  /* Pasting blocks at the caret: see `pasteFragment` for where each lands. A
     selection across blocks goes first, as if deleted, and a code block takes
     everything as its own text. Single-line plain text is still committed by
     Notes so external HTML or inline styles cannot leak into contentEditable. */
  const onBlockPaste = (block: Block, event: ClipboardEvent<HTMLElement>) => {
    event.preventDefault();
    const range = selectionOffsets(event.currentTarget) ?? { start: caretOffset(event.currentTarget), end: caretOffset(event.currentTarget) };
    if (editor.pastePlainNext.current) {
      editor.pastePlainNext.current = false;
      pastePlainText(block, event.clipboardData.getData("text/plain"), range);
      return;
    }
    pasteClipboardData(block, event.clipboardData, range);
  };

  /** Adopts the currently previewed clipboard item into an empty paragraph. */
  const adoptClipboard = async (block: Block): Promise<void> => {
    const ghost = editor.clipboardGhost;
    if (!ghost || ghost.blockId !== block.id || editor.adoptingClip.current) return;
    editor.adoptingClip.current = true;
    try {
      const payload = await takeClipboardItem(ghost.item.id);
      if (!payload) return;
      const live = latestTree();
      const target = live.by_id[block.id];
      if (!target || target.kind !== "text" || inlinePlainText(target.content)) return;

      if (payload.kind === "image" && payload.image) {
        const file = fileFromBase64(payload.image, payload.imageName || "clipboard.png", payload.imageType || "image/png");
        await placeFiles([file], { kind: "line", blockId: target.id, edge: "fill" });
        return;
      }

      const plain = payload.text ?? "";
      const html = payload.html ?? "";
      const linked = pageFromLink(plain, pagesRef.current, window.location);
      if (linked) {
        const inserted = insertMention(target.content, 0, 0, { kind: "page", page_id: linked });
        execute(updateBlockContent(live, target.id, inserted.content), { id: target.id, start: inserted.caret, force: true });
        return;
      }

      const syntheticData = {
        getData: (type: string) => (type === "text/html" ? html : type === "text/plain" ? plain : ""),
      };

      if (payload.kind === "text" && plain.includes("\n")) {
        const norm = plain.replace(/\r\n?/g, "\n").replace(/\n$/, "");
        if (!readGrid(syntheticData, false) && !/^\s*```/.test(norm)) {
          const lang = detectCodeLanguage(norm);
          if (lang) {
            execute(
              updateBlockFields(live, target.id, { kind: "code", language: lang, content: inlineFromText(norm) }),
              { id: target.id, start: norm.length, force: true },
            );
            return;
          }
        }
      }

      const pasted = pastedBlocks(syntheticData);
      if (pasted) {
        const transaction = pasteFragment(live, target.id, { start: 0, end: 0 }, pasted.fragment, () => createId("block"));
        if (transaction) {
          setFormat(null);
          setSlash(null);
          const focus = transaction.focus;
          if (focus) pendingTextSelection.current = { ranges: [{ blockId: focus.id, start: focus.offset, end: focus.offset }], forceIds: [target.id, focus.id] };
          execute({ mutations: transaction.mutations });
          settlePastedImages(pasted.images);
          return;
        }
      }

      const line = plain.replace(/\r?\n$/, "");
      if (!line) return;
      const inserted = inlineFromText(line);
      const withLinks = linkifyContent(inserted, 0, line.length);
      execute(updateBlockContent(live, target.id, withLinks), { id: target.id, start: line.length, force: true });
      const href = withLinks.find((run) => run.marks?.link)?.marks?.link;
      if (href && embedFromUrl(href) && lineIsOnlyLink({ ...target, content: withLinks }, href)) {
        offerCard(target.id, href);
      }
    } finally {
      editor.adoptingClip.current = false;
    }
  };

  /** The next line on from `blockId` that takes the caret — its own words, or
   *  the first (or last) line of a block shown in it — past lines that take
   *  none: a divider, a sub-page's row, a folded block. */
  const nextEditable = (blockId: string, direction: -1 | 1): HTMLElement | null => {
    const container = blocksRef.current;
    for (let position = rows.findIndex((row) => row.block.id === blockId) + direction; position >= 0 && position < rows.length; position += direction) {
      const target = rows[position].block.id;
      // A table is entered at the cell of its first (or last) row under the
      // caret.
      if (rows[position].block.kind === "table") {
        const drawn = container?.querySelector(`[data-block-id="${CSS.escape(target)}"]`);
        const cell = drawn ? tableEntryCell(drawn, direction, caretX.current) : null;
        if (cell) return cell;
        continue;
      }
      const shown = [...(container?.querySelectorAll<HTMLElement>(`[data-block-id="${CSS.escape(target)}"] > .mount .block__editable`) ?? [])];
      const next = editableWithin(container, target) ?? (direction === 1 ? shown[0] : shown.at(-1));
      if (next) return next;
    }
    return null;
  };

  const moveCaret = (block: Block, direction: -1 | 1, element: HTMLElement): boolean => {
    const rect = caretRect(element);
    if (rect) caretX.current = rect.left;
    const next = nextEditable(block.id, direction);
    // Past the edge of a block shown here from another page: on into the page.
    if (!next) return embed?.mount?.caretOut(direction, caretX.current) ?? false;
    placeCaretNear(next, caretX.current, direction === 1 ? "top" : "bottom");
    return true;
  };

  /* ── Slash commands ─────────────────────────────────────────────────── */

  const runCommand = (block: Block, command: Command) => {
    if (!slash) return;
    const stripped = replaceRange(block.content, slash.from, slash.from + 1 + slash.query.length, "");
    setSlash(null);

    if (command.action === "time") {
      // The picker takes the words typed after the "/" when it inserts.
      editor.openTimeMenu({ blockId: block.id, from: slash.from, to: slash.from + 1 + slash.query.length, anchor: slash.anchor });
      return;
    }
    if (command.action === "inline-math") {
      editor.openInlineMath({
        blockId: block.id,
        from: slash.from,
        to: slash.from + 1 + slash.query.length,
        tex: "",
        initialTex: "",
        editing: false,
        anchor: slash.anchor,
      });
      return;
    }

    if (command.action === "mermaid") {
      // A code block of Mermaid with a flowchart to change: in place of the line
      // when the command was all it held, else after it.
      const sample = inlineFromText(MERMAID_SAMPLE);
      const empty = !inlinePlainText(stripped);
      const target = empty ? block.id : createId("block");
      const mutations: BlockMutation[] = [];
      if (empty) {
        mutations.push({ action: "put", block: { ...block, kind: "code", content: sample, language: "mermaid", checked: undefined } });
      } else {
        const inserted = insertBlockAfter(tree, block.id, target, "code");
        if (!inserted) return;
        const made = (inserted.mutations[0] as Extract<BlockMutation, { action: "put" }>).block;
        mutations.push({ action: "put", block: { ...block, content: stripped } }, { action: "put", block: { ...made, content: sample, language: "mermaid" } });
      }
      execute({ mutations }, { id: target, start: MERMAID_SAMPLE.length, force: true });
      return;
    }
    if (command.action === "columns") {
      // The line becomes the columns when the command was all it held, else
      // they go in after it; the caret goes to the first column's line.
      const line = { mutations: [{ action: "put" as const, block: { ...block, content: stripped } }] };
      const made = newColumns(applyEditorTransaction(tree, line), block.id, command.count ?? 2, () => createId("block"));
      if (!made) {
        toast(t("Columns cannot be put inside columns."));
        return;
      }
      execute({ mutations: [...line.mutations, ...made.transaction.mutations] }, { id: made.focusId, start: 0, force: true });
      return;
    }
    if (command.action) {
      const ids = { embed: createId("block"), trailing: createId("block") };
      if (command.action === "database-inline") {
        // Drawn right here, so it must not take the reader away: the new
        // database is created unselected and asks for its name in place.
        const created = createPage(ownerOf(block.id), "database", {
          select: false,
          database: newDatabaseConfig(command.view ?? "table", createId("view"), () => createId("property")),
        });
        if (!created) return;
        markFresh(created);
        execute(embedPage(tree, block.id, created, stripped, ids, { shown: true, database: true }));
        return;
      }
      // A child page or a full-page database opens as it is made, the way
      // Notion's do, and leaves a link to itself behind.
      const created = createPage(ownerOf(block.id), command.action === "page" ? "document" : "database");
      if (!created) return;
      execute(embedPage(tree, block.id, created, stripped, ids, { database: command.action !== "page" }));
      return;
    }

    if (!command.kind) return;
    const target = command.kind;
    /* /table: the line becomes a table when the command was all it held,
       else one goes in after it; its first cell takes the caret, and a line
       follows it when it would end the page. */
    if (target === "table") {
      const tableId = inlinePlainText(stripped) ? createId("block") : block.id;
      const table = newSimpleTable(3, 2, (kind) => createId(kind === "column" ? "col" : "row"));
      const mutations: BlockMutation[] = [];
      if (tableId === block.id) {
        mutations.push({ action: "put", block: createBlock(block.id, "table", { parent_id: block.parent_id, order: block.order, table }) });
      } else {
        const inserted = insertBlockAfter(tree, block.id, tableId, "table");
        if (!inserted) return;
        const made = (inserted.mutations[0] as Extract<BlockMutation, { action: "put" }>).block;
        mutations.push({ action: "put", block: { ...block, content: stripped } }, { action: "put", block: { ...made, table } });
      }
      const placed = applyEditorTransaction(tree, { mutations });
      const parentId = placed.by_id[tableId]?.parent_id ?? null;
      if (orderedBlocks(placed, parentId).at(-1)?.id === tableId) {
        const trailing = insertBlockAfter(placed, tableId, createId("block"));
        if (trailing) mutations.push(...trailing.mutations);
      }
      markFreshTable(tableId);
      execute({ mutations });
      return;
    }
    // "/block": the paragraph becomes a block of its own, words and all.
    if (target === "page") {
      const stripping: EditorTransaction = { mutations: [{ action: "put", block: { ...block, content: stripped } }] };
      const wrapped = pageFromBlocks(applyEditorTransaction(tree, stripping), [block.id], createId("page"));
      execute(
        { mutations: [...stripping.mutations, ...(wrapped?.transaction?.mutations ?? [])] },
        { id: block.id, start: slash.from, force: true },
      );
      return;
    }
    // A to-do or a callout: the line becomes one, words and all.
    execute(updateBlockFields(tree, block.id, {
      kind: target,
      // An equation keeps the line's words as plain TeX, marks dropped.
      content: target === "math" ? inlineFromText(inlinePlainText(stripped)) : stripped,
      checked: target === "todo" ? false : undefined,
    }), { id: block.id, start: slash.from, force: true });
  };

  return { onBlockChange, chooseMention, applyBlockShortcut, onBlockPaste, pastePlainText, pasteClipboardData, pasteClipboardPayload, adoptClipboard, nextEditable, moveCaret, runCommand };
}

/** What typing hands the keys: the menus' choices, the caret across lines. */
export type BlockTyping = ReturnType<typeof blockTyping>;
