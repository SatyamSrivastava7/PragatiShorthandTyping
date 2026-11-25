import assert from "node:assert/strict";
import { calculateShorthandMetrics, calculateShorthandResultMetrics } from "./utils";

{
  const result = calculateShorthandMetrics("alpha, beta", "alpha. beta", 1);
  assert.equal(result.mistakes, 0.5, "comma-to-full-stop swap is a half mistake");
  assert.equal(result.halfMistakes, 0.5);
}

{
  const result = calculateShorthandMetrics("alpha. beta", "alpha, beta", 1);
  assert.equal(result.mistakes, 0.5, "full-stop-to-comma swap is a half mistake");
  assert.equal(result.halfMistakes, 0.5);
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

console.log("Shorthand punctuation metrics tests passed.");
