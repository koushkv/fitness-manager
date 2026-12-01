/**
 * Minimal streaming XML tokenizer. Handles elements, attributes, text, CDATA,
 * comments, processing instructions and DOCTYPE. Namespace prefixes are
 * stripped from element names (e.g. "gpxtpx:hr" → "hr").
 * Designed for very large files (Apple Health exports can exceed 1 GB).
 */
export interface XmlHandlers {
  open?: (name: string, attrs: Record<string, string>, selfClosing: boolean) => void;
  close?: (name: string) => void;
  text?: (text: string) => void;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  if (s.indexOf("&") === -1) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITY[e] ?? m;
  });
}

function localName(raw: string): string {
  const i = raw.indexOf(":");
  return i === -1 ? raw : raw.slice(i + 1);
}

const ATTR_RE = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

export class XmlScanner {
  private buf = "";
  private wantText: boolean;
  constructor(private h: XmlHandlers) {
    this.wantText = !!h.text;
  }

  push(chunk: string) {
    this.buf += chunk;
    this.process(false);
  }

  end() {
    this.process(true);
    this.buf = "";
  }

  private process(final: boolean) {
    const buf = this.buf;
    let pos = 0;
    const n = buf.length;
    while (pos < n) {
      const lt = buf.indexOf("<", pos);
      if (lt === -1) {
        if (final) this.emitText(buf.slice(pos));
        else {
          this.buf = buf.slice(pos);
          return;
        }
        pos = n;
        break;
      }
      if (lt > pos) this.emitText(buf.slice(pos, lt));
      // special constructs
      if (buf.startsWith("<!--", lt)) {
        const e = buf.indexOf("-->", lt + 4);
        if (e === -1) return this.keep(lt, final);
        pos = e + 3;
        continue;
      }
      if (buf.startsWith("<![CDATA[", lt)) {
        const e = buf.indexOf("]]>", lt + 9);
        if (e === -1) return this.keep(lt, final);
        if (this.wantText) this.h.text!(buf.slice(lt + 9, e));
        pos = e + 3;
        continue;
      }
      if (buf.startsWith("<?", lt)) {
        const e = buf.indexOf("?>", lt + 2);
        if (e === -1) return this.keep(lt, final);
        pos = e + 2;
        continue;
      }
      if (buf.startsWith("<!", lt)) {
        // DOCTYPE, possibly with an internal subset [...]
        let depth = 0;
        let e = -1;
        for (let i = lt + 2; i < n; i++) {
          const c = buf.charCodeAt(i);
          if (c === 91) depth++; // [
          else if (c === 93) depth--; // ]
          else if (c === 62 && depth <= 0) {
            e = i;
            break;
          }
        }
        if (e === -1) return this.keep(lt, final);
        pos = e + 1;
        continue;
      }
      // regular tag: find closing '>' outside of quotes
      let e = -1;
      let quote = 0;
      for (let i = lt + 1; i < n; i++) {
        const c = buf.charCodeAt(i);
        if (quote) {
          if (c === quote) quote = 0;
        } else if (c === 34 || c === 39) quote = c;
        else if (c === 62) {
          e = i;
          break;
        }
      }
      if (e === -1) return this.keep(lt, final);
      const raw = buf.slice(lt + 1, e);
      pos = e + 1;
      if (raw[0] === "/") {
        this.h.close?.(localName(raw.slice(1).trim()));
        continue;
      }
      const selfClosing = raw.endsWith("/");
      const body = selfClosing ? raw.slice(0, -1) : raw;
      const sp = body.search(/\s/);
      const name = localName(sp === -1 ? body : body.slice(0, sp));
      const attrs: Record<string, string> = {};
      if (sp !== -1) {
        ATTR_RE.lastIndex = 0;
        const rest = body.slice(sp);
        let m: RegExpExecArray | null;
        while ((m = ATTR_RE.exec(rest))) attrs[localName(m[1])] = decodeEntities(m[2] ?? m[3] ?? "");
      }
      this.h.open?.(name, attrs, selfClosing);
      if (selfClosing) this.h.close?.(name);
    }
    this.buf = "";
  }

  private keep(from: number, final: boolean) {
    if (final) {
      this.buf = "";
      return;
    }
    this.buf = this.buf.slice(from);
  }

  private emitText(s: string) {
    if (!this.wantText) return;
    if (/^\s*$/.test(s)) return;
    this.h.text!(decodeEntities(s));
  }
}

/** Parse a whole XML string with the streaming scanner. */
export function scanXml(text: string, h: XmlHandlers) {
  const s = new XmlScanner(h);
  s.push(text);
  s.end();
}
