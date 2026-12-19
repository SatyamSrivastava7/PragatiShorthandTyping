import assert from "node:assert/strict";
import { getAssessmentElapsedDelta } from "./useAssessmentTimer";

assert.equal(getAssessmentElapsedDelta(250, 250), 250, "normal clock samples use elapsed wall time");
assert.equal(getAssessmentElapsedDelta(250, 270), 250, "small monotonic drift does not accumulate");
assert.equal(getAssessmentElapsedDelta(270, 250), 250, "a faster wall clock cannot make the timer finish early");
assert.equal(getAssessmentElapsedDelta(60_000, 64_800), 60_000, "throttled callbacks tolerate a modest clock-rate difference");
assert.equal(getAssessmentElapsedDelta(120_250, 250), 250, "a sudden forward wall-clock jump is ignored");
assert.equal(getAssessmentElapsedDelta(-119_750, 250), 250, "a sudden backward wall-clock jump is ignored");

let remainingMs = 25 * 60 * 1000;
for (let tick = 0; tick < 25 * 60 * 4; tick++) {
  remainingMs -= getAssessmentElapsedDelta(250, 270);
}
assert.equal(remainingMs, 0, "a 25-minute timer does not finish early when the monotonic source runs 8% fast");

remainingMs = 25 * 60 * 1000;
for (let tick = 0; tick < 25 * 60 * 4; tick++) {
  remainingMs -= getAssessmentElapsedDelta(270, 250);
}
assert.equal(remainingMs, 0, "a 25-minute timer does not finish early when the wall clock runs 8% fast");

console.log("Assessment timer clock tests passed.");
