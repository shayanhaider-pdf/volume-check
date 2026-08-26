import test from 'node:test';
import assert from 'node:assert/strict';
import { ThresholdEngine } from '../threshold-engine.js';

const base = { threshold: 70, loudDelayMs: 1000, quietDelayMs: 1500 };

function update(engine, db, now, overrides = {}) {
  return engine.update({ db, now, ...base, ...overrides });
}

test('triggers immediately when loud delay is zero', () => {
  const engine = new ThresholdEngine();
  const result = update(engine, 71, 100, { loudDelayMs: 0 });
  assert.equal(result.event, 'trigger');
  assert.equal(engine.alerting, true);
});

test('requires continuous loud time and resets on a quiet sample', () => {
  const engine = new ThresholdEngine();
  assert.equal(update(engine, 75, 0).phase, 'warning-loud');
  assert.equal(update(engine, 75, 700).event, null);
  assert.equal(update(engine, 69, 800).phase, 'calm');
  assert.equal(update(engine, 75, 900).event, null);
  assert.equal(update(engine, 75, 1900).event, 'trigger');
});

test('clears only after enough quiet monitoring time', () => {
  const engine = new ThresholdEngine();
  update(engine, 75, 0, { loudDelayMs: 0 });
  assert.equal(update(engine, 65, 500).phase, 'quieting');
  assert.equal(update(engine, 65, 1500).event, 'clear');
  assert.equal(engine.alerting, false);
});

test('does not count app-audio windows toward quiet time', () => {
  const engine = new ThresholdEngine();
  update(engine, 75, 0, { loudDelayMs: 0 });
  update(engine, 90, 500, { ignoreQuietSample: true });
  let result = update(engine, 65, 1000);
  assert.equal(result.phase, 'quieting');
  assert.equal(result.quietElapsedMs, 500);
  update(engine, 90, 1400, { ignoreQuietSample: true });
  result = update(engine, 65, 1900);
  assert.equal(result.quietElapsedMs, 1000);
  result = update(engine, 65, 2400);
  assert.equal(result.event, 'clear');
});

test('external loudness resets quiet accumulation', () => {
  const engine = new ThresholdEngine();
  update(engine, 75, 0, { loudDelayMs: 0 });
  assert.equal(update(engine, 65, 700).quietElapsedMs, 700);
  assert.equal(update(engine, 80, 900).quietElapsedMs, 0);
  assert.equal(update(engine, 65, 1500).quietElapsedMs, 600);
});

test('supports immediate quiet clear', () => {
  const engine = new ThresholdEngine();
  update(engine, 80, 0, { loudDelayMs: 0 });
  const result = update(engine, 60, 1, { quietDelayMs: 0 });
  assert.equal(result.event, 'clear');
});
