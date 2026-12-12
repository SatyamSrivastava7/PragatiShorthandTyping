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
