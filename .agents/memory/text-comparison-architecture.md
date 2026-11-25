---
name: Text comparison architecture
description: How word alignment/mistake-counting is shared across test types and flows in the typing/shorthand platform.
---

Legacy test types (typing, shorthand, allahabad-hc, pitman) compute mistakes via the same underlying word-alignment pipeline in `client/src/lib/utils.ts`:
- `calculateTypingMetrics` (used by typing, allahabad-hc) and `calculateShorthandMetrics` (used by shorthand, pitman) both funnel through `getTypingAlignment` / `alignWordsDP` / `alignWordsWindowed`, which all call `normalizeForComparison`.
- Result review (`ResultTextAnalysis.tsx`) and PDF generation (`generateResultPDF`) reuse these same exported functions rather than duplicating comparison logic.
- The server (`server/routes.ts`) does not recompute alignment itself — it trusts mistake counts computed client-side at submission time.
- Shorthand submission, result review, PDF generation, and `server/scripts/regenerate-results.ts` use `calculateShorthandResultMetrics`; the latest-results script therefore picks up current shorthand rules automatically.
- High Court uses its dedicated server scorer and must be updated/tested separately from the legacy helper.

**Why:** Hindi (Devanagari) text can encode visually-identical words with different Unicode sequences (matra/conjunct ordering), causing false mistakes unless normalized. `normalizeForComparison` now applies `.normalize("NFC")` first; this is a no-op for English/ASCII text so English scoring is unaffected.

**How to apply:** For legacy shorthand rules, update and test `calculateShorthandResultMetrics` in `client/src/lib/utils.ts`; for High Court Shorthand, implement the corresponding behavior in `server/highCourtScorer.ts`. Keep Typing-only punctuation behavior unchanged unless explicitly requested.
