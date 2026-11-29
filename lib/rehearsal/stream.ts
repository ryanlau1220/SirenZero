/** Extract a complete or partial JSON string without exposing raw structured output. */
export function partialJsonString(json: string, field: string): string {
  const marker = `"${field}"`;
  const start = json.indexOf(marker);
  if (start < 0) return '';
  const match = /^\s*:\s*"/.exec(json.slice(start + marker.length));
  if (!match) return '';
  const valueStart = start + marker.length + match[0].length;
  let escaped = false;
  let end = valueStart;
  for (; end < json.length; end++) {
    const char = json[end];
    if (!escaped && char === '"') break;
    if (!escaped && char === '\\') escaped = true;
    else escaped = false;
  }
  let value = json.slice(valueStart, end);
  // A chunk may end halfway through a JSON escape or a Unicode sequence.
  for (let i = 0; i < 7 && value; i++) {
    try { return JSON.parse(`"${value}"`) as string; } catch { value = value.slice(0, -1); }
  }
  return '';
}

export type RehearsalEvent = { event: string; data: unknown };

/** Decode SSE across arbitrary UTF-8 and event boundaries. */
export async function readRehearsalStream(
  stream: ReadableStream<Uint8Array>,
  onEvent: (event: RehearsalEvent) => void,
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      buffer = buffer.replace(/\r\n/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const event = frame.split('\n').find((line) => line.startsWith('event:'))?.slice(6).trim() || 'message';
        const data = frame.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
        if (data) onEvent({ event, data: JSON.parse(data) });
        boundary = buffer.indexOf('\n\n');
      }
      if (done) break;
    }
  } finally {
    reader.releaseLock();
  }
}
