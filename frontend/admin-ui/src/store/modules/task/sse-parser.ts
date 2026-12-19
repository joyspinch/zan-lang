export interface ParsedSseMessage {
  event: string;
  data: string;
  id?: string;
}

/**
 * Incrementally parse text/event-stream chunks without exposing credentials in URLs.
 * Returns parsed complete messages and the trailing incomplete buffer fragment.
 */
export function parseSseBuffer(buffer: string): { messages: ParsedSseMessage[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split('\n\n');
  const rest = blocks.pop() ?? '';
  const messages: ParsedSseMessage[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let event = 'message';
    let id: string | undefined;
    const dataLines: string[] = [];

    for (const rawLine of block.split('\n')) {
      if (!rawLine || rawLine.startsWith(':')) continue;
      const colonIdx = rawLine.indexOf(':');
      const field = colonIdx === -1 ? rawLine : rawLine.slice(0, colonIdx);
      let value = colonIdx === -1 ? '' : rawLine.slice(colonIdx + 1);
      if (value.startsWith(' ')) value = value.slice(1);

      if (field === 'event') {
        event = value || 'message';
      } else if (field === 'data') {
        dataLines.push(value);
      } else if (field === 'id') {
        id = value;
      }
    }

    if (dataLines.length > 0 || event !== 'message') {
      messages.push({
        event,
        data: dataLines.join('\n'),
        id
      });
    }
  }

  return { messages, rest };
}

/**
 * Build SSE stream URL without placing auth tokens in the query string.
 */
export function buildTaskStreamUrl(streamUrl: string, taskId: string, afterSeq = 0): string {
  const sep = streamUrl.includes('?') ? '&' : '?';
  const query = new URLSearchParams();
  query.set('taskId', taskId);
  if (afterSeq > 0) query.set('after_seq', String(afterSeq));
  return `${streamUrl}${sep}${query.toString()}`;
}
