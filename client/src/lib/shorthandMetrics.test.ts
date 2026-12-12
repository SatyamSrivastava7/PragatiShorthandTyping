import assert from "node:assert/strict";
import {
  calculateShorthandMetrics,
  calculateShorthandResultMetrics,
  getCommaPeriodSwapDisplay,
  calculateTypingMetrics,
  shorthandContentToStoredText,
  shorthandContentToParagraphHtml,
  replaceNewlinesWithParaToken,
  getParagraphWordEndsForDisplay,
} from "./utils";

{
  const typedWithParagraph = replaceNewlinesWithParaToken("alpha, beta\ngamma.");
  assert.equal(typedWithParagraph, "alpha, beta [[PARA]] gamma.");
  assert.deepEqual(
    getParagraphWordEndsForDisplay(typedWithParagraph),
    [2],
    "PDF/result rendering gets paragraph positions without adding marker words",
  );
  const paragraphMetrics = calculateShorthandResultMetrics(
    "alpha, beta gamma.",
    typedWithParagraph,
    1,
  );
  const plainMetrics = calculateShorthandMetrics(
    "alpha, beta gamma.",
    "alpha, beta gamma.",
    1,
  );
  assert.equal(paragraphMetrics.words, plainMetrics.words);
  assert.equal(paragraphMetrics.mistakes, plainMetrics.mistakes);
  assert.equal(paragraphMetrics.halfMistakes, plainMetrics.halfMistakes);
}

{
  const stored = shorthandContentToStoredText(
    "<p>alpha, beta.</p><p></p><p>gamma delta</p>",
  );
  assert.equal(
    stored,
    "alpha, beta. [[PARA]] gamma delta",
    "shorthand upload preserves non-empty paragraphs and removes empty editor blocks",
  );

  const displayHtml = shorthandContentToParagraphHtml(stored);
  assert.equal(displayHtml, "<p>alpha, beta.</p><p>gamma delta</p>");
  assert.equal(displayHtml.includes("[[PARA]]"), false, "internal paragraph markers never leak into display HTML");
  assert.equal(
    shorthandContentToParagraphHtml("<p><script>alert(1)</script></p><p>safe</p>"),
    "<p>alert(1)</p><p>safe</p>",
    "paragraph rendering escapes/removes markup rather than injecting editor HTML",
  );
}

{
  const sourceWithParagraphs = shorthandContentToStoredText(
    "<p>alpha, beta</p><p>gamma.</p>",
  );
  const withParagraphs = calculateShorthandResultMetrics(
    sourceWithParagraphs,
    "alpha. beta gamma.",
    1,
  );
  const withoutParagraphs = calculateShorthandMetrics(
    "alpha, beta gamma.",
    "alpha. beta gamma.",
    1,
  );
  assert.equal(withParagraphs.mistakes, withoutParagraphs.mistakes);
  assert.equal(withParagraphs.halfMistakes, withoutParagraphs.halfMistakes);
  assert.equal(withParagraphs.words, withoutParagraphs.words);
  assert.equal(withParagraphs.result, withoutParagraphs.result);

  const malformedMarker = calculateShorthandResultMetrics(
    "alpha [[PARA beta gamma.",
    "alpha beta gamma.",
    1,
  );
  assert.equal(malformedMarker.words, 3, "incomplete paragraph markers are excluded from scoring words");
  assert.equal(malformedMarker.mistakes, 0, "incomplete paragraph markers do not create mistakes");
}

{
  const result = calculateShorthandMetrics("alpha, beta", "alpha. beta", 1);
  assert.equal(result.mistakes, 0.5, "comma-to-full-stop swap is a half mistake");
  assert.equal(result.halfMistakes, 0.5);
}

{
  const result = calculateShorthandMetrics("alpha. beta", "alpha, beta", 1);
  assert.equal(result.mistakes, 1, "comma in place of full stop is a full mistake");
  assert.equal(result.halfMistakes, 1);
}

{
  const result = calculateShorthandMetrics("alpha. beta", "alpha beta", 1);
  assert.equal(result.mistakes, 1, "a skipped full stop is a full mistake");
  assert.equal(result.halfMistakes, 0);
}

{
  const result = calculateShorthandMetrics("alpha beta", "alpha. beta", 1);
  assert.equal(result.mistakes, 1, "an inserted full stop is a full mistake");
  assert.equal(result.halfMistakes, 0);
}

{
  const result = calculateShorthandMetrics("alpha beta", "alpha beta .", 1);
  assert.equal(result.mistakes, 1, "a standalone inserted full stop is not an extra word");
}

{
  const result = calculateShorthandMetrics("alpha, beta", "alpha beta", 1);
  assert.equal(result.mistakes, 0.25, "comma-only penalty remains unchanged");
  assert.equal(result.halfMistakes, 1);
}

{
  const result = calculateShorthandResultMetrics(
    "<p>alpha, beta</p>",
    "<p>alpha. beta</p>",
    1,
  );
  assert.equal(result.mistakes, 0.5, "the result/PDF helper uses the same rule");
  assert.equal(result.halfMistakes, 0.5);
}

{
  const result = calculateTypingMetrics("alpha, beta", "alpha. beta", 1, 0);
  assert.equal(result.mistakes, 0.5, "typing comma/full-stop swaps count as half a mistake");
  assert.equal(result.halfMistakes, 0.5);
}

{
  const result = calculateTypingMetrics("alpha. beta", "alpha, beta", 1, 0);
  assert.equal(result.mistakes, 1, "typing comma in place of full stop counts as one mistake");
  assert.equal(result.halfMistakes, 1);
}

{
  assert.deepEqual(
    getCommaPeriodSwapDisplay("short.", "short,"),
    { marker: "." },
    "render expected punctuation only beside the typed word",
  );
  assert.deepEqual(
    getCommaPeriodSwapDisplay("short,", "short."),
    { marker: "," },
  );
}

{
  const result = calculateTypingMetrics("alpha. beta", "alpha beta", 1, 0);
  assert.equal(result.mistakes, 1, "typing omission of a full stop counts as one mistake");
}

{
  const result = calculateTypingMetrics("alpha beta", "alpha. beta", 1, 0);
  assert.equal(result.mistakes, 1, "typing insertion of a full stop counts as one mistake");
}

{
  const result = calculateTypingMetrics("alpha beta", "alpha beta .", 1, 0);
  assert.equal(result.mistakes, 1, "standalone inserted full stop counts once");
}

{
  const result = calculateTypingMetrics("alpha beta .", "alpha beta", 1, 0);
  assert.equal(result.mistakes, 1, "standalone omitted full stop counts once");
}

{
  const result = calculateTypingMetrics("alpha, beta", "alpha beta", 1, 0);
  assert.equal(result.mistakes, 0.25, "typing comma-only penalty remains unchanged");
  assert.equal(result.halfMistakes, 1);
}

console.log("Punctuation metrics tests passed.");
