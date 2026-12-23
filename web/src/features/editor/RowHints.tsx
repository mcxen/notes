import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { rectOf, useAnchoredPosition, type AnchorRect } from "../../hooks/useAnchoredPosition";
import { t } from "../../i18n";

type Hint = { anchor: AnchorRect; label: string; shortcut: string };

/** Only the margin control the reader is actually over (or focused on) needs
 * a tooltip. Thousands of invisible Tooltip components used to run effects
 * and schedule timers when opening a long document. Keep the real, labelled
 * buttons in the DOM for pointer, keyboard and assistive technology. */
export function RowHints({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const [hint, setHint] = useState<Hint | null>(null);
  const bubble = useRef<HTMLDivElement | null>(null);
  const { style } = useAnchoredPosition(bubble, hint?.anchor ?? null);
  useEffect(() => {
    const editor = root.current;
    if (!editor) return;
    let current: HTMLElement | null = null;
    let timer = 0;
    let removal: MutationObserver | null = null;
    const button = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>("[data-row-hint]") : null;
      return el?.closest(".blocks") === editor ? el : null;
    };
    const hide = () => {
      window.clearTimeout(timer);
      removal?.disconnect();
      removal = null;
      current = null;
      setHint(null);
    };
    const enter = (event: Event) => {
      const el = button(event.target);
      if (!el || el === current) return;
      hide();
      current = el;
      timer = window.setTimeout(() => {
        if (!editor.contains(el)) return;
        const kind = el.dataset.rowHint;
        const [label, shortcut] = kind === "add" ? [t("Click to add below"), "Alt-click to add above"]
          : kind === "handle" ? [t("Drag to move"), "Click or ⌘/ to open menu"]
            : [t("Show here"), kind === "read-link" ? "Right-click for more" : "Drag to move · right-click for more"];
        setHint({ anchor: rectOf(el), label, shortcut });
        // A remote edit can remove the hovered row without a pointerout.
        removal = new MutationObserver(() => { if (!editor.contains(el)) hide(); });
        removal.observe(editor, { childList: true, subtree: true });
      }, 400);
    };
    const leave = (event: PointerEvent | FocusEvent) => {
      if (current && button(event.target) === current && current !== button(event.relatedTarget)) hide();
    };
    editor.addEventListener("pointerover", enter);
    editor.addEventListener("pointerout", leave);
    editor.addEventListener("focusin", enter);
    editor.addEventListener("focusout", leave);
    editor.addEventListener("pointerdown", hide);
    return () => {
      window.clearTimeout(timer);
      removal?.disconnect();
      editor.removeEventListener("pointerover", enter);
      editor.removeEventListener("pointerout", leave);
      editor.removeEventListener("focusin", enter);
      editor.removeEventListener("focusout", leave);
      editor.removeEventListener("pointerdown", hide);
    };
  }, [root]);
  return hint ? createPortal(
    <div ref={bubble} role="tooltip" className="tooltip is-shown" style={style}>
      <span>{hint.label}</span><kbd>{hint.shortcut}</kbd>
    </div>, document.body,
  ) : null;
}
