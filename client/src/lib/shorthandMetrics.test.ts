import assert from "node:assert/strict";
import {
  calculateShorthandMetrics,
  calculateShorthandResultMetrics,
  getCommaPeriodSwapDisplay,
  calculateTypingMetrics,
} from "./utils";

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
