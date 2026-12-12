import assert from "node:assert/strict";
import {
  calculateShorthandMetrics,
  calculateShorthandResultMetrics,
  getCommaPeriodSwapDisplay,
  calculateTypingMetrics,
  stripShorthandHtmlForMetrics,
  replaceShorthandNewlinesWithParaTokens,
  getParagraphWordEndsForDisplay,
} from "./utils";

{
  const typedWithParagraph = replaceShorthandNewlinesWithParaTokens("alpha, beta\ngamma.");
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

  const typedWithBlankParagraph = replaceShorthandNewlinesWithParaTokens("alpha\n\nbeta");
  assert.equal(
    typedWithBlankParagraph,
    "alpha [[PARA]]  [[PARA]] beta",
    "consecutive Enter presses remain distinct for presentation",
  );
  assert.deepEqual(
    getParagraphWordEndsForDisplay(typedWithBlankParagraph),
    [1, 1],
    "result views and PDFs retain blank paragraph spacing",
  );
  const blankParagraphMetrics = calculateShorthandResultMetrics(
    "alpha beta",
    typedWithBlankParagraph,
    1,
  );
  const noParagraphMetrics = calculateShorthandMetrics("alpha beta", "alpha beta", 1);
  assert.equal(blankParagraphMetrics.words, noParagraphMetrics.words);
  assert.equal(blankParagraphMetrics.mistakes, noParagraphMetrics.mistakes);
  assert.equal(blankParagraphMetrics.halfMistakes, noParagraphMetrics.halfMistakes);
}

{
  const formattedHtml =
    '<p style="text-indent: 2em">for<strong>mality</strong> is correct.</p><p><br></p><p>next paragraph</p>';
  assert.equal(
    stripShorthandHtmlForMetrics(formattedHtml),
    "formality is correct. next paragraph",
    "inline styling and paragraph spacing do not split words or enter scoring text",
  );
  assert.equal(
    stripShorthandHtmlForMetrics('<p>first.</p><p style="text-indent: 2em">\tsecond   paragraph.</p>'),
    "first. second paragraph.",
    "tabs and repeated indentation whitespace stay out of scoring text",
  );

  const withParagraphs = calculateShorthandResultMetrics(
    "<p>alpha, beta</p><p style='text-indent:2em'>gamma.</p>",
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
