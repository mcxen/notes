import { useEffect, useRef, useState } from "react";
import { inlinePlainText, MENTION_CHAR, mentionAt } from "../../core/inline-content";
import { imeComposing } from "../../core/keyboard";
import type { Block } from "../../core/types";
import type { AnchorRect } from "../../hooks/useAnchoredPosition";
import { t } from "../../i18n";
import { loadKatex, loadedKatex, renderMath, type MathRenderer } from "./math-render";

/** State for the inline equation popover: adding from "/" / shortcut / selection
 *  over `[from, to)`, or editing an existing math token when `editing` is true. */
export interface InlineMathState {
  blockId: string;
  from: number;
  to: number;
  tex: string;
  initialTex: string;
  editing: boolean;
  anchor: AnchorRect;
}

/** Builds popover state for a selection range `[start, end)` in `block`, editing
 *  the math token if one fills the range or pre-filling from selected words. */
export function inlineMathMenuForRange(block: Block, start: number, end: number, anchor: AnchorRect): InlineMathState {
  const existing = end - start === 1 ? mentionAt(block.content, start) : undefined;
  if (existing?.kind === "math") {
    return { blockId: block.id, from: start, to: end, tex: existing.tex, initialTex: existing.tex, editing: true, anchor };
  }
  const tex = inlinePlainText(block.content).slice(start, end).replaceAll(MENTION_CHAR, "").trim();
  return { blockId: block.id, from: start, to: end, tex, initialTex: tex, editing: false, anchor };
}

/** Popover for creating or editing an inline TeX equation with live KaTeX preview. */
export function InlineMathPopover({
  value,
  editing,
  onChange,
  onSave,
  onRemove,
}: {
  value: string;
  editing: boolean;
  onChange(tex: string): void;
  onSave(): void;
  onRemove(): void;
}) {
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const [katex, setKatex] = useState<MathRenderer | null>(loadedKatex);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    if (editing) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  }, [editing]);

  useEffect(() => {
    if (katex) return;
    let gone = false;
    loadKatex()
      .then((renderer) => { if (!gone) setKatex(renderer); })
      .catch(() => {});
    return () => { gone = true; };
  }, [katex]);

  const trimmed = value.replace(/\r\n?/g, "\n").replace(/\s*\n\s*/g, " ").trim();
  const rendered = trimmed && katex ? renderMath(katex, trimmed, false) : null;

  return (
    <div className="math-popover">
      <textarea
        ref={inputRef}
        className="math-popover__input"
        rows={2}
        spellCheck={false}
        value={value}
        placeholder={t("Enter a TeX equation…")}
        aria-label={t("Inline equation")}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !imeComposing(event)) {
            event.preventDefault();
            onSave();
          }
        }}
      />
      {rendered ? (
        <div className="math-popover__preview" dangerouslySetInnerHTML={{ __html: rendered.html }} />
      ) : trimmed ? (
        <div className="math-popover__preview math-popover__preview--pending">{trimmed}</div>
      ) : (
        <div className="math-popover__preview math-popover__preview--empty">E = mc^2</div>
      )}
      <div className="math-popover__actions">
        {editing ? (
          <button
            type="button"
            className="btn btn--danger"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onRemove}
          >
            {t("Remove")}
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn--primary math-popover__done"
          disabled={!editing && !trimmed}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onSave}
        >
          {t("Done")}
        </button>
      </div>
    </div>
  );
}
