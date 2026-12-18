/**
 * LiveKit Agents puts conversation content, such as the reply it just spoke,
 * in `lk.pii.*` log fields so its cloud exporter can drop them. Its local JSON
 * logger writes them to stdout unchanged, which would put transcript text in
 * the worker's container log. Every such value is replaced before it is
 * written. Pretty development output bypasses stdout and is not covered.
 */
const LIVE_AGENT_PII_KEY_PREFIX = 'lk.pii.';
const LIVE_AGENT_PII_MARKER = `"${LIVE_AGENT_PII_KEY_PREFIX}`;
const LIVE_AGENT_REDACTED_VALUE = '[redacted]';
const LIVE_AGENT_WITHHELD_LINE = `${JSON.stringify({
  msg: 'live agent log line withheld: unparseable PII field',
})}\n`;

function redactLiveAgentLogValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactLiveAgentLogValue);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      key.startsWith(LIVE_AGENT_PII_KEY_PREFIX)
        ? LIVE_AGENT_REDACTED_VALUE
        : redactLiveAgentLogValue(entry),
    ]),
  );
}

/** One JSON log line with every `lk.pii.*` value replaced. */
export function redactLiveAgentLogLine(line: string): string {
  if (!line.includes(LIVE_AGENT_PII_MARKER)) return line;
  try {
    const newline = line.endsWith('\n') ? '\n' : '';
    return JSON.stringify(redactLiveAgentLogValue(JSON.parse(line))) + newline;
  } catch {
    return LIVE_AGENT_WITHHELD_LINE;
  }
}

/** Redacts each write to `stream`; the SDK writes one JSON record per call. */
export function installLiveAgentLogRedaction(
  stream: { write: (...args: never[]) => boolean },
  observe?: (line: string) => void,
) {
  const write = stream.write.bind(stream) as (chunk: unknown, ...rest: unknown[]) => boolean;
  stream.write = ((chunk: unknown, ...rest: unknown[]) => {
    const isText = typeof chunk === 'string' || Buffer.isBuffer(chunk);
    if (!isText) return write(chunk, ...rest);
    const output = chunk.includes(LIVE_AGENT_PII_MARKER)
      ? redactLiveAgentLogLine(chunk.toString())
      : chunk;
    observe?.(output.toString());
    return write(output, ...rest);
  }) as typeof stream.write;
}
