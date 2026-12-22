// Shared runtime helpers: config, logging, Kafka wiring, health endpoint.
// Deliberately tiny so the connector logic stays the focus of each repo.
import http from 'node:http';
import kafkajs from 'kafkajs';
const { Kafka, logLevel, ConfigResourceTypes } = kafkajs;

export const env = (name) => process.env[name] || '';

const SERVICE = 'weather-input';
export const log = (level, msg, extra = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), level, svc: SERVICE, msg, ...extra }));

/** Log the broker acknowledgement of a produce call: proof the events landed in Kafka. */
export const logProduced = (topic, acks, count, extra = {}) => {
  if (!acks?.length) return;
  const parts = acks.map((a) => `p${a.partition}@${a.baseOffset}`);
  log('info', 'PRODUCED to kafka', { topic, count, acks: parts.join(','), ...extra });
};

export function kafka(clientId) {
  const brokers = env('KAFKA_BROKERS').split(',').map((s) => s.trim()).filter(Boolean);
  if (!brokers.length || !env('KAFKA_USERNAME') || !env('KAFKA_PASSWORD')) {
    throw new Error('Set KAFKA_BROKERS, KAFKA_USERNAME and KAFKA_PASSWORD');
  }
  return new Kafka({
    clientId,
    brokers,
    ssl: false, // the cluster listener is SASL without TLS
    sasl: { mechanism: 'scram-sha-512', username: env('KAFKA_USERNAME'), password: env('KAFKA_PASSWORD') },
    logLevel: logLevel.WARN,
    retry: { retries: 12, initialRetryTime: 300 },
  });
}

/** Create missing topics at startup (set KAFKA_AUTO_CREATE_TOPICS=false to skip). */
export async function ensureTopics(k, topics) {
  const admin = k.admin();
  await admin.connect();
  try {
    const existing = new Set(await admin.listTopics());
    const missing = topics.filter((t) => !existing.has(t));
    if (missing.length) await admin.createTopics({ topics: missing.map((topic) => ({ topic, numPartitions: 1 })), waitForLeaders: true });
  } catch (e) {
    log('warn', 'topic bootstrap skipped (another component probably created it)', { err: String(e) });
  } finally {
    await admin.disconnect();
  }
}

/** Liveness/readiness probe for container platforms. */
export function startHealth(getStatus = () => ({})) {
  const port = 8080;
  http
    .createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: SERVICE, ...getStatus() }));
    })
    .listen(port, () => log('info', 'health endpoint up', { port }));
}

export function onShutdown(fn) {
  let done = false;
  const h = async (sig) => {
    if (done) return;
    done = true;
    log('info', `shutting down (${sig})`);
    try { await fn(); } catch (e) { log('error', 'shutdown error', { err: String(e) }); }
    process.exit(0);
  };
  process.on('SIGINT', () => h('SIGINT'));
  process.on('SIGTERM', () => h('SIGTERM'));
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * POC housekeeping: cap how long (and how much) each topic keeps, so the demo never grows without bound.
 * Best effort and idempotent: waits for the platform to create the topics, applies the limits once, then stops.
 * Needs permission to alter topic configs; if the platform refuses, set the same values in the Condense topic settings.
 */
export function enforceRetention(k, topics) {
  const retentionMs = 3600000;
  const entries = [
    { name: 'cleanup.policy', value: 'delete' },
    { name: 'retention.ms', value: String(retentionMs) },
    { name: 'retention.bytes', value: '52428800' },
    { name: 'segment.ms', value: '600000' },
  ];
  const pending = new Set(topics);
  let warned = false;
  const attempt = async () => {
    const admin = k.admin();
    try {
      await admin.connect();
      const existing = new Set(await admin.listTopics());
      for (const t of [...pending]) {
        if (!existing.has(t)) continue;
        await admin.alterConfigs({ validateOnly: false, resources: [{ type: ConfigResourceTypes.TOPIC, name: t, configEntries: entries }] });
        pending.delete(t);
        log('info', 'RETENTION applied', { topic: t, retentionMs, retentionBytes: entries[2].value });
      }
    } catch (e) {
      if (!warned) { warned = true; log('warn', 'could not apply topic retention (set it in Condense topic settings instead)', { err: String(e).slice(0, 200) }); }
    } finally { await admin.disconnect().catch(() => {}); }
    if (pending.size) setTimeout(attempt, 30000).unref();
  };
  setTimeout(attempt, 5000).unref();
}

/** Connects to Kafka (creating topics) and returns a publish(topic, events, keyOf) function. */
export async function createPublisher(clientId, topics) {
  const k = kafka(clientId);
  await ensureTopics(k, topics);
  enforceRetention(k, topics);
  const producer = k.producer();
  await producer.connect();
  return {
    publish: async (topic, events, keyOf) => {
      if (!events.length) return;
      const messages = events.map((e) => ({ key: keyOf(e), value: JSON.stringify(e) }));
      const acks = await producer.send({ topic, messages });
      logProduced(topic, acks, messages.length);
    },
    close: () => producer.disconnect(),
  };
}
