export const ICAO = { DEL: 'VIDP', BOM: 'VABB', HYD: 'VOHS', BLR: 'VOBL', GOX: 'VOGA' };
const IATA = Object.fromEntries(Object.entries(ICAO).map(([iata, icao]) => [icao, iata]));

/** Visibility in metres, preferring the 4-digit group of the raw report (the API field is in statute miles). */
export function visibilityM(raw = '', statuteMiles) {
  if (/\bCAVOK\b/.test(raw)) return 10000;
  const m = raw.match(/(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS)(?:\s+\d{3}V\d{3})?\s+(\d{4})\b/);
  if (m) return m[1] === '9999' ? 10000 : Number(m[1]);
  const miles = parseFloat(statuteMiles);
  return Number.isFinite(miles) ? Math.round(miles * 1609.34) : null;
}

/** "DEL:600,BOM:900" -> { DEL: 600, BOM: 900 } */
export const parseOverrides = (s) =>
  Object.fromEntries(s.split(',').map((p) => p.split(':')).filter(([a, v]) => a && Number.isFinite(Number(v)) && v !== '').map(([a, v]) => [a.trim().toUpperCase(), Number(v)]));

export function toWeather(m, polledAt, overrides = {}) {
  const airport = IATA[m.icaoId];
  if (!airport) return null;
  const override = overrides[airport];
  return {
    eventType: 'AIRPORT_WEATHER',
    airport,
    icao: m.icaoId,
    visibilityM: override ?? visibilityM(m.rawOb, m.visib),
    windSpeedKt: m.wspd ?? null,
    windGustKt: m.wgst ?? null,
    windDirDeg: m.wdir ?? null,
    temperatureC: m.temp ?? null,
    dewPointC: m.dewp ?? null,
    pressureHpa: m.altim ?? null,
    weather: m.wxString ?? null,
    flightCategory: m.fltCat ?? null,
    reportedAt: m.obsTime ? new Date(m.obsTime * 1000).toISOString() : null,
    observedAt: polledAt,
    simulated: override !== undefined,
    raw: m.rawOb,
    source: 'aviationweather.gov',
  };
}

// Typical clear-season values, used only if the API has never answered for an airport.
const SAMPLE = {
  DEL: { visib: 2200, wspd: 5, temp: 16, dewp: 11, altim: 1017, wxString: 'HZ' },
  BOM: { visib: 3000, wspd: 6, temp: 27, dewp: 17, altim: 1013, wxString: 'HZ' },
  HYD: { visib: 5000, wspd: 7, temp: 24, dewp: 15, altim: 1015, wxString: null },
  BLR: { visib: 6000, wspd: 8, temp: 22, dewp: 15, altim: 1016, wxString: null },
  GOX: { visib: 6000, wspd: 6, temp: 28, dewp: 19, altim: 1012, wxString: null },
};

/** Last real report if we have one, otherwise a built-in sample flagged simulated. */
export function fallbackWeather(airport, lastGood, polledAt, overrides = {}) {
  const override = overrides[airport];
  const visibility = override === undefined ? {} : { visibilityM: override, simulated: true };
  if (lastGood) return { ...lastGood, ...visibility, observedAt: polledAt, source: 'aviationweather.gov (last report)' };
  const s = SAMPLE[airport];
  return {
    eventType: 'AIRPORT_WEATHER', airport, icao: ICAO[airport],
    visibilityM: override ?? s.visib, windSpeedKt: s.wspd, windGustKt: null, windDirDeg: null,
    temperatureC: s.temp, dewPointC: s.dewp, pressureHpa: s.altim, weather: s.wxString, flightCategory: null,
    reportedAt: null, observedAt: polledAt, simulated: true, raw: null, source: 'fallback',
  };
}
