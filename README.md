# airport-ops.weather-input

Publishes official airport weather reports (METAR) from [aviationweather.gov](https://aviationweather.gov) (no account or API key).

## Topics

| Topic | Content |
|---|---|
| `airport.weather` | Latest weather report per airport, re-published each poll |

Topics are created by the app at startup if they are missing.

## Deploy

Set `KAFKA_BROKERS`, `KAFKA_USERNAME` and `KAFKA_PASSWORD` (paste `condense.env.json` to create them). The connection uses SASL SCRAM-SHA-512 without TLS; all other settings are in `src/index.js`.

## Run locally

```bash
npm install
npm test
# fill in .env (see .env.example), then:
node --env-file=.env src/index.js
```

## Sample event

```json
{ "eventType": "AIRPORT_WEATHER", "airport": "DEL", "visibilityM": 2700, "windSpeedKt": 6, "windGustKt": null,
  "temperatureC": 23, "weather": "HZ", "simulated": false, "observedAt": "…" }
```

Airports issue a new report about every 30 minutes.

## Fallback data

If the API cannot be reached, the last real report is re-published. If there has never been one, a built-in sample is published, marked `source: "fallback"` and `simulated: true`.
