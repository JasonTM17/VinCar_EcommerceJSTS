export type InlineSegment = {
  kind: "text" | "bold" | "code";
  text: string;
};

export type AnswerLine = {
  heading: boolean;
  segments: InlineSegment[];
};

const HEADING_PREFIX = /^\s*#{1,6}\s+(.+)$/;
const INLINE_TOKEN = /\*\*([^*\n]+?)\*\*|`([^`\n]+?)`/g;

/**
 * Parses safe inline formatting (`**bold**`, `` `code` ``, and leading `# `
 * headings) from AI answers without HTML injection, so models that slip into
 * Markdown never show raw `**` or `###` characters in plain-text UI surfaces.
 */
export function parseAnswerLines(input: string): AnswerLine[] {
  return input.split(/\r?\n/).map((rawLine) => {
    const headingMatch = HEADING_PREFIX.exec(rawLine);
    const heading = Boolean(headingMatch);
    const body = headingMatch ? headingMatch[1].trim() : rawLine;
    return {
      heading,
      segments: parseInlineSegments(body),
    };
  });
}

function parseInlineSegments(line: string): InlineSegment[] {
  if (!line) return [];
  const segments: InlineSegment[] = [];
  let cursor = 0;

  for (const match of line.matchAll(INLINE_TOKEN)) {
    const start = match.index ?? 0;
    if (start > cursor) {
      segments.push({ kind: "text", text: line.slice(cursor, start) });
    }
    if (match[1] !== undefined) {
      segments.push({ kind: "bold", text: match[1] });
    } else if (match[2] !== undefined) {
      segments.push({ kind: "code", text: match[2] });
    }
    cursor = start + match[0].length;
  }

  if (cursor < line.length) {
    segments.push({ kind: "text", text: line.slice(cursor) });
  }
  return segments;
}
