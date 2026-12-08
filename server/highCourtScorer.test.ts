import assert from "node:assert/strict";
import { scoreHighCourtTest } from "./highCourtScorer";

function alignmentFor(type: "typing" | "pitman" | "shorthand", original: string, typed: string) {
  return JSON.parse(scoreHighCourtTest(type, original, typed).alignmentData) as Array<{
    original: string;
    typed: string;
    status: string;
    errorType: string;
  }>;
}

{
  const result = scoreHighCourtTest("typing", "alpha beta gamma", "alpha zeta gamma");
  assert.equal(result.fullMistakes, 1);
  assert.equal(result.marks, 99.8);
  assert.deepEqual(alignmentFor("typing", "alpha beta gamma", "alpha zeta gamma").map((entry) => entry.status), [
    "match", "substitution", "match",
  ]);
}

{
  const result = scoreHighCourtTest("pitman", "alpha beta gamma", "alpha gamma");
  assert.equal(result.fullMistakes, 1);
  assert.equal(alignmentFor("pitman", "alpha beta gamma", "alpha gamma")[1].status, "missing");
}

{
  const result = scoreHighCourtTest("pitman", "alpha beta gamma", "alpha beta delta gamma");
  assert.equal(result.fullMistakes, 1);
  assert.equal(alignmentFor("pitman", "alpha beta gamma", "alpha beta delta gamma")[2].status, "extra");
}

{
  const result = scoreHighCourtTest("typing", "“Court’s” ruling… well—known", "\"Court's\" ruling... well-known");
  assert.equal(result.fullMistakes, 0);
  assert.equal(result.marks, 100);
}

{
  const result = scoreHighCourtTest("typing", "One, two", "One. two");
  assert.equal(result.fullMistakes, 0);
  assert.equal(result.halfMistakes, 1, "typing comma/full-stop swaps are half mistakes");
  assert.equal(result.marks, 99.9);
}

{
  const result = scoreHighCourtTest("typing", "One. two", "One, two");
  assert.equal(result.fullMistakes, 1, "typing comma in place of full stop is full-weighted");
  assert.equal(result.halfMistakes, 0);
  assert.equal(result.marks, 99.8);
}

{
  const missing = scoreHighCourtTest("typing", "One. two", "One two");
  assert.equal(missing.fullMistakes, 1, "standalone missing full stop remains full-weighted");
  assert.equal(missing.halfMistakes, 0);
  assert.equal(missing.marks, 99.8);

  const extra = scoreHighCourtTest("typing", "One two", "One. two");
  assert.equal(extra.fullMistakes, 1, "standalone extra full stop remains full-weighted");
  assert.equal(extra.halfMistakes, 0);
  assert.equal(extra.marks, 99.8);
}

{
  const commaOnly = scoreHighCourtTest("typing", "One, two", "One two");
  assert.equal(commaOnly.fullMistakes, 1, "comma-only High Court typing score is unchanged");
  assert.equal(commaOnly.halfMistakes, 0);
}

{
  const missing = scoreHighCourtTest("typing", "One two .", "One two");
  assert.equal(missing.fullMistakes, 1, "standalone omitted full stop counts once");
  assert.equal(missing.halfMistakes, 0);

  const extra = scoreHighCourtTest("typing", "One two", "One two .");
  assert.equal(extra.fullMistakes, 1, "standalone inserted full stop counts once");
  assert.equal(extra.halfMistakes, 0);
}

{
  const result = scoreHighCourtTest("shorthand", "One, two.\n\nThree", "One two\nThree");
  assert.equal(result.fullMistakes, 1);
  assert.equal(result.halfMistakes, 1);
  assert.equal(alignmentFor("shorthand", "One, two.\n\nThree", "One two\nThree")[1].errorType, "full");
}

{
  const result = scoreHighCourtTest("shorthand", "One, two", "One. two");
  assert.equal(result.fullMistakes, 0);
  assert.equal(result.halfMistakes, 1, "comma/full-stop swap is half-weighted");
  assert.equal(result.marks, 199.8);
}

{
  const result = scoreHighCourtTest("shorthand", "One. two", "One, two");
  assert.equal(result.fullMistakes, 1, "comma in place of full stop is full-weighted");
  assert.equal(result.halfMistakes, 0);
  assert.equal(result.marks, 199.6);
}

{
  const missing = scoreHighCourtTest("shorthand", "One. two", "One two");
  assert.equal(missing.fullMistakes, 1, "a skipped full stop is full-weighted");
  assert.equal(missing.halfMistakes, 0);
  assert.equal(missing.marks, 199.6);

  const extra = scoreHighCourtTest("shorthand", "One two", "One. two");
  assert.equal(extra.fullMistakes, 1, "an inserted full stop is full-weighted");
  assert.equal(extra.halfMistakes, 0);
  assert.equal(extra.marks, 199.6);
}

{
  const result = scoreHighCourtTest("shorthand", "One\nTwo", "One Two");
  assert.equal(result.fullMistakes, 0);
  assert.equal(result.halfMistakes, 1);
}

{
  const original = "the court heard the court today";
  const typed = "the court saw the court today";
  const result = scoreHighCourtTest("typing", original, typed);
  assert.equal(result.fullMistakes, 1);
  assert.equal(alignmentFor("typing", original, typed)[2].status, "substitution");
}

{
  const original = Array.from({ length: 650 }, (_, index) => `word${index}`).join(" ");
  const typed = original.replace("word420", "replaced");
  const result = scoreHighCourtTest("typing", original, typed);
  assert.equal(result.fullMistakes, 1);
  assert.equal(alignmentFor("typing", original, typed)[420].status, "substitution");
}

{
  const original = "<b>bold</b> <i>italic</i> <u>underlined</u>";
  const typed = "<strong>bold</strong> <em>italic</em> <u>underlined</u>";
  assert.equal(scoreHighCourtTest("typing", original, typed).fullMistakes, 0);
}

{
  const original = '<span style="font-weight: 700">bold</span> <span style="font-style: oblique">italic</span> <span style="text-decoration: underline">underlined</span>';
  const typed = "<strong>bold</strong> <i>italic</i> <u>underlined</u>";
  assert.equal(scoreHighCourtTest("typing", original, typed).fullMistakes, 0);
}

{
  const original = "<b><i>important</i></b> <u>notice</u>";
  const typed = "<strong>important</strong> notice";
  const result = scoreHighCourtTest("typing", original, typed);
  assert.equal(result.fullMistakes, 0);
  assert.equal(result.marks, 100);
  const entries = alignmentFor("typing", original, typed);
  assert.ok(entries.every((entry) => entry.original !== "formatting" && entry.typed !== "formatting"));
}

{
  const original = Array.from({ length: 500 }, (_, index) => `word${index}`).join(" ");
  const result = scoreHighCourtTest("typing", original, "word499");
  assert.equal(result.fullMistakes, 499);
  assert.equal(result.marks, 0.2);
}

{
  const result = scoreHighCourtTest(
    "typing",
    "&lt;p&gt;alpha&lt;/p&gt; &amp;lt;o:p&amp;gt; beta",
    "alpha beta",
  );
  assert.equal(result.fullMistakes, 0);
  assert.equal(result.marks, 100);
  assert.ok(JSON.stringify(JSON.parse(result.alignmentData)).indexOf("o:p") === -1);
}

{
  const result = scoreHighCourtTest("shorthand", "One\n\nTwo", "One Two");
  const entries = JSON.parse(result.alignmentData) as Array<{ original: string; typed: string }>;
  assert.ok(entries.every((entry) => entry.original !== "¶" && entry.typed !== "¶"));
}

console.log("High Court scorer comparison checks passed.");