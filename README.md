# airport-ops.weather-input

Publishes official airport weather reports (METAR) from [aviationweather.gov](https://aviationweather.gov) (no account or API key).

## Topics

| Topic | Content |
|---|---|
| `airport.weather` | Latest weather report per airport, re-published each poll |

Topics are created by the app at startup if they are missing.

## Deploy

Set the variables listed in `condense.env.json`: your Kafka brokers, SASL mechanism, username and password. The other variables have working defaults.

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

Airports issue a new report about every 30 minutes. To force a low-visibility situation for a demo, set `DEMO_VISIBILITY_M=DEL:600`.

## Fallback data

If the API cannot be reached, the last real report is re-published. If there has never been one, a built-in sample is published, marked `source: "fallback"` and `simulated: true`.
