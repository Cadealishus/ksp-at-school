
  // ---------------------------------------------------------------------------
  // Part mods to add with one click
  //
  // The packs on this project's own page are smaller copies of mods whose license
  // allows that. mods/catalog.json lists them, together with mods that may not be
  // copied. Those only get a link.
  // ---------------------------------------------------------------------------
  const SHOP = "https://cadealishus.github.io/ksp-at-school/mods/";
  const KINDS = { all: "All kinds", rockets: "Rockets and engines", planes: "Planes", crew: "Crew and pods", stations: "Stations and bases", rovers: "Rovers and wheels", science: "Science and probes", structure: "Structures and decoration" };
  const ORDERS = { popular: ["Most popular", (a, b) => b.popular - a.popular], parts: ["Most parts", (a, b) => b.parts - a.parts], small: ["Smallest first", (a, b) => a.size - b.size], name: ["A to Z", (a, b) => a.name.localeCompare(b.name)] };
  const shopView = { find: "", kind: "all", order: "popular", top: 0 };
  let shop = null, queue = Promise.resolve();
  const working = new Map(); // id -> what its button says
  const loadShop = () => (shop ||= fetch(SHOP + "catalog.json", { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("error " + r.status); return r.json(); }).catch((error) => { shop = null; throw error; }));

  async function download(entry, progress) {
    const response = await fetch(SHOP + entry.file);
    if (!response.ok) throw new Error("error " + response.status);
    const pieces = [], reader = response.body.getReader(); let have = 0;
    for (let r; !(r = await reader.read()).done;) { pieces.push(r.value); have += r.value.length; progress(Math.min(99, Math.round(have / entry.size * 100))); }
    return new Blob(pieces);
  }
  // One after another, so the browser only holds one pack at a time.
  function addFromShop(entry, all, tell) {
    const say = (words) => { working.set(entry.id, words); tell(entry.id); };
    say("Waiting...");
    return queue = queue.then(async () => {
      try {
        const have = new Set((await listMods()).map((m) => m.id));
        for (const e of [...(entry.needs || []).map((id) => all.find((x) => x.id === id)), entry]) {
          if (!e || have.has(PACK + e.id)) continue;
          const blob = await download(e, (percent) => say("Downloading " + percent + "%"));
          await importZip(await unpackPack(blob, (percent) => say("Unpacking " + percent + "%")), e);
        }
      } catch (error) { working.delete(entry.id); tell(entry.id, entry.name + " could not be added: " + error.message); return; }
      working.delete(entry.id);
      tell(entry.id, entry.name + " was added.");
    });
  }

  async function showCatalog(body, status, changed, installed) {
    body.append(el("p", { textContent: "Loading the list..." }));
    let list;
    try { list = await loadShop(); } catch (error) { body.replaceChildren(el("p", { textContent: "The list could not be loaded (" + error.message + "). Check your connection and open this tab again." })); return; }
    const packs = list.mods.filter((m) => !m.helper), cards = new Map();
    const count = el("span"), grid = el("div", { className: "kw-cards" }), links = el("div", { className: "kw-cards" });
    const everything = el("button", {});
    const find = el("input", { type: "search", placeholder: "Search " + packs.length + " mods", value: shopView.find, oninput: () => { shopView.find = find.value; show(); } });
    find.setAttribute("aria-label", "Search mods");
    const select = (key, options, label) => {
      const s = el("select", { onchange: () => { shopView[key] = s.value; show(); } }, ...Object.entries(options).map(([value, x]) => el("option", { value, textContent: Array.isArray(x) ? x[0] : x, selected: shopView[key] === value })));
      s.setAttribute("aria-label", label);
      return s;
    };
    const tell = async (id, message) => { // also runs when this window was closed in between
      if (message) { installed = new Map((await listMods()).map((m) => [m.id, m])); status.textContent = message; changed(); }
      if (cards.has(id)) cards.get(id).update();
      if (message) show();
    };
    function card(m) {
      const have = () => installed.has(PACK + m.id);
      const button = el("button", { onclick: async () => {
        if (!have()) return addFromShop(m, list.mods, tell);
        await removeMod(PACK + m.id);
        tell(m.id, m.name + " was removed.");
      } });
      const box = el("article", { className: "kw-card" }, m.picture ? el("img", { src: SHOP + m.picture, loading: "lazy", alt: "", width: 480, height: 270 }) : "",
        el("div", {}, el("strong", { textContent: m.name }), el("p", { className: "kw-small", textContent: "by " + m.author }), el("p", { className: "kw-about", textContent: m.about, title: m.about }),
          el("p", { textContent: m.parts + (m.parts === 1 ? " part, " : " parts, ") + megabytes(m.size) + " download, " + megabytes(m.memory) + " in the game" }),
          el("p", { className: "kw-small" }, el("a", { href: m.page, target: "_blank", rel: "noopener", textContent: "Mod page" }), " · License: " + m.license), button));
      const update = () => {
        const busy = working.get(m.id);
        button.disabled = !!busy;
        button.textContent = busy || (have() ? "Remove" : "Add");
        button.setAttribute("aria-label", button.textContent + " " + m.name);
        box.classList.toggle("kw-have", have());
      };
      update();
      return { box, update };
    }
    function show() {
      const words = shopView.find.toLowerCase().split(/\s+/).filter(Boolean), fits = (m) => words.every((w) => (m.name + " " + m.author + " " + m.about + " " + (m.id || "")).toLowerCase().includes(w));
      const hits = packs.filter((m) => fits(m) && (shopView.kind === "all" || m.kinds.includes(shopView.kind))).sort(ORDERS[shopView.order][1]);
      for (const m of hits) if (!cards.has(m.id)) cards.set(m.id, card(m));
      grid.replaceChildren(...hits.map((m) => cards.get(m.id).box));
      const fresh = hits.filter((m) => !installed.has(PACK + m.id) && !working.has(m.id)), on = [...installed.values()].filter((m) => m.on).reduce((n, m) => n + memoryOf(m), 0);
      const size = fresh.reduce((n, m) => n + m.size, 0), fitsIn = on + fresh.reduce((n, m) => n + m.memory, 0) <= ROOM;
      count.textContent = hits.length + (hits.length === 1 ? " mod" : " mods");
      everything.hidden = fresh.length < 2;
      everything.disabled = !fitsIn;
      everything.textContent = fitsIn ? "Add all " + fresh.length + " (" + megabytes(size) + ")" : "Too many to add at once";
      everything.onclick = () => { for (const m of fresh) addFromShop(m, list.mods, tell); show(); };
      const out = shopView.kind === "all" ? list.links.filter(fits) : [];
      links.replaceChildren(...out.map((m) => el("article", { className: "kw-card" }, el("div", {}, el("strong", { textContent: m.name }), el("p", { className: "kw-small", textContent: "by " + m.author }), el("p", { className: "kw-about", textContent: m.about, title: m.about }),
        m.parts ? el("p", { className: "kw-small", textContent: m.parts + " parts" }) : "", el("a", { className: "kw-open", href: m.page, target: "_blank", rel: "noopener", textContent: "Open mod page" })))));
      more.hidden = !out.length;
      if (!hits.length && !out.length) grid.append(el("p", { textContent: "No mod fits that." }));
    }
    const more = el("section", {}, el("h3", { textContent: "From their own pages" }), el("p", { textContent: "These may not be copied here. Download the zip from the mod's page, then press Import ZIP." }), links);
    body.replaceChildren(el("div", { className: "kw-tools" }, find, select("kind", KINDS, "Kind of mod"), select("order", ORDERS, "Order"), count, everything), grid, more);
    body.onscroll = () => { shopView.top = body.scrollTop; };
    show();
    body.scrollTop = shopView.top;
  }
