import { describe, expect, it } from 'vitest';
import {
  isAllowedAppNavigationUrl,
  isAllowedAuthNavigationUrl,
  isSafeExternalUrl,
  sanitizeDownloadUrl,
  sanitizeExternalUrl
} from '@shared/utils/urlValidation';
import { parseSafeHtml, type SafeHtmlNode } from '@/core/utils/safeHtml';
import { parseEveClipboard } from '@/core/parsers/eveClipboard';

function flattenText(nodes: SafeHtmlNode[]): string {
  return nodes
    .map((n) => (n.type === 'text' ? n.text : flattenText(n.children)))
    .join('');
}

function collectTags(nodes: SafeHtmlNode[]): string[] {
  const tags: string[] = [];
  for (const n of nodes) {
    if (n.type === 'element') {
      tags.push(n.tag);
      tags.push(...collectTags(n.children));
    }
  }
  return tags;
}

describe('urlValidation', () => {
  it('allows standard https and http URLs', () => {
    expect(sanitizeExternalUrl('https://new-eden-lens.com/releases')).toBe(
      'https://new-eden-lens.com/releases'
    );
    expect(sanitizeExternalUrl('  http://example.com/path?a=1  ')).toBe(
      'http://example.com/path?a=1'
    );
    expect(isSafeExternalUrl('https://zkillboard.com/kill/12345/')).toBe(true);
  });

  it('blocks dangerous protocols, credentials, and control characters', () => {
    const blocked = [
      'file:///C:/Windows/System32/calc.exe',
      'file://attacker/share/payload.exe',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ms-msdt:/id PCWDiagnostic',
      'search-ms:query=test',
      'smb://10.0.0.1/share',
      'https://user:pass@new-eden-lens.com/',
      'https://new-eden-lens.com/\nLocation: evil',
      ''
    ];
    for (const url of blocked) {
      expect(sanitizeExternalUrl(url), `should reject: ${url}`).toBeNull();
    }
  });

  it('restricts download URLs to HTTPS on allowlisted hosts and official GitHub repos', () => {
    expect(
      sanitizeDownloadUrl('https://new-eden-lens.com/downloads/NewEdenLens-0.9.3.exe')
    ).toBe('https://new-eden-lens.com/downloads/NewEdenLens-0.9.3.exe');
    expect(
      sanitizeDownloadUrl('https://github.com/Yoast79/New-Eden-Lens/releases/latest')
    ).toBe('https://github.com/Yoast79/New-Eden-Lens/releases/latest');
    expect(
      sanitizeDownloadUrl('https://github.com/cbrothers/New-Eden-Lens/releases/download/v0.9.3/setup.exe')
    ).toBe('https://github.com/cbrothers/New-Eden-Lens/releases/download/v0.9.3/setup.exe');

    expect(sanitizeDownloadUrl('http://new-eden-lens.com/installer.exe')).toBe(
      'https://new-eden-lens.com'
    );
    expect(sanitizeDownloadUrl('https://evil.example.com/installer.exe')).toBe(
      'https://new-eden-lens.com'
    );
    expect(
      sanitizeDownloadUrl('https://github.com/attacker/malware/releases/download/v1/evil.exe')
    ).toBe('https://new-eden-lens.com');
    expect(
      sanitizeDownloadUrl('https://objects.githubusercontent.com/attacker/payload.exe')
    ).toBe('https://new-eden-lens.com');
    expect(sanitizeDownloadUrl('file:///C:/evil.exe')).toBe('https://new-eden-lens.com');
  });

  it('restricts app window navigation to dev origin or packaged local index.html', () => {
    expect(
      isAllowedAppNavigationUrl('http://localhost:5173/?popout=1', {
        devRendererUrl: 'http://localhost:5173'
      })
    ).toBe(true);
    expect(
      isAllowedAppNavigationUrl('https://evil.example.com/', {
        devRendererUrl: 'http://localhost:5173'
      })
    ).toBe(false);
    expect(
      isAllowedAppNavigationUrl('file:///C:/app/out/renderer/index.html?popout=1', {
        rendererFileUrl: 'file:///C:/app/out/renderer/index.html'
      })
    ).toBe(true);
    expect(
      isAllowedAppNavigationUrl('file://attacker.com/C:/app/out/renderer/index.html', {
        rendererFileUrl: 'file:///C:/app/out/renderer/index.html'
      })
    ).toBe(false);
    expect(
      isAllowedAppNavigationUrl('file:///C:/Windows/win.ini', {
        rendererFileUrl: 'file:///C:/app/out/renderer/index.html'
      })
    ).toBe(false);
  });

  it('restricts auth window navigation to HTTPS or exact local PKCE callback', () => {
    const callback = 'http://127.0.0.1:14580/callback';
    expect(isAllowedAuthNavigationUrl('https://login.eveonline.com/v2/oauth/authorize', callback)).toBe(true);
    expect(isAllowedAuthNavigationUrl('https://steamcommunity.com/openid/login', callback)).toBe(true);
    expect(isAllowedAuthNavigationUrl('http://127.0.0.1:14580/callback?code=abc&state=xyz', callback)).toBe(true);

    expect(isAllowedAuthNavigationUrl('http://127.0.0.1:14580/other', callback)).toBe(false);
    expect(isAllowedAuthNavigationUrl('http://evil.example.com/login', callback)).toBe(false);
    expect(isAllowedAuthNavigationUrl('file:///C:/Windows/win.ini', callback)).toBe(false);
    expect(isAllowedAuthNavigationUrl('javascript:alert(1)', callback)).toBe(false);
  });
});

describe('parseSafeHtml', () => {
  it('preserves safe formatting tags and text while stripping attributes', () => {
    const ast = parseSafeHtml(
      '<p onclick="alert(1)">Release <strong>v0.9.3</strong></p><ul><li>Fix &amp; polish<br/>Done</li></ul>'
    );
    expect(collectTags(ast)).toEqual(['p', 'strong', 'ul', 'li', 'br']);
    expect(flattenText(ast)).toBe('Release v0.9.3Fix & polishDone');
  });

  it('strips script, style, iframe, svg, and event handlers completely', () => {
    const ast = parseSafeHtml(
      'Hello<script>window.eveLens.app.openExternal("file:///calc.exe")</script>' +
        '<img src=x onerror="alert(1)">' +
        '<svg onload=alert(2)><script>evil()</script></svg>' +
        '<style>body{display:none}</style>' +
        '<iframe src="https://evil.test">secret</iframe> World'
    );
    expect(collectTags(ast)).toEqual([]);
    expect(flattenText(ast)).toBe('Hello World');
  });

  it('keeps safe https links and neutralizes javascript or file links', () => {
    const ast = parseSafeHtml(
      '<a href="https://new-eden-lens.com/changelog" onclick="evil()">Notes</a> ' +
        '<a href="javascript:alert(1)">BadJS</a> ' +
        '<a href="file:///C:/Windows/calc.exe">BadFile</a>'
    );
    const links = ast.filter((n) => n.type === 'element');
    expect(links).toHaveLength(3);
    expect(links[0]).toEqual({
      type: 'element',
      tag: 'a',
      href: 'https://new-eden-lens.com/changelog',
      children: [{ type: 'text', text: 'Notes' }]
    });
    expect(links[1]).toEqual({
      type: 'element',
      tag: 'span',
      children: [{ type: 'text', text: 'BadJS' }]
    });
    expect(links[2]).toEqual({
      type: 'element',
      tag: 'span',
      children: [{ type: 'text', text: 'BadFile' }]
    });
  });

  it('handles comments and mismatched tags without throwing', () => {
    const ast = parseSafeHtml('<!-- hidden --><p><b>Text</p></b>');
    expect(flattenText(ast)).toBe('Text');
  });
});

describe('parseEveClipboard local pilot filtering', () => {
  it('rejects passwords, emails, URLs, and pure numbers as local pilot lists', () => {
    const sensitive = [
      'P@ssw0rd!2026',
      'pilot@example.com',
      'https://new-eden-lens.com',
      'sk_live_1234567890abcdef',
      '123456',
      'foo..bar'
    ];
    for (const s of sensitive) {
      expect(parseEveClipboard(s).format, `should not classify as local: ${s}`).toBe('unknown');
    }
  });
});
