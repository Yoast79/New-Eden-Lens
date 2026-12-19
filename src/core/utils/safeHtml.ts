import { sanitizeExternalUrl } from '@shared/utils/urlValidation';

export type SafeHtmlTag =
  | 'p'
  | 'br'
  | 'ul'
  | 'ol'
  | 'li'
  | 'strong'
  | 'b'
  | 'em'
  | 'i'
  | 'u'
  | 'code'
  | 'span'
  | 'div'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'h4'
  | 'a';

export type SafeHtmlNode =
  | { type: 'text'; text: string }
  | { type: 'element'; tag: SafeHtmlTag; href?: string; children: SafeHtmlNode[] };

const ALLOWED_TAGS = new Set<SafeHtmlTag>([
  'p',
  'br',
  'ul',
  'ol',
  'li',
  'strong',
  'b',
  'em',
  'i',
  'u',
  'code',
  'span',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'a'
]);

const VOID_TAGS = new Set<string>(['br', 'hr', 'img', 'input', 'meta', 'link', 'wbr']);

const STRIP_CONTENT_TAGS = new Set<string>([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'noscript',
  'svg',
  'math',
  'template',
  'title',
  'textarea'
]);

const MAX_DEPTH = 20;
const MAX_NODES = 2000;

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00A0',
  bull: '\u2022',
  copy: '\u00A9',
  ndash: '\u2013',
  mdash: '\u2014'
};

export function decodeHtmlEntities(input: string): string {
  return input.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, entity: string) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
      return '';
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try {
          return String.fromCodePoint(code);
        } catch {
          return '';
        }
      }
      return '';
    }
    const named = NAMED_ENTITIES[entity.toLowerCase()];
    return named !== undefined ? named : match;
  });
}

function extractSafeHref(attrText: string): string | undefined {
  const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrText);
  if (!hrefMatch) return undefined;
  const rawHref = decodeHtmlEntities(hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '');
  return sanitizeExternalUrl(rawHref) ?? undefined;
}

/**
 * Parses a potentially untrusted HTML fragment into a strictly allowlisted AST.
 * Strips dangerous tags along with their contents, drops all event/style/script attributes,
 * and allows `<a>` links only when their `href` passes `sanitizeExternalUrl`.
 */
export function parseSafeHtml(html: string): SafeHtmlNode[] {
  if (!html) return [];

  const root: SafeHtmlNode[] = [];
  const stack: Array<{ tag: SafeHtmlTag; children: SafeHtmlNode[] }> = [];
  let strippedTag: string | null = null;
  let strippedDepth = 0;
  let nodeCount = 0;

  const currentChildren = (): SafeHtmlNode[] =>
    stack.length > 0 ? stack[stack.length - 1].children : root;

  const pushText = (raw: string) => {
    if (!raw || strippedTag || nodeCount >= MAX_NODES) return;
    const text = decodeHtmlEntities(raw);
    if (!text) return;
    const target = currentChildren();
    const prev = target[target.length - 1];
    if (prev && prev.type === 'text') {
      prev.text += text;
    } else {
      target.push({ type: 'text', text });
      nodeCount += 1;
    }
  };

  // Match HTML comments or tags
  const tokenRe = /<!--[\s\S]*?-->|<\/?\s*([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)>/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRe.exec(html)) !== null) {
    if (nodeCount >= MAX_NODES) break;

    if (match.index > lastIndex) {
      pushText(html.slice(lastIndex, match.index));
    }
    lastIndex = tokenRe.lastIndex;

    const fullToken = match[0];
    if (fullToken.startsWith('<!--')) {
      continue;
    }

    const isClosing = fullToken.startsWith('</');
    const tagName = (match[1] ?? '').toLowerCase();
    const attrText = match[2] ?? '';
    const isSelfClosing = fullToken.endsWith('/>') || VOID_TAGS.has(tagName);

    if (strippedTag) {
      if (tagName === strippedTag) {
        if (isClosing) {
          strippedDepth -= 1;
          if (strippedDepth <= 0) {
            strippedTag = null;
            strippedDepth = 0;
          }
        } else if (!isSelfClosing) {
          strippedDepth += 1;
        }
      }
      continue;
    }

    if (!isClosing && STRIP_CONTENT_TAGS.has(tagName)) {
      if (!isSelfClosing) {
        strippedTag = tagName;
        strippedDepth = 1;
      }
      continue;
    }

    if (!ALLOWED_TAGS.has(tagName as SafeHtmlTag)) {
      continue;
    }

    const safeTag = tagName as SafeHtmlTag;

    if (isClosing) {
      // Pop up to matching tag on the stack (handles mismatched/unclosed tags safely)
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === safeTag) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (safeTag === 'br') {
      currentChildren().push({ type: 'element', tag: 'br', children: [] });
      nodeCount += 1;
      continue;
    }

    if (stack.length >= MAX_DEPTH) {
      continue;
    }

    const href = safeTag === 'a' ? extractSafeHref(attrText) : undefined;
    const effectiveTag: SafeHtmlTag = safeTag === 'a' && !href ? 'span' : safeTag;
    const el: SafeHtmlNode = {
      type: 'element',
      tag: effectiveTag,
      ...(href ? { href } : {}),
      children: []
    };

    currentChildren().push(el);
    nodeCount += 1;

    if (!isSelfClosing) {
      stack.push({ tag: safeTag, children: el.children });
    }
  }

  if (lastIndex < html.length && !strippedTag) {
    pushText(html.slice(lastIndex));
  }

  return root;
}
