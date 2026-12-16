import DOMPurify from "dompurify";

const paraMarkerPattern = () => /\[\[PARA?\]?\]?|\[\[PAR\]?/g;

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * Keep rich shorthand markup intact while translating legacy internal
 * paragraph tokens for display. Plain-text legacy content is escaped first.
 */
export function sanitizeShorthandContentHtml(content: string | null | undefined): string {
  const source = content || "";
  if (!source) return "";

  const containsHtml = /<[a-z][^>]*>/i.test(source);
  let html: string;

  if (containsHtml) {
    html = source.replace(paraMarkerPattern(), "<br/><br/>");
  } else if (paraMarkerPattern().test(source)) {
    html = source
      .split(paraMarkerPattern())
      .map((paragraph) => `<p>${paragraph ? escapeHtml(paragraph) : "<br/>"}</p>`)
      .join("");
  } else {
    html = escapeHtml(source).replace(/\r\n?|\n/g, "<br/>");
  }

  return DOMPurify.sanitize(html, {
    ADD_ATTR: ["data-shorthand-editor-root"],
  });
}

/**
 * Give shorthand source a justified fallback without overriding alignments
 * already set on the editor root or on individual paragraphs.
 */
export function withDefaultShorthandAlignment(
  content: string,
  alignment: "left" | "center" | "right" | "justify" = "justify",
): string {
  const container = document.createElement("div");
  container.innerHTML = content || "";

  const persistedRoot = container.firstElementChild as HTMLElement | null;
  if (persistedRoot?.dataset.shorthandEditorRoot === "true") {
    if (!persistedRoot.style.textAlign) persistedRoot.style.textAlign = alignment;
    return container.innerHTML;
  }

  const wrapper = document.createElement("div");
  wrapper.dataset.shorthandEditorRoot = "true";
  wrapper.style.textAlign = alignment;
  while (container.firstChild) wrapper.appendChild(container.firstChild);
  container.appendChild(wrapper);
  return container.innerHTML;
}
