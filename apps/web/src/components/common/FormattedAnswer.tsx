import { Fragment } from "react";
import { parseAnswerLines, type InlineSegment } from "@/lib/format-answer";

function renderSegment(segment: InlineSegment, key: string, forceBold: boolean) {
  if (segment.kind === "code") {
    return (
      <code key={key} className="font-mono text-[0.9em]">
        {segment.text}
      </code>
    );
  }
  if (forceBold || segment.kind === "bold") {
    return (
      <strong key={key} className="font-semibold">
        {segment.text}
      </strong>
    );
  }
  return <Fragment key={key}>{segment.text}</Fragment>;
}

/**
 * Safely renders AI/assistant answers with light inline emphasis (`**bold**`,
 * `` `code` ``, `# heading`) as pure React nodes, preserving plain-text line
 * breaks without any raw HTML parsing.
 */
export function FormattedAnswer({ text }: { text: string }) {
  const lines = parseAnswerLines(text);
  return (
    <>
      {lines.map((line, lineIndex) => (
        <Fragment key={lineIndex}>
          {lineIndex > 0 ? "\n" : null}
          {line.segments.map((segment, segIndex) =>
            renderSegment(segment, `${lineIndex}-${segIndex}`, line.heading),
          )}
        </Fragment>
      ))}
    </>
  );
}
