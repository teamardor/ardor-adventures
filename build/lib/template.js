// Tiny HTML template engine (no dependencies).
//
//   {{ path }}            escaped value          {{{ path }}}   raw value
//   {{ helper path }}     helper output (helpers return safe HTML or are escaped by the helper)
//   {{#if path}}..{{else}}..{{/if}}     {{#unless path}}..{{/unless}}
//   {{#each path}}..{{/each}}           inside: this, @index, @first, @last, ../parent
//   {{> partialName}}     include src/partials/<partialName>.html with the current context
//
// Paths: a.b.c, this, this.x, @index, ../x (parent scope), "string literals".
'use strict';

const escapeHtml = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

class SafeString { constructor(s) { this.s = String(s); } toString() { return this.s; } }
const safe = (s) => new SafeString(s);

function tokenize(src) {
  const re = /\{\{\{\s*([\s\S]+?)\s*\}\}\}|\{\{\s*([\s\S]+?)\s*\}\}/g;
  const out = [];
  let last = 0, m;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ t: 'text', v: src.slice(last, m.index) });
    if (m[1] !== undefined) out.push({ t: 'raw', v: m[1] });
    else {
      const v = m[2];
      if (v.startsWith('!')) { /* comment */ }
      else if (v.startsWith('#')) { const [kw, ...rest] = v.slice(1).trim().split(/\s+/); out.push({ t: 'open', kw, arg: rest.join(' ') }); }
      else if (v.startsWith('/')) out.push({ t: 'close', kw: v.slice(1).trim() });
      else if (v === 'else') out.push({ t: 'else' });
      else if (v.startsWith('>')) out.push({ t: 'partial', v: v.slice(1).trim() });
      else out.push({ t: 'var', v });
    }
    last = re.lastIndex;
  }
  if (last < src.length) out.push({ t: 'text', v: src.slice(last) });
  return out;
}

function parse(tokens, name) {
  const root = { children: [] };
  const stack = [root];
  for (const tok of tokens) {
    const top = stack[stack.length - 1];
    const list = top.inElse ? top.elseChildren : top.children;
    if (tok.t === 'open') {
      const node = { t: 'block', kw: tok.kw, arg: tok.arg, children: [], elseChildren: [], inElse: false };
      list.push(node); stack.push(node);
    } else if (tok.t === 'else') {
      if (stack.length === 1) throw new Error(`${name}: {{else}} outside a block`);
      top.inElse = true;
    } else if (tok.t === 'close') {
      if (stack.length === 1 || top.kw !== tok.kw) throw new Error(`${name}: unexpected {{/${tok.kw}}}`);
      stack.pop();
    } else list.push(tok);
  }
  if (stack.length !== 1) throw new Error(`${name}: unclosed {{#${stack[stack.length - 1].kw}}}`);
  return root.children;
}

function lookup(scope, path) {
  path = path.trim();
  if (/^".*"$/.test(path)) return path.slice(1, -1);
  if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
  let s = scope;
  while (path.startsWith('../')) { s = s.parent || s; path = path.slice(3); }
  if (path === 'this' || path === '.') return s.data;
  if (path.startsWith('@')) return s.meta?.[path.slice(1)];
  if (path.startsWith('this.')) path = path.slice(5);
  const parts = path.split('.');
  // Resolve in the current scope; otherwise fall back to the ROOT context only
  // (site, data, page, event, y, ...). Intermediate loop scopes need ../ explicitly,
  // so a missing field never silently picks up a same-named value from an outer item.
  const has = (sc) => sc && sc.data != null && typeof sc.data === 'object' && parts[0] in sc.data;
  let root = s;
  while (root.parent) root = root.parent;
  const cur = has(s) ? s : has(root) ? root : null;
  if (!cur) return undefined;
  let v = cur.data;
  for (const p of parts) { if (v == null) return undefined; v = v[p]; }
  return v;
}

const truthy = (v) => Array.isArray(v) ? v.length > 0 : !!v;

function createEngine({ partials = {}, helpers = {} } = {}) {
  const cache = new Map();
  const compile = (src, name = 'template') => {
    if (!cache.has(src)) cache.set(src, parse(tokenize(src), name));
    return cache.get(src);
  };

  function evalExpr(expr, scope) {
    const parts = expr.trim().match(/"[^"]*"|\S+/g) || [];
    if (parts.length > 1 && helpers[parts[0]]) {
      return helpers[parts[0]](...parts.slice(1).map((p) => lookup(scope, p)));
    }
    return lookup(scope, expr);
  }

  function renderNodes(nodes, scope) {
    let out = '';
    for (const n of nodes) {
      if (n.t === 'text') out += n.v;
      else if (n.t === 'var') { const v = evalExpr(n.v, scope); out += v instanceof SafeString ? v.s : escapeHtml(v); }
      else if (n.t === 'raw') { const v = evalExpr(n.v, scope); out += v == null ? '' : String(v); }
      else if (n.t === 'partial') {
        const [pname, ctxPath] = n.v.split(/\s+/);
        if (!(pname in partials)) throw new Error(`Unknown partial "${pname}"`);
        const s = ctxPath ? { data: lookup(scope, ctxPath), parent: scope } : scope;
        out += renderNodes(compile(partials[pname], pname), s);
      } else if (n.t === 'block') {
        const v = evalExpr(n.arg, scope);
        if (n.kw === 'if') out += renderNodes(truthy(v) ? n.children : n.elseChildren, scope);
        else if (n.kw === 'unless') out += renderNodes(!truthy(v) ? n.children : n.elseChildren, scope);
        else if (n.kw === 'each') {
          const entries = Array.isArray(v) ? v.map((x, i) => [i, x]) : v && typeof v === 'object' ? Object.entries(v) : [];
          if (!entries.length) out += renderNodes(n.elseChildren, scope);
          entries.forEach(([key, item], i) => {
            out += renderNodes(n.children, { data: item, parent: scope, meta: { key, index: i, number: i + 1, first: i === 0, last: i === entries.length - 1 } });
          });
        } else if (n.kw === 'with') out += truthy(v) ? renderNodes(n.children, { data: v, parent: scope }) : renderNodes(n.elseChildren, scope);
        else throw new Error(`Unknown block {{#${n.kw}}}`);
      }
    }
    return out;
  }

  return {
    render: (src, data, name) => renderNodes(compile(src, name), { data, parent: null }),
  };
}

module.exports = { createEngine, escapeHtml, safe, SafeString };
