export class ThresholdEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.alerting = false;
    this.aboveSince = null;
    this.quietAccumulatedMs = 0;
    this.lastSampleAt = null;
  }

  update({ db, now, threshold, loudDelayMs, quietDelayMs, ignoreQuietSample = false }) {
    const isLoud = db > threshold;

    if (!this.alerting) {
      this.lastSampleAt = now;
      this.quietAccumulatedMs = 0;

      if (!isLoud) {
        this.aboveSince = null;
        return { event: null, phase: 'calm', loudElapsedMs: 0, quietElapsedMs: 0 };
      }

      if (this.aboveSince === null) this.aboveSince = now;
      const loudElapsedMs = Math.max(0, now - this.aboveSince);

      if (loudElapsedMs >= loudDelayMs) {
        this.alerting = true;
        this.aboveSince = null;
        this.lastSampleAt = now;
        return { event: 'trigger', phase: 'alerting', loudElapsedMs, quietElapsedMs: 0 };
      }

      return { event: null, phase: 'warning-loud', loudElapsedMs, quietElapsedMs: 0 };
    }

    const deltaMs = this.lastSampleAt === null ? 0 : Math.max(0, now - this.lastSampleAt);
    this.lastSampleAt = now;

    if (ignoreQuietSample) {
      return {
        event: null,
        phase: 'alerting',
        loudElapsedMs: 0,
        quietElapsedMs: this.quietAccumulatedMs,
        ignored: true
      };
    }

    if (isLoud) {
      this.quietAccumulatedMs = 0;
      return { event: null, phase: 'alerting', loudElapsedMs: 0, quietElapsedMs: 0 };
    }

    if (quietDelayMs === 0) {
      this.alerting = false;
      this.quietAccumulatedMs = 0;
      return { event: 'clear', phase: 'calm', loudElapsedMs: 0, quietElapsedMs: 0 };
    }

    this.quietAccumulatedMs += deltaMs;
    if (this.quietAccumulatedMs >= quietDelayMs) {
      this.alerting = false;
      const quietElapsedMs = this.quietAccumulatedMs;
      this.quietAccumulatedMs = 0;
      return { event: 'clear', phase: 'calm', loudElapsedMs: 0, quietElapsedMs };
    }

    return {
      event: null,
      phase: 'quieting',
      loudElapsedMs: 0,
      quietElapsedMs: this.quietAccumulatedMs
    };
  }
}
