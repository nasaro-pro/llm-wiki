// Small, safe markdown renderer for wiki pages and conversation transcripts.
// Everything is escaped first; only the markup below becomes HTML. Links go through link(href),
// which returns { href, cls, external } or null (then the text is shown without a link).

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// \u0000 and \u0001 mark protected code spans and links below; the source text never keeps them.
const stripMarks = (s) => String(s ?? '').replace(/[\u0000\u0001]/g, '');

/** nested: a link label, whose code-span marks belong to the caller and which gets no links. */
function inline(src, link, nested = false) {
  // protect code spans first
  const codes = [];
  let s = nested ? String(src) : stripMarks(src).replace(/`([^`\n]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  // links: [text](<target>) or [text](target "title")
  const links = [];
  if (!nested) {
    s = s.replace(/\[([^\]\n]*(?:\[[^\]\n]*\][^\]\n]*)*)\]\(\s*(?:<([^>\n]+)>|([^)\s]+))(?:\s+"[^"\n]*")?\s*\)/g, (_, text, a, b) => {
      links.push({ text, href: (a || b).trim() });
      return `\u0001${links.length - 1}\u0001`;
    });
  }
  s = esc(s);
  // bare URLs (never across a protected mark, so link HTML can never land inside an attribute)
  if (!nested) s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)\u0000\u0001]+[^\s<).,;:!?'"\u0000\u0001])/g, (_, pre, url) => `${pre}<a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*([^*\n]+)\*(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  if (nested) return s;
  s = s.replace(/\u0001(\d+)\u0001/g, (m, i) => {
    const l = links[Number(i)];
    if (!l) return '';
    const inner = inline(l.text, null, true);   // formatting inside the label; its code spans are resolved below
    const r = link ? link(l.href) : null;
    if (!r) return inner;
    const ext = r.external ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<a href="${esc(r.href)}"${r.cls ? ` class="${esc(r.cls)}"` : ''}${r.data ? ` data-path="${esc(r.data)}"` : ''}${ext} title="${esc(l.href)}">${inner}</a>`;
  });
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => (codes[Number(i)] === undefined ? '' : `<code>${esc(codes[Number(i)])}</code>`));
}

const isTableSep = (l) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l);
const cells = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

/** Markdown text -> HTML string. */
export function renderMarkdown(text, { link } = {}) {
  const lines = stripMarks(text).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;
  const para = [];
  const flush = () => { if (para.length) { out.push(`<p>${inline(para.join('\n'), link).replace(/\n/g, '<br>')}</p>`); para.length = 0; } };
  while (i < lines.length) {
    const l = lines[i];
    // fenced code
    const fence = l.match(/^\s*(```+|~~~+)\s*([\w+-]*)/);
    if (fence) {
      flush();
      const close = fence[1];
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(close)) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code${fence[2] ? ` data-lang="${esc(fence[2])}"` : ''}>${esc(buf.join('\n'))}</code></pre>`);
      continue;
    }
    if (!l.trim()) { flush(); i++; continue; }
    if (/^\s*<!--.*-->\s*$/.test(l)) { flush(); i++; continue; }   // a one-line comment (script markers) is not shown
    const h = l.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (h) { flush(); const n = h[1].length; out.push(`<h${n}>${inline(h[2], link)}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flush(); out.push('<hr>'); i++; continue; }
    // table
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      flush();
      const head = cells(l);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(cells(lines[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c, link)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, k) => `<td>${inline(r[k] ?? '', link)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }
    // blockquote
    if (/^\s*>/.test(l)) {
      flush();
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${renderMarkdown(buf.join('\n'), { link })}</blockquote>`);
      continue;
    }
    // lists (nested by indentation)
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      flush();
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        if (m) { items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), text: m[3] }); i++; continue; }
        // continuation line of the previous item
        if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) { items[items.length - 1].text += '\n' + lines[i].trim(); i++; continue; }
        break;
      }
      out.push(renderList(items, link));
      continue;
    }
    para.push(l);
    i++;
  }
  flush();
  return out.join('\n');
}

function renderList(items, link) {
  let html = '';
  const stack = [];   // { indent, tag }
  for (const it of items) {
    while (stack.length && it.indent < stack.at(-1).indent) { html += `</li></${stack.pop().tag}>`; }
    const tag = it.ordered ? 'ol' : 'ul';
    if (stack.length && it.indent === stack.at(-1).indent && stack.at(-1).tag !== tag) html += `</li></${stack.pop().tag}>`;   // - then 1. at one level
    if (!stack.length || it.indent > stack.at(-1).indent) {
      stack.push({ indent: it.indent, tag });
      html += `<${tag}><li>`;
    } else {
      html += '</li><li>';
    }
    html += inline(it.text, link).replace(/\n/g, '<br>');
  }
  while (stack.length) html += `</li></${stack.pop().tag}>`;
  return html;
}
