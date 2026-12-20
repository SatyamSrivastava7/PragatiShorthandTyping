---
name: Text comparison architecture
description: How word alignment/mistake-counting is shared across test types and flows in the typing/shorthand platform.
---

Legacy test types (typing, shorthand, allahabad-hc, pitman) compute mistakes via the same underlying word-alignment pipeline in `client/src/lib/utils.ts`:
- `calculateTypingMetrics` (used by typing, allahabad-hc) and `calculateShorthandMetrics` (used by shorthand, pitman) both funnel through `getTypingAlignment` / `alignWordsDP` / `alignWordsWindowed`, which all call `normalizeForComparison`.
- Result review (`ResultTextAnalysis.tsx`) and PDF generation (`generateResultPDF`) reuse these same exported functions rather than duplicating comparison logic.
- For shared legacy result views and PDFs, prefer stored clean original/typed snapshots when present; display text can contain rich-text markup and paragraph tokens absent from scoring inputs.
- The server (`server/routes.ts`) does not recompute alignment itself — it trusts mistake counts computed client-side at submission time.
- Shorthand submission, result review, PDF generation, and `server/scripts/regenerate-results.ts` use `calculateShorthandResultMetrics`; the latest-results script therefore picks up current shorthand rules automatically.
- High Court uses its dedicated server scorer and must be updated/tested separately from the legacy helper.

**Rule:** `normalizeForComparison` applies NFC normalization before comparing words.

**Why:** Hindi (Devanagari) text can encode visually identical words with different Unicode sequences; NFC avoids false mistakes and leaves English/ASCII unchanged.

**How to apply:** Preserve NFC normalization when changing the shared aligner.

**Rule:** Shared legacy result views and PDFs align the stored clean text snapshots when available and use formatted text only for rendering.

**Why:** Display HTML and `[[PARA]]` markers can make highlights diverge from the stored score, especially around repeated words.

**How to apply:** Keep shared legacy comparison displays on clean snapshots and preserve the separate High Court server alignment path. For shorthand, paragraph layout in result previews and PDFs is display-only: derive it from the stored formatted original and typed text without changing score inputs or metric calculations. A full stop typed instead of a comma counts 0.5; a comma typed instead of a full stop counts 1; standalone full-stop changes count 1; comma-only scoring stays as before. Update and test the shared metrics, result displays, separate High Court scorer, and `server/scripts/regenerate-results.ts` when changing punctuation rules.

**Rule:** Preserve shorthand source formatting as sanitized rich HTML, including paragraph spacing, indentation, tabs, and editor-level font/line styles; extract plain scoring text separately.

**Why:** Admin formatting must survive upload, editing, assessment, and result views without adding words or mistakes.

**How to apply:** Keep formatted source separate from clean scoring snapshots. Preserve each shorthand Enter as a display break, including repeated blank paragraphs; remove all markers before metrics. Sanitize rich HTML before rendering and do not change scoring rules to adjust presentation. For Word HTML paste, normalize literal source newlines inside text nodes to spaces while preserving semantic blocks, explicit `<br>` elements, tabs, spaces, and inline formatting; otherwise `white-space: pre-wrap` can turn clipboard source wrapping into visible line breaks.

**Rule:** New or edited shorthand source defaults to justified alignment unless the admin has set a different alignment.

**Why:** The user specified justified as the fallback while requiring manually chosen alignment to remain authoritative.

**How to apply:** Store the fallback on the shorthand editor root and preserve block-level alignment styles through upload and edit sanitization.
