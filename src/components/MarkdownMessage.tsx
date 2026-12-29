import type { ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import { parseMarkdownBlocks, type MarkdownInline } from '../utils/concierge';

interface MarkdownMessageProps {
  content: string;
}

function renderInlines(inlines: MarkdownInline[], keyPrefix: string): ReactNode[] {
  return inlines.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (node.type === 'bold') {
      return (
        <strong key={key} className="font-semibold text-slate-900">
          {node.text}
        </strong>
      );
    }
    if (node.type === 'link') {
      return (
        <a
          key={key}
          href={node.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-0.5 font-medium text-emerald-800 underline decoration-emerald-800/35 underline-offset-2 hover:text-emerald-950 hover:decoration-emerald-950 transition-colors"
        >
          <span>{node.text}</span>
          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
        </a>
      );
    }
    return <span key={key}>{node.text}</span>;
  });
}

export function MarkdownMessage({ content }: MarkdownMessageProps) {
  const blocks = parseMarkdownBlocks(content);

  return (
    <div className="space-y-2.5 text-[14.5px] leading-[1.6] text-slate-700">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          if (block.level <= 2) {
            return (
              <h3
                key={idx}
                className="pt-1 font-display text-[15.5px] font-semibold tracking-tight text-slate-900"
              >
                {renderInlines(block.inlines, `h-${idx}`)}
              </h3>
            );
          }
          return (
            <h4 key={idx} className="pt-0.5 text-[14px] font-semibold text-slate-900">
              {renderInlines(block.inlines, `h-${idx}`)}
            </h4>
          );
        }

        if (block.type === 'list') {
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={idx}
              className={`space-y-1.5 pl-5 ${block.ordered ? 'list-decimal' : 'list-disc'} marker:text-slate-400`}
            >
              {block.items.map((item, itemIdx) => (
                <li key={itemIdx} className="pl-0.5">
                  {renderInlines(item, `li-${idx}-${itemIdx}`)}
                </li>
              ))}
            </ListTag>
          );
        }

        return <p key={idx}>{renderInlines(block.inlines, `p-${idx}`)}</p>;
      })}
    </div>
  );
}
