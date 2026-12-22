import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visibilityM, toWeather, parseOverrides, fallbackWeather } from '../src/metar.js';

test('reads visibility in metres', () => {
  assert.equal(visibilityM('METAR VIDP 220730Z 19006KT 2700 HZ FEW100 23/11 Q1016'), 2700);
  assert.equal(visibilityM('METAR VIDP 220730Z 00000KT 0050 FG'), 50);
  assert.equal(visibilityM('METAR VOBL 220730Z 09005KT CAVOK 25/11'), 10000);
  assert.equal(visibilityM('', '1'), 1609);
});

test('demo override is flagged as simulated', () => {
  const e = toWeather({ icaoId: 'VIDP', rawOb: '' }, 'now', parseOverrides('DEL:600'));
  assert.equal(e.visibilityM, 600);
  assert.equal(e.simulated, true);
  assert.deepEqual(parseOverrides(''), {});
});

test('fallback prefers the last real report', () => {
  assert.equal(fallbackWeather('DEL', undefined, 'now').simulated, true);
  const last = { airport: 'DEL', visibilityM: 900, simulated: false };
  assert.equal(fallbackWeather('DEL', last, 'now').visibilityM, 900);
});
