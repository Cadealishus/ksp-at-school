// A small ModuleManager: applies KSP mod patches to part configs. Works on plain text in, plain text out.
const MM = (() => {
  const parse = (text) => {
    const root = { name: "", vals: [], nodes: [] }, stack = [root];
    let last = "";
    for (let line of text.replace(/^\uFEFF/, "").split(/\r?\n/)) {
      line = line.replace(/\/\/.*$/, "");
      const bits = line.split(/([{}])/); // like the game, braces always count, even in the middle of a line
      for (let bit of bits) {
        if (!(bit = bit.trim())) continue;
        const top = stack[stack.length - 1];
        if (bit === "{") { const n = { name: last, vals: [], nodes: [] }; top.nodes.push(n); stack.push(n); last = ""; }
        else if (bit === "}") { if (stack.length > 1) stack.pop(); last = ""; }
        else if (bit.includes("=")) { const i = bit.indexOf("="); top.vals.push([bit.slice(0, i).trim(), bit.slice(i + 1).trim()]); }
        else last = bit;
      }
    }
    return root;
  };
  const print = (n, pad = "") => n.vals.map(([k, v]) => `${pad}${k} = ${v}\n`).join("") +
    n.nodes.map((c) => `${pad}${c.name}\n${pad}{\n${print(c, pad + "\t")}${pad}}\n`).join("");
  const copy = (n) => ({ name: n.name, vals: n.vals.map((v) => [...v]), nodes: n.nodes.map(copy) });
  const value = (n, k) => { const v = n.vals.find((x) => x[0] === k); return v && v[1]; };
  const wild = (p, s) => p.split("|").some((q) => new RegExp("^" + q.trim().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".") + "$").test(s));
  // Splits on a character, but not inside brackets.
  const split = (s, chars) => { const out = [""]; let d = 0; for (const c of s) { if (c === "[") d++; if (c === "]") d--; if (!d && chars.includes(c)) out.push(""); else out[out.length - 1] += c; } return out; };
  // "@MODULE[ModuleEngines*]:HAS[#a[b]],1" -> its pieces
  const head = (s) => {
    const parts = split(s, ":"), tags = {};
    let first = parts.shift(), index = null;
    const cut = (t) => { const [a, i] = split(t, ","); if (i !== undefined) index = i.trim(); return a; };
    first = cut(first);
    for (const p of parts) { const m = /^(\w+)(?:\[(.*)\])?$/s.exec(cut(p).trim()); if (m) tags[m[1].toUpperCase()] = m[2] || ""; }
    const m = /^([@!\-%&+$|#*]?)([^[]*)(?:\[(.*)\])?$/s.exec(first.trim()) || [];
    return { op: m[1] || "", type: (m[2] || "").trim(), sel: m[3], index, tags };
  };
  const has = (n, rule) => split(rule, ",&").every((r) => {
    r = r.trim(); if (!r) return true;
    const h = /^([@!#~\-])([^[]*)(?:\[(.*?)\])?(:HAS\[(.*)\])?$/s.exec(r); if (!h) return true;
    const [, op, key, arg, , deep] = h;
    if (op === "#" || op === "~") { const hit = n.vals.some(([k, v]) => wild(key, k) && (arg === undefined || arg === "" || wild(arg, v))); return op === "#" ? hit : !hit; }
    const hit = n.nodes.some((c) => c.name === key && (!arg || wild(arg, value(c, "name") || "")) && (!deep || has(c, deep)));
    return op === "@" ? hit : !hit;
  });
  const needs = (rule, mods) => split(rule, ",&").every((g) => g.split("|").some((x) => { x = x.trim(); const no = /^!/.test(x); const on = mods.has(x.replace(/^!/, "").toLowerCase()); return no ? !on : on; }));
  // "key:NEEDS[mod]" on a single value: the bare key, or null if it is not wanted.
  const wantedKey = (key, mods) => { const m = /^(.*?):NEEDS\[([^\]]*)\](.*)$/i.exec(key); return !m ? key : needs(m[2], mods) ? m[1] + m[3] : null; };
  // "#$../MODULE[x]/key$" in a value stands for another value. path: the nodes from the top down to this one.
  const filled = (v, path) => (v[0] !== "#" || !v.includes("$") ? v : v.slice(1).replace(/\$([^$]+)\$/g, (whole, where) => {
    let at = [...path];
    const steps = split(where.trim(), "/"), last = steps.pop();
    if (steps[0] === "") { at = at.slice(0, 1); steps.shift(); }
    for (const s of steps) {
      if (s === "..") { at.pop(); continue; }
      if (s[0] === "@" || !at.length) return whole;
      const h = head(s), hits = at[at.length - 1].nodes.filter((c) => c.name === h.type && (!h.sel || wild(h.sel, value(c, "name") || "")) && (h.tags.HAS === undefined || has(c, h.tags.HAS)));
      const next = hits[+(h.index || 0)]; if (!next) return whole;
      at.push(next);
    }
    const m = /^([^,[]+)(?:,(\d+))?(?:\[(\d+)(?:,(.))?\])?$/.exec(last.trim());
    if (!m || !at.length) return whole;
    const hit = at[at.length - 1].vals.filter((x) => x[0] === m[1].trim())[+(m[2] || 0)];
    return !hit ? whole : m[3] === undefined ? hit[1] : (hit[1].split(m[4] || ",")[+m[3]] || "").trim();
  }));
  const fillAll = (n, path) => { const here = [...path, n]; for (const v of n.vals) v[1] = filled(v[1], here); for (const c of n.nodes) fillAll(c, here); return n; };
  const pick = (list, index) => (index === "*" ? list : list.slice(+(index || 0)).slice(0, 1));
  const clean = (n, mods) => {
    const h = head(n.name);
    return { name: h.type || n.name, vals: n.vals.map(([k, v]) => [wantedKey(k, mods), v]).filter(([k]) => k !== null).map(([k, v]) => [k.replace(/^[%&]/, ""), v]), nodes: n.nodes.filter((c) => { const t = head(c.name).tags.NEEDS; return t === undefined || needs(t, mods); }).filter((c) => !/^[!-]/.test(c.name)).map((c) => clean(c, mods)) };
  };
  const apply = (target, patch, mods, above = []) => {
    const here = [...above, target];
    for (const [key0, v0] of patch.vals) {
      const raw = wantedKey(key0, mods), v = filled(v0, here);
      if (raw === null) continue;
      const m = /^([@!\-%&]?)([^,\s]+?)\s*(?:,\s*([\d*]+))?\s*([+\-*/^!]?)$/.exec(raw);
      if (!m) { target.vals.push([raw, v]); continue; }
      const [, op, key, index, math] = m, hits = pick(target.vals.filter((x) => wild(key, x[0])), index);
      if (op === "!" || op === "-") target.vals = target.vals.filter((x) => !(index === undefined ? wild(key, x[0]) : hits.includes(x)));
      else if (op === "@" || (op === "%" && hits.length)) for (const x of hits) {
        if (math === "^") { const [, a, b] = v.split(v[0]); x[1] = x[1].replace(new RegExp(a, "g"), b); }
        else if (math) { const a = +x[1], b = +v; x[1] = String({ "+": a + b, "-": a - b, "*": a * b, "/": a / b, "!": a ** b }[math]); }
        else x[1] = v;
      }
      else if (op === "&" ? !hits.length : true) target.vals.push([key, v]);
    }
    for (const p of patch.nodes) {
      const h = head(p.name);
      if (h.tags.NEEDS !== undefined && !needs(h.tags.NEEDS, mods)) continue;
      if (!h.op) { const c = clean(p, mods); target.nodes.push(c); fillAll(c, here); continue; }
      const all = target.nodes.filter((c) => c.name === h.type && (!h.sel || wild(h.sel, value(c, "name") || "")) && (h.tags.HAS === undefined || has(c, h.tags.HAS)));
      const hits = pick(all, h.index);
      if (h.op === "!" || h.op === "-") target.nodes = target.nodes.filter((c) => !hits.includes(c));
      else if (h.op === "@" || (h.op === "%" && hits.length)) hits.forEach((c) => apply(c, p, mods, here));
      else if (h.op === "+" || h.op === "$") for (const c of hits) { const d = copy(c); target.nodes.push(d); apply(d, p, mods, here); }
      else if (h.op === "%" || (h.op === "&" && !hits.length)) { const d = { name: h.type, vals: h.sel ? [["name", h.sel]] : [], nodes: [] }; target.nodes.push(d); apply(d, p, mods, here); }
    }
  };
    // Runs all patches over all config nodes, in ModuleManager's order.
  // files: [{ nodes }], patches: [node]. Returns the files that changed.
  const run = (files, patches, mods, skip = () => false) => {
    for (const p of patches) { const f = head(p.name).tags.FOR; if (f) mods.add(f.toLowerCase()); }
    const order = (t) => {
      if ("FIRST" in t) return "0"; if ("LAST" in t) return "8" + t.LAST.toLowerCase(); if ("FINAL" in t) return "9";
      for (const [i, k] of ["BEFORE", "FOR", "AFTER"].entries()) if (k in t) return "2" + t[k].toLowerCase() + "\u0001" + i;
      return "1";
    };
    const list = patches.map((node, i) => ({ node, i, h: head(node.name) }))
      .filter(({ h }) => (h.tags.NEEDS === undefined || needs(h.tags.NEEDS, mods)) && ["BEFORE", "AFTER"].every((k) => !(k in h.tags) || mods.has(h.tags[k].toLowerCase())))
      .map((x) => ({ ...x, key: order(x.h.tags) })).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : a.i - b.i));
    const changed = new Set(), byType = new Map(); let applied = 0;
    const add = (file, node) => { if (!byType.has(node.name)) byType.set(node.name, []); byType.get(node.name).push({ file, node }); };
    for (const file of files) for (const node of file.nodes) add(file, node);
    for (const { node: p, h } of list) {
      let hit = false;
      for (const t of [...(byType.get(h.type) || [])]) {
        if (h.sel !== undefined && !wild(h.sel.replace(/,/g, "|"), value(t.node, "name") || "")) continue;
        if (h.tags.HAS !== undefined && !has(t.node, h.tags.HAS)) continue;
        if (skip(t.node, p)) continue;
        hit = true; changed.add(t.file);
        if (h.op === "!" || h.op === "-") { t.file.nodes = t.file.nodes.filter((n) => n !== t.node); byType.set(h.type, byType.get(h.type).filter((x) => x !== t)); }
        else if (h.op === "+" || h.op === "$") { const c = copy(t.node); c.fresh = true; apply(c, p, mods); t.file.nodes.push(c); add(t.file, c); }
        else { apply(t.node, p, mods); t.node.patched = true; }
      }
      if (hit) applied++;
    }
    return { changed, applied };
  };
  // A config node without its :NEEDS and other tags, or null if it is not wanted.
  const plain = (n, mods) => { const t = head(n.name).tags; return t.NEEDS !== undefined && !needs(t.NEEDS, mods) ? null : clean(n, mods); };
  const isPatch = (n) => /^[@+$%!\-|]/.test(n.name);
  return { parse, print, head, has, needs, wild, value, apply, run, plain, isPatch };
})();
