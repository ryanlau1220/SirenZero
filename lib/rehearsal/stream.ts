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

/**
 * Return the complete object elements of the array at `path` in a possibly incomplete
 * JSON document, so finished components can be rendered while the rest still streams.
 */
export function partialJsonArrayItems(json: string, path: readonly string[]): unknown[] {
  type Frame = { kind: '{' | '['; path: string[]; key: string; expectKey: boolean };
  const stack: Frame[] = [];
  const items: unknown[] = [];
  let itemStart = -1;
  const atTarget = () => {
    const top = stack[stack.length - 1];
    return top?.kind === '[' && top.path.length === path.length && top.path.every((key, i) => key === path[i]);
  };

  for (let i = 0; i < json.length; i++) {
    const char = json[i];
    if (char === '"') {
      let end = i + 1;
      for (let escaped = false; end < json.length; end++) {
        if (escaped) escaped = false;
        else if (json[end] === '\\') escaped = true;
        else if (json[end] === '"') break;
      }
      if (end >= json.length) break;
      const top = stack[stack.length - 1];
      if (top?.kind === '{' && top.expectKey) {
        try { top.key = JSON.parse(json.slice(i, end + 1)) as string; } catch { top.key = ''; }
        top.expectKey = false;
      }
      i = end;
    } else if (char === '{' || char === '[') {
      const parent = stack[stack.length - 1];
      if (itemStart < 0 && atTarget()) itemStart = i;
      const framePath = !parent ? [] : parent.kind === '{' ? [...parent.path, parent.key] : [...parent.path, '*'];
      stack.push({ kind: char, path: framePath, key: '', expectKey: char === '{' });
    } else if (char === '}' || char === ']') {
      stack.pop();
      if (itemStart >= 0 && atTarget()) {
        try { items.push(JSON.parse(json.slice(itemStart, i + 1))); } catch { /* skip malformed element */ }
        itemStart = -1;
      }
    } else if (char === ',') {
      const top = stack[stack.length - 1];
      if (top?.kind === '{') top.expectKey = true;
    }
  }
  return items;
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
