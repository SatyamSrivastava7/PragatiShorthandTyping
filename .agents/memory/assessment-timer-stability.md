---
name: Assessment timer stability
description: Keep all assessment countdowns aligned with real elapsed time and stable across browser throttling.
---

All assessment pages should use the shared countdown hook. Accumulate elapsed time from paired wall-clock and monotonic samples: when they are reasonably consistent, use the smaller elapsed delta so gradual rate drift cannot submit early; fall back to monotonic time for abrupt wall-clock changes. Recompute after background throttling, and keep the expiry callback current without restarting the active duration on rerenders.

**Why:** A monotonic-only countdown can diverge from a stopwatch when the device's high-resolution clock advances at a different rate. Gradual drift in either source can also make the app finish early; abrupt wall-clock edits can create false expiry, so the clocks need different handling for gradual drift versus discontinuities.

**How to apply:** Use `useAssessmentTimer` for every test page. Test long-duration drift in either clock, background throttling, and abrupt forward/backward wall-clock changes. Start a fresh duration for each attempt, and stop the active timer after either timed or manual submission succeeds.