// Input connector: official airport weather reports (METAR) from aviationweather.gov.
import { env, envNum, log, createPublisher, startHealth, onShutdown, sleep } from './common.js';
import { ICAO, toWeather, fallbackWeather, parseOverrides } from './metar.js';

const TOPIC = env('TOPIC_WEATHER', 'airport.weather');
const POLL_SEC = envNum('POLL_SEC', 60);
const API = env('METAR_API_URL', 'https://aviationweather.gov/api/data/metar');
const codes = env('AIRPORTS', 'DEL,BOM,HYD,BLR').split(',').map((s) => s.trim().toUpperCase()).filter((c) => ICAO[c]);
if (!codes.length) throw new Error(`AIRPORTS must contain at least one of ${Object.keys(ICAO).join(', ')}`);
const overrides = parseOverrides(env('DEMO_VISIBILITY_M', ''));

const out = await createPublisher('airport-weather-input', [TOPIC]);
let produced = 0, lastError = null, lastPollAt = null;

const lastGood = new Map();

async function fetchReports() {
  const url = `${API}?ids=${codes.map((c) => ICAO[c]).join(',')}&format=json`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`weather API returned HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(2000);
    }
  }
}

async function poll() {
  const polledAt = new Date().toISOString();
  let reports = [];
  lastError = null;
  try {
    reports = await fetchReports();
  } catch (e) {
    lastError = String(e);
    log('warn', 'live weather API unavailable, using fallback data', { err: lastError });
  }
  const live = new Map(reports.map((m) => toWeather(m, polledAt, overrides)).filter(Boolean).map((e) => [e.airport, e]));
  for (const [airport, e] of live) if (!e.simulated) lastGood.set(airport, e);
  const events = codes.map((c) => live.get(c) ?? fallbackWeather(c, lastGood.get(c), polledAt, overrides));
  try {
    await out.publish(TOPIC, events, (e) => e.airport);
    produced += events.length;
    for (const e of events) log('info', 'AIRPORT WEATHER', { airport: e.airport, visibilityM: e.visibilityM, windKt: e.windSpeedKt, weather: e.weather, source: e.source, simulated: e.simulated });
    lastPollAt = polledAt;
  } catch (e) {
    lastError = String(e);
    log('error', 'publish failed', { err: lastError });
  }
}

startHealth(() => ({ airports: codes, produced, lastPollAt, lastError }));
log('info', 'weather input started', { airports: codes, POLL_SEC, overrides });
await poll();
const timer = setInterval(poll, POLL_SEC * 1000);
onShutdown(async () => { clearInterval(timer); await out.close(); });
