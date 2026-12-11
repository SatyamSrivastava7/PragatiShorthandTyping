---
name: Assessment timer stability
description: Keep all assessment countdowns aligned with real elapsed time and stable across browser throttling.
---

All assessment pages should use the shared countdown hook. Accumulate elapsed time from paired wall-clock and monotonic samples: use wall-time deltas when the clocks progress consistently, and fall back to monotonic deltas for abrupt wall-clock changes. Recompute after background throttling, and keep the expiry callback current without restarting the active duration on rerenders.

**Why:** A monotonic-only countdown can diverge from a stopwatch when the device's high-resolution clock advances at a different rate. Sudden wall-clock edits can also create false early or late expiry, so neither source should be trusted alone.

**How to apply:** Use `useAssessmentTimer` for every test page. Test long-duration drift, background throttling, and abrupt forward/backward wall-clock changes. Start a fresh duration for each attempt, and stop the active timer after either timed or manual submission succeeds.