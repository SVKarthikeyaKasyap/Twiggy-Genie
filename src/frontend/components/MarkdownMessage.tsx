import React from 'react';

interface MarkdownMessageProps {
  content: string;
  isError?: boolean;
}

const INLINE_PATTERN =
  /(`[^`]+`|\*\*[^*\n]+?\*\*|__[^_\n]+?__|\*[^*\n]+?\*|(?<![A-Za-z0-9])_[^_\n]+?_(?![A-Za-z0-9])|\[[^\]]+\]\((https?:\/\/[^\s)]+)\))/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  // Hide a trailing unfinished `**` while streaming so raw asterisks never flicker.
  const sanitized = text.replace(/\*\*$/, '');
  INLINE_PATTERN.lastIndex = 0;

  while ((match = INLINE_PATTERN.exec(sanitized)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(sanitized.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}_${tokenIdx++}`;

    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="rounded bg-[#0B0E11] border border-[#222B35] px-1.5 py-0.5 font-mono text-[12px] text-[#A7F3D0]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-[#F1F5F9]">
          {renderInline(token.slice(2, -2), `${key}_b`)}
        </strong>,
      );
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push(
        <em key={key} className="italic text-[#CBD5E1]">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('[') && match[2]) {
      const labelEnd = token.indexOf('](');
      const label = token.slice(1, labelEnd);
      const href = match[2];
      nodes.push(
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#34D399] underline underline-offset-2 hover:text-[#6EE7B7]"
        >
          {label}
        </a>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < sanitized.length) {
    nodes.push(sanitized.slice(lastIndex));
  }

  return nodes;
}

interface ListItem {
  indent: number;
  ordered: boolean;
  marker: string;
  text: string;
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
}

function parseTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({ content, isError }) => {
  if (isError) {
    return <p className="text-sm leading-relaxed text-[#FCA5A5] whitespace-pre-wrap">{content}</p>;
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre
          key={`code_${i}`}
          className="overflow-x-auto rounded-lg border border-[#1F262E] bg-[#090C10] p-3 font-mono text-xs text-[#CBD5E1] leading-relaxed"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr_${i}`} className="border-[#1F262E] my-1" />);
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const cls =
        level === 1
          ? 'text-base font-semibold text-[#F1F5F9] tracking-tight pt-1'
          : level === 2
            ? 'text-[15px] font-semibold text-[#F1F5F9] tracking-tight pt-1'
            : 'text-sm font-semibold text-[#E8EDF2] pt-0.5';
      blocks.push(
        <h3 key={`h_${i}`} className={cls}>
          {renderInline(text, `h_${i}`)}
        </h3>,
      );
      i += 1;
      continue;
    }

    // Table
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = parseTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(parseTableRow(lines[i]));
        i += 1;
      }
      blocks.push(
        <div
          key={`tbl_${i}`}
          className="overflow-x-auto rounded-lg border border-[#1F262E] bg-[#0D1116]"
        >
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-[#1F262E] bg-[#131920]">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3 py-2 font-semibold text-[#E8EDF2] whitespace-nowrap"
                  >
                    {renderInline(h, `th_${i}_${hIdx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#192028]">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-[#13181F]">
                  {headers.map((_, cIdx) => (
                    <td
                      key={cIdx}
                      className="px-3 py-2 text-[#CBD5E1] tabular-nums align-top"
                    >
                      {renderInline(row[cIdx] ?? '', `td_${i}_${rIdx}_${cIdx}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={`bq_${i}`}
          className="border-l-2 border-[#10B981]/60 bg-[#0D1412] pl-3 pr-3 py-2 rounded-r-lg text-xs text-[#B8C4D0] leading-relaxed space-y-1"
        >
          {quoteLines.map((ql, idx) => (
            <p key={idx}>{renderInline(ql, `bq_${i}_${idx}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }

    // Lists (ordered & unordered, preserving indentation for nested dish bullets)
    const listMatch = /^(\s*)(\d+[.)]|[-*•])\s+(.+)$/.exec(rawLine);
    if (listMatch) {
      const items: ListItem[] = [];
      while (i < lines.length) {
        const line = lines[i];
        const m = /^(\s*)(\d+[.)]|[-*•])\s+(.+)$/.exec(line);
        if (m) {
          const ordered = /^\d/.test(m[2]);
          items.push({
            indent: m[1].replace(/\t/g, '  ').length,
            ordered,
            marker: m[2].replace(/[.)]/, ''),
            text: m[3],
          });
          i += 1;
        } else if (!line.trim()) {
          // Stop if the blank line isn't followed immediately by another list item
          const nextNonEmpty = lines[i + 1];
          if (nextNonEmpty && /^(\s*)(\d+[.)]|[-*•])\s+/.test(nextNonEmpty)) {
            i += 1;
            continue;
          }
          break;
        } else if (/^\s{2,}\S/.test(line) && items.length > 0) {
          // Continuation line for the previous list item
          items[items.length - 1].text += ` ${line.trim()}`;
          i += 1;
        } else {
          break;
        }
      }

      const baseIndent = Math.min(...items.map((it) => it.indent));
      const allTopOrdered = items
        .filter((it) => it.indent === baseIndent)
        .every((it) => it.ordered);

      // Group top-level items with any immediately following nested sub-items for crisp card-like spacing.
      const groups: Array<{ parent: ListItem; children: ListItem[] }> = [];
      for (const item of items) {
        if (item.indent <= baseIndent || groups.length === 0) {
          groups.push({ parent: item, children: [] });
        } else {
          groups[groups.length - 1].children.push(item);
        }
      }

      blocks.push(
        <div
          key={`list_${i}`}
          className={allTopOrdered ? 'space-y-2.5' : 'space-y-1.5'}
        >
          {groups.map((group, gIdx) => {
            const hasChildren = group.children.length > 0;
            return (
              <div
                key={gIdx}
                className={
                  hasChildren
                    ? 'rounded-lg border border-[#1D252E] bg-[#0D1217] px-3.5 py-2.5 space-y-2'
                    : ''
                }
              >
                <div className="flex items-start gap-2.5">
                  {group.parent.ordered ? (
                    <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#16231F] border border-[#1E3B31] font-mono text-[11px] font-semibold text-[#34D399] tabular-nums">
                      {group.parent.marker}
                    </span>
                  ) : (
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#10B981]" />
                  )}
                  <div className="min-w-0 flex-1 text-sm leading-relaxed text-[#E2E8F0]">
                    {renderInline(group.parent.text, `li_${i}_${gIdx}`)}
                  </div>
                </div>

                {hasChildren && (
                  <ul className="pl-7 space-y-1.5 border-l border-[#1E2730] ml-2.5">
                    {group.children.map((child, cIdx) => (
                      <li
                        key={cIdx}
                        className="flex items-start gap-2 text-[13px] leading-relaxed text-[#CBD5E1]"
                      >
                        <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[#64748B]" />
                        <span className="min-w-0 flex-1">
                          {renderInline(child.text, `sub_${i}_${gIdx}_${cIdx}`)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>,
      );
      continue;
    }

    // Paragraph (coalesce contiguous plain text lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4})\s+/.test(lines[i].trim()) &&
      !/^(\s*)(\d+[.)]|[-*•])\s+/.test(lines[i]) &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim()) &&
      !(
        lines[i].trim().includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    blocks.push(
      <p key={`p_${i}`} className="text-sm leading-relaxed text-[#DCE4EC]">
        {paraLines.map((pl, idx) => (
          <React.Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, `p_${i}_${idx}`)}
          </React.Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-3">{blocks}</div>;
};
