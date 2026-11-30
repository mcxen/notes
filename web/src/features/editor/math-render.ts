import { escapeHtml } from "../../core/inline-content";
import type { KatexOptions } from "katex";

/** Past this, the source is shown as text. A page someone else wrote must
 *  not be able to make typesetting run away. */
export const MATH_SOURCE_LIMIT = 20_000;

/** Display or inline math, never trusted, never thrown. `maxSize` caps a
 *  `\rule` in ems; `maxExpand` caps macro expansion (KaTeX's own default).
 *  HTML only: the MathML copy would ride along in the chunk for no reader
 *  here. */
const OPTIONS: KatexOptions = {
  displayMode: true,
  throwOnError: false,
  trust: false,
  strict: "ignore",
  maxSize: 50,
  maxExpand: 1000,
  output: "html",
};

const SHADOW_EXTRA_CSS = [
  ".math-inline-slot{position:absolute;width:0;height:0;overflow:hidden;font-size:0;pointer-events:none;user-select:none}",
  ".math-inline-view{display:inline;line-height:1}",
  ".katex{font-size:1.05em;color:currentColor}",
  ".katex-error{color:var(--text-red,#c93b3b)!important;font-family:var(--notes-font-code,monospace);font-size:.88em}",
  ".math-inline-fallback{font-family:var(--notes-font-code,monospace);font-size:.88em;color:var(--ink-2,inherit)}",
].join("");

export interface MathRenderer {
  renderToString(tex: string, options?: KatexOptions): string;
}

export interface RenderedMath {
  html: string;
  /** Set when the source was not typeset: too long, or KaTeX could not. */
  error?: string;
}

let loading: Promise<MathRenderer> | null = null;
let loaded: MathRenderer | null = null;
let shadowCss = "";
let shadowSheet: CSSStyleSheet | null | undefined;

/** Returns the cached KaTeX renderer synchronously once `loadKatex()` has resolved. */
export function loadedKatex(): MathRenderer | null {
  return loaded;
}

/** KaTeX layout rules prepared for Shadow DOM (fonts stay inherited from document head). */
export function katexShadowCss(): string {
  return shadowCss;
}

/** Shared constructable stylesheet for inline math shadow roots, or null if unsupported/unloaded. */
export function katexShadowSheet(): CSSStyleSheet | null {
  if (shadowSheet !== undefined) return shadowSheet;
  if (!shadowCss) return null;
  if (typeof CSSStyleSheet === "undefined" || !("replaceSync" in CSSStyleSheet.prototype)) {
    shadowSheet = null;
    return null;
  }
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(shadowCss);
  shadowSheet = sheet;
  return sheet;
}

/** The formula chunk, once, the first time a page draws an equation. A
 *  failed fetch is forgotten so the next equation tries again. */
export function loadKatex(): Promise<MathRenderer> {
  loading ??= Promise.all([
    import("katex"),
    import("katex/dist/katex.min.css"),
    import("katex/dist/katex.min.css?inline"),
  ])
    .then(([katex, , inlineCss]) => {
      loaded = katex;
      const raw = typeof (inlineCss as { default?: unknown }).default === "string"
        ? (inlineCss as { default: string }).default
        : "";
      // Fonts live globally in document.head via katex.min.css and pierce Shadow DOM.
      shadowCss = raw.replace(/@font-face\s*\{[^}]*\}/g, "") + SHADOW_EXTRA_CSS;
      return katex;
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** Typeset `source`, or the source itself when it cannot be. Never throws. */
export function renderMath(katex: MathRenderer, source: string, displayMode = true): RenderedMath {
  if (source.length > MATH_SOURCE_LIMIT) {
    return { html: `<span class="katex-error">${escapeHtml(source)}</span>`, error: "too long" };
  }
  try {
    const html = katex.renderToString(source, { ...OPTIONS, displayMode });
    // throwOnError is off: a bad formula comes back as HTML, marked, not thrown.
    if (html.includes("katex-error")) return { html, error: "parse" };
    return { html };
  } catch (error) {
    const message = error instanceof Error ? error.message : "render";
    return { html: `<span class="katex-error">${escapeHtml(source)}</span>`, error: message };
  }
}
