import { useCallback, useEffect, useRef, useState } from "react";

const CLOCK_DISCONTINUITY_TOLERANCE_MS = 10_000;

interface ClockSample {
  wallTime: number;
  monotonicTime: number;
}

function readClockSample(): ClockSample {
  return {
    wallTime: Date.now(),
    monotonicTime:
      typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now(),
  };
}

export function getAssessmentElapsedDelta(
  wallDelta: number,
  monotonicDelta: number,
): number {
  const safeWallDelta = Math.max(0, wallDelta);
  const safeMonotonicDelta = Math.max(0, monotonicDelta);
  const discontinuityTolerance = Math.max(
    CLOCK_DISCONTINUITY_TOLERANCE_MS,
    safeMonotonicDelta * 0.1,
  );

  // Use wall time for elapsed duration so the countdown stays aligned with a
  // stopwatch even on devices where the high-resolution clock runs at a
  // different rate. Ignore abrupt wall-clock edits by falling back to the
  // monotonic delta for that sample.
  return Math.abs(wallDelta - monotonicDelta) > discontinuityTolerance
    ? safeMonotonicDelta
    : safeWallDelta;
}

/**
 * Shared countdown for assessment pages.
 *
 * The remaining duration is accumulated from paired wall and monotonic clock
 * samples. This avoids cumulative timer-rate drift while rejecting large,
 * sudden wall-clock changes. Re-renders do not reset the started duration.
 */
export function useAssessmentTimer(active: boolean, onExpire: () => void) {
  const [timeLeft, setTimeLeft] = useState(0);
  const remainingMsRef = useRef<number | null>(null);
  const previousSampleRef = useRef<ClockSample | null>(null);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  const startTimer = useCallback((durationSeconds: number) => {
    const safeDuration = Math.max(0, Math.floor(durationSeconds));
    remainingMsRef.current = safeDuration * 1000;
    previousSampleRef.current = readClockSample();
    setTimeLeft(safeDuration);
  }, []);

  const resetTimer = useCallback((durationSeconds: number) => {
    remainingMsRef.current = null;
    previousSampleRef.current = null;
    setTimeLeft(Math.max(0, Math.floor(durationSeconds)));
  }, []);

  useEffect(() => {
    if (!active || remainingMsRef.current === null || !previousSampleRef.current) return;

    let timeout: ReturnType<typeof setTimeout> | null = null;
    let expired = false;

    const update = () => {
      if (timeout) {
        clearTimeout(timeout);
        timeout = null;
      }

      const previousSample = previousSampleRef.current;
      const remainingMs = remainingMsRef.current;
      if (!previousSample || remainingMs === null || expired) return;

      const sample = readClockSample();
      const elapsedDelta = getAssessmentElapsedDelta(
        sample.wallTime - previousSample.wallTime,
        sample.monotonicTime - previousSample.monotonicTime,
      );
      const nextRemainingMs = Math.max(0, remainingMs - elapsedDelta);
      previousSampleRef.current = sample;
      remainingMsRef.current = nextRemainingMs;

      const remaining = Math.max(0, Math.ceil(nextRemainingMs / 1000));
      setTimeLeft((current) => current === remaining ? current : remaining);

      if (remaining === 0) {
        expired = true;
        remainingMsRef.current = null;
        previousSampleRef.current = null;
        onExpireRef.current();
        return;
      }

      timeout = setTimeout(update, 250);
    };

    const updateWhenVisible = () => {
      if (!document.hidden) update();
    };

    update();
    document.addEventListener("visibilitychange", updateWhenVisible);

    return () => {
      if (timeout) clearTimeout(timeout);
      document.removeEventListener("visibilitychange", updateWhenVisible);
    };
  }, [active]);

  return { timeLeft, startTimer, resetTimer };
}
