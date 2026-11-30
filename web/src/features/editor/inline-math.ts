import { useEffect, type RefObject } from "react";
import { katexShadowCss, katexShadowSheet, loadedKatex, loadKatex, renderMath } from "./math-render";

const TOKEN = '.mention[data-mention="math"]';

/** Renders every inline equation under `root` inside an open Shadow Root so the
 *  token's light DOM stays the single MENTION_CHAR required by selection and
 *  caret offset math across the editor. */
export function useInlineMath(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = root.current;
    if (!element) return;
    let gone = false;
    let loading = false;
    const painted = new WeakMap<HTMLElement, string>();

    const ensureShell = (token: HTMLElement): { shadow: ShadowRoot; view: HTMLSpanElement } | null => {
      if (typeof token.attachShadow !== "function") return null;
      const shadow = token.shadowRoot ?? token.attachShadow({ mode: "open" });
      let view = shadow.querySelector<HTMLSpanElement>(".math-inline-view");
      if (!view) {
        const doc = token.ownerDocument;
        const slotWrap = doc.createElement("span");
        slotWrap.className = "math-inline-slot";
        slotWrap.setAttribute("aria-hidden", "true");
        slotWrap.appendChild(doc.createElement("slot"));
        view = doc.createElement("span");
        view.className = "math-inline-view";
        shadow.append(slotWrap, view);
      }
      return { shadow, view };
    };

    const applyStyles = (shadow: ShadowRoot) => {
      const sheet = katexShadowSheet();
      if (sheet && "adoptedStyleSheets" in shadow) {
        if (shadow.adoptedStyleSheets[0] !== sheet) shadow.adoptedStyleSheets = [sheet];
        return;
      }
      const css = katexShadowCss();
      if (!css || shadow.querySelector("style")) return;
      const style = shadow.ownerDocument.createElement("style");
      style.textContent = css;
      shadow.prepend(style);
    };

    const paint = () => {
      const katex = loadedKatex();
      let needLoad = false;
      for (const token of element.querySelectorAll<HTMLElement>(TOKEN)) {
        // A page shown in place has its own editor which paints its tokens.
        if (token.closest(".blocks") !== element) continue;
        const tex = token.dataset.tex ?? "";
        if (!tex || (katex && painted.get(token) === tex)) continue;
        const shell = ensureShell(token);
        if (!shell) continue;
        if (katex) {
          applyStyles(shell.shadow);
          shell.view.innerHTML = renderMath(katex, tex, false).html;
          painted.set(token, tex);
          continue;
        }
        needLoad = true;
        const existing = shell.view.firstElementChild;
        if (!existing?.classList.contains("math-inline-fallback") || existing.textContent !== tex) {
          const fallback = token.ownerDocument.createElement("span");
          fallback.className = "math-inline-fallback";
          fallback.textContent = tex;
          shell.view.replaceChildren(fallback);
        }
      }
      if (needLoad && !loading) {
        loading = true;
        loadKatex()
          .then(() => {
            loading = false;
            if (!gone) paint();
          })
          .catch(() => {
            loading = false;
          });
      }
    };

    paint();
    const observer = new MutationObserver(paint);
    observer.observe(element, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-tex"] });
    return () => {
      gone = true;
      observer.disconnect();
    };
  }, [root]);
}
