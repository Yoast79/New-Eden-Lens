import React, { useMemo } from 'react';
import { parseSafeHtml, type SafeHtmlNode } from '@/core/utils/safeHtml';

function renderNodes(nodes: SafeHtmlNode[], keyPrefix: string): React.ReactNode[] {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    if (node.type === 'text') {
      return node.text;
    }

    if (node.tag === 'br') {
      return React.createElement('br', { key });
    }

    const children = renderNodes(node.children, key);

    if (node.tag === 'a' && node.href) {
      const safeHref = node.href;
      return (
        <button
          key={key}
          type="button"
          onClick={() => void window.eveLens.app.openExternal(safeHref)}
          className="inline cursor-pointer underline decoration-eve-accent/60 underline-offset-2 text-eve-accent hover:text-eve-text"
        >
          {children}
        </button>
      );
    }

    return React.createElement(node.tag, { key }, ...children);
  });
}

export function SafeRichText({ html, className }: { html: string; className?: string }) {
  const ast = useMemo(() => parseSafeHtml(html), [html]);
  return <div className={className}>{renderNodes(ast, 'srt')}</div>;
}
