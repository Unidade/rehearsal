import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root =
  process.argv[2] ??
  fileURLToPath(new URL('../../../docs/research/live-agent-performance', import.meta.url));
await mkdir(root, { recursive: true });
function stats(values) {
  const a = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!a.length) return undefined;
  const mean = a.reduce((x, y) => x + y, 0) / a.length;
  const sd =
    a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - mean) ** 2, 0) / (a.length - 1)) : 0;
  return {
    n: a.length,
    mean,
    sd,
    mean95NormalApproxHalfWidth: (1.96 * sd) / Math.sqrt(a.length),
    median:
      a.length % 2 ? a[Math.floor(a.length / 2)] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2,
    p95: a[Math.ceil(a.length * 0.95) - 1],
    min: a[0],
    max: a.at(-1),
  };
}
const groups = {};
for (const [file, label] of [
  ['/tmp/rehearsal-live-agent-performance.json', 'pipeline'],
  ['/tmp/rehearsal-live-agent-hops.json', 'hops'],
  ['/tmp/rehearsal-live-agent-sdk-baseline.json', 'sdk-baseline'],
]) {
  const r = JSON.parse(await readFile(file, 'utf8'));
  for (const s of r.samples) {
    if (s.stage === 'llm' && s.requests?.length === 1) {
      const transport = s.requests[0];
      s.headersToRawTextMs = s.rawFirstTextMs - transport.startedMs - transport.headersMs;
    }
    if (s.stage?.endsWith('-edge') || s.stage?.endsWith('-local')) {
      s.requestedCondition = s.condition;
      s.condition = s.reused ? 'warm' : 'cold';
    }
    for (const t of s.requests ?? [s]) {
      if (Number.isFinite(t.tcpReadyMs)) t.tcpHandshakeMs = t.tcpReadyMs - (t.dnsMs ?? 0);
      if (Number.isFinite(t.tlsReadyMs)) t.tlsHandshakeMs = t.tlsReadyMs - t.tcpReadyMs;
      if (Number.isFinite(t.headersMs)) t.afterSendToHeadersMs = t.headersMs - t.requestSentMs;
    }
    const key = `${label}/${s.stage ?? 'llm'}/${s.condition ?? 'all'}`;
    const g = (groups[key] ??= { count: 0, fields: {} });
    g.count++;
    for (const [k, v] of Object.entries(s))
      if (k.endsWith('Ms') && Number.isFinite(v)) (g.fields[k] ??= []).push(v);
    for (const t of s.requests ?? [])
      for (const [k, v] of Object.entries(t))
        if (k.endsWith('Ms') && Number.isFinite(v)) (g.fields[`transport.${k}`] ??= []).push(v);
  }
  await writeFile(`${root}/${label}-samples.json`, JSON.stringify(r, null, 2) + '\n');
}
for (const g of Object.values(groups))
  for (const [k, v] of Object.entries(g.fields)) g.fields[k] = stats(v);
await writeFile(`${root}/summary.json`, JSON.stringify(groups, null, 2) + '\n');
for (const [key, g] of Object.entries(groups)) console.log(key, JSON.stringify(g));
