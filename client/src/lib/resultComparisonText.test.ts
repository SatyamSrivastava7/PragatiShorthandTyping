import assert from "node:assert/strict";
import {
  calculateTypingMistakes,
  getResultComparisonText,
  getTypingAlignment,
} from "./utils";

const originalText =
  "Normally, Government rules require that whenever any such demand is made on the public exchequer or on the consolidated fund of India, a certain formality has to be gone through and that formality of accounting has to be in a prescribed form.";
const typedText =
  "Normally, Government rules require that whenever in such demand is made on the public exchequer or on the consolidated fund all India, a certain formality has to be gone through and that formality of accounting has to be in a prescribed form.";

const originalForComparison = getResultComparisonText(
  originalText,
  `<p>${originalText}</p>`,
);
const typedForComparison = getResultComparisonText(
  typedText,
  `<p>Rich display text with a different layout</p>[[PARA]]`,
);

assert.equal(originalForComparison, originalText);
assert.equal(typedForComparison, typedText);
assert.equal(
  getResultComparisonText(undefined, "<p>first</p>[[PARA]]<p>second</p>"),
  "first second",
);

const alignment = getTypingAlignment(originalForComparison, typedForComparison);
assert.equal(calculateTypingMistakes(originalForComparison, typedForComparison).mistakes, 2);

const formalityStart = alignment.findIndex(
  (entry) => entry.original.toLowerCase() === "formality",
);
assert.ok(formalityStart >= 0);
assert.ok(alignment.slice(formalityStart).every((entry) => entry.status === "match"));

console.log("Shared result comparison text checks passed.");
