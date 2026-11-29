(() => {
  const FRAME_MAX_H = 1080;
  const POS_KEY = 'aoe2-overlay-pos2';
  const SCALE_KEY = 'aoe2-overlay-scale';
  const DEFAULT_SCALE = 0.893;
  const COLORS = { blue: '#5b86ff', red: '#ff5252', green: '#4bd65f', yellow: '#ffd60a', cyan: '#34d8f2', purple: '#db6cf2', orange: '#ff9a33' };

  let active = false;
  let root, sides = [], hidden = false, scanning = false, userScale = 0.893, resizeObs;
  let last = null, civs = null, videoKey = null;

  const el = (tag, props = {}, children = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k === 'style') Object.assign(n.style, v);
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c != null && c !== false) n.append(c);
    return n;
  };

  const TYPE_WORDS = { Cavalry: 'Cav', Infantry: 'Inf', Gunpowder: 'Gun', Defensive: 'Def', Elephant: 'Eleph', 'Counter-Units': 'Counter' };
  const shortType = (t) =>
    t
      .replace(/Cavalry Archer/g, 'Cav Arch')
      .replace(/Foot Archer/g, 'Foot Arch')
      .split(/\s+and\s+/)
      .map((p) => TYPE_WORDS[p] || p)
      .join(' · ');

  const COUNTERS = {
    cavalry: ['pike', 'camel', 'monk'],
    camel: ['pike', 'champ', 'archer'],
    archer: ['skirm', 'knight', 'eagle', 'onager'],
    cavarcher: ['skirm', 'knight', 'onager'],
    infantry: ['archer', 'hc', 'scorpion'],
    elephant: ['pike', 'monk', 'camel'],
    gunpowder: ['skirm', 'lightcav', 'onager'],
    siege: ['lightcav', 'eagle', 'knight', 'champ', 'bombard'],
    monk: ['lightcav', 'eagle', 'archer'],
    defensive: ['treb', 'bombard', 'ram'],
    counter: ['archer', 'champ'],
    lightcav: ['pike', 'camel', 'knight'],
    eagle: ['champ', 'knight', 'hc'],
    skirm: ['knight', 'champ', 'lightcav', 'eagle'],
    spear: ['archer', 'champ', 'hc'],
    ship: ['fire', 'demo'],
    fireship: ['demo', 'galley'],
    demoship: ['galley'],
    cannonship: ['fire', 'demo', 'galley'],
  };

  const WEAK = {
    pike: ['archer', 'infantry', 'gunpowder', 'siege', 'cavarcher'],
    camel: ['spear', 'infantry', 'monk', 'archer'],
    monk: ['lightcav', 'eagle', 'siege', 'cavarcher'],
    skirm: ['cavalry', 'lightcav', 'infantry', 'siege', 'eagle'],
    knight: ['spear', 'camel', 'monk', 'elephant'],
    lightcav: ['spear', 'camel', 'cavalry', 'elephant'],
    onager: ['cavalry', 'lightcav', 'siege'],
    archer: ['skirm', 'cavalry', 'siege', 'eagle', 'cavarcher', 'lightcav'],
    hc: ['archer', 'siege', 'cavalry', 'skirm'],
    bombard: ['cavalry', 'lightcav', 'infantry'],
    champ: ['archer', 'gunpowder', 'cavarcher', 'cavalry'],
    scorpion: ['cavalry', 'lightcav', 'siege'],
    ram: ['infantry', 'cavalry', 'lightcav'],
    treb: ['cavalry', 'lightcav'],
    galley: ['fireship'],
    fire: ['demoship'],
    demo: ['ship'],
    eagle: ['infantry', 'gunpowder', 'cavalry'],
  };

  const MAIN_SHARE = 0.15;

  function mainUnits(army) {
    const total = army.reduce((a, u) => a + u.n, 0);
    return army.filter((u, i) => i === 0 || u.n >= total * MAIN_SHARE);
  }

  const AGE_NAMES = ['', 'Dark Age', 'Feudal Age', 'Castle Age', 'Imperial Age'];
  const AGE_ICONS = ['', 'dark', 'feudal', 'castle', 'imperial'];

  const tierFor = (c, age) => (age ? (c.tiers || [c]).find((t) => (t.age || 0) <= age) : c);

  function bestCounter(me, army, age) {
    const units = mainUnits(army);
    const picks = [];
    for (const [key, c] of Object.entries(me.counters || {})) {
      const tier = tierFor(c, age);
      if (!tier) continue;
      const line = c.as || key;
      let score = 0;
      for (const u of units) {
        const rank = (COUNTERS[u.cls] || []).indexOf(line);
        if (rank >= 0) score += u.n * Math.max(0.5, 3 - rank);
        if ((WEAK[line] || []).includes(u.cls)) score -= u.n * 1.5;
      }
      if (c.as) score *= 1.1;
      if (score > 0) picks.push({ tier, score });
    }
    const seen = new Set();
    const top = picks.sort((a, b) => b.score - a.score).filter((p) => !seen.has(p.tier.name) && seen.add(p.tier.name)).slice(0, 2);
    return top.length ? { units: top.map((p) => p.tier), vs: units } : null;
  }

  function countersVs(me, opp, age) {
    const score = {};
    for (const [threat, weight] of Object.entries(opp.threats || {}))
      (COUNTERS[threat] || []).forEach((line, i) => {
        if (me.counters?.[line] && tierFor(me.counters[line], age)) score[line] = (score[line] || 0) + weight * (3 - i);
      });
    return Object.entries(score)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([line]) => tierFor(me.counters[line], age));
  }


  const currentVideoId = () => new URLSearchParams(location.search).get('v') || location.pathname;
  const ytPlayer = () => document.querySelector('#movie_player');
  const video = () => {
    const yt = document.querySelector('#movie_player video');
    if (yt) return yt;
    let best = null, area = 0;
    for (const v of document.querySelectorAll('video')) {
      const r = v.getBoundingClientRect();
      if (v.videoWidth && r.width * r.height > area) { best = v; area = r.width * r.height; }
    }
    return best;
  };
  const floating = () => !ytPlayer();
  const host = () => ytPlayer() || (document.fullscreenElement?.contains(video()) ? document.fullscreenElement : document.body);
  const frameRect = () => (floating() ? video()?.getBoundingClientRect() : host().getBoundingClientRect());

  function syncFloating() {
    if (!root || !floating()) return;
    const r = video()?.getBoundingClientRect();
    if (!r) return;
    Object.assign(root.style, { inset: 'auto', position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: 2147483000 });
  }

  let unitInfo = null, tip = null, tipTimer = 0;
  const RES = { Food: 'F', Wood: 'W', Gold: 'G', Stone: 'S' };

  function onTipOver(e) {
    const t = e.target.closest?.('[data-unit]');
    if (!t || t.contains(e.relatedTarget)) return;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(() => showTip(t), 350);
  }

  function onTipOut(e) {
    const t = e.target.closest?.('[data-unit]');
    if (!t || t.contains(e.relatedTarget)) return;
    clearTimeout(tipTimer);
    tip?.remove();
    tip = null;
  }

  async function showTip(t) {
    unitInfo ??= await fetch(chrome.runtime.getURL('data/units.json')).then((r) => r.json()).catch(() => ({}));
    const u = unitInfo[t.dataset.unit];
    if (!u || !t.isConnected || !root) return;
    tip?.remove();
    const stats = [`HP ${u.hp}`, `Atk ${u.atk}`, `Armor ${u.armor[0]}/${u.armor[1]}`, u.range > 0 && `Range ${u.range}`].filter(Boolean).join(' · ');
    tip = el('div', { class: 'aoe2ov-tip' }, [
      el('div', { class: 'aoe2ov-tip-head' }, [
        el('img', { src: chrome.runtime.getURL(`assets/units/${t.dataset.unit}.png`), alt: '' }),
        el('div', {}, [el('b', { text: u.name }), el('span', { class: 'aoe2ov-tip-age', text: [AGE_NAMES[u.age], Object.entries(u.cost).map(([k, v]) => `${v}${RES[k] || k}`).join(' ')].filter(Boolean).join(' · ') })]),
      ]),
      t.dataset.note && el('div', { class: 'aoe2ov-tip-note', text: t.dataset.note }),
      u.about && el('div', { class: 'aoe2ov-tip-about', text: u.about }),
      el('div', { class: 'aoe2ov-tip-stats', text: stats }),
      u.strong && el('div', { class: 'aoe2ov-tip-strong' }, [el('b', { text: 'Strong vs ' }), u.strong]),
      u.weak && el('div', { class: 'aoe2ov-tip-weak' }, [el('b', { text: 'Weak vs ' }), u.weak]),
    ]);
    root.append(tip);
    const rr = root.getBoundingClientRect(), r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    let top = r.bottom - rr.top + 4;
    if (top + h > rr.height && r.top - rr.top - h - 4 >= 0) top = r.top - rr.top - h - 4;
    const left = Math.max(4, Math.min(r.left - rr.left, rr.width - w - 4));
    Object.assign(tip.style, { left: `${left}px`, top: `${Math.max(4, top)}px` });
  }

  function ensureUi() {
    if (root && root.isConnected && root.parentElement === host()) return;
    root?.remove();
    sides = [0, 1].map((i) => el('div', { class: `aoe2ov-side aoe2ov-side${i + 1}`, 'data-pos': `side${i}` }));
    sides[0].dataset.origin = 'left';
    sides[1].dataset.origin = 'right';
    root = el('div', { class: 'aoe2ov-root' }, sides);
    root.addEventListener('mouseover', onTipOver);
    root.addEventListener('mouseout', onTipOut);
    host().append(root);
    syncFloating();
    for (const node of sides) makeDraggable(node);
    chrome.storage.local.get([POS_KEY, SCALE_KEY]).then((r) => {
      const pos = r[POS_KEY] || {};
      for (const node of sides) if (pos[node.dataset.pos]) place(node, pos[node.dataset.pos]);
      userScale = r[SCALE_KEY] || DEFAULT_SCALE;
      applyScale();
    });
    resizeObs?.disconnect();
    resizeObs = new ResizeObserver(applyScale);
    resizeObs.observe(host());
    if (video()) resizeObs.observe(video());
    applyScale();
    root.classList.toggle('aoe2ov-hidden', hidden);
    if (last && civs) render(last);
  }

  function activate() {
    active = true;
    ensureUi();
    setHidden(false);
    scan();
  }

  function deactivate() {
    active = false;
    setHidden(true);
  }

  function setHidden(v) {
    hidden = v;
    root?.classList.toggle('aoe2ov-hidden', hidden);
  }

  function applyScale() {
    if (!root) return;
    syncFloating();
    const h = frameRect()?.height || 720;
    const z = Math.min(2.2, Math.max(0.55, h / 720)) * userScale;
    for (const node of sides) {
      const o = node.dataset.origin;
      node.style.transformOrigin = o === 'right' ? 'top right' : 'top left';
      node.style.transform = `scale(${z.toFixed(3)})`;
    }
  }

  function bump(dir) {
    userScale = Math.min(2.5, Math.max(0.5, +(userScale * (dir > 0 ? 1.12 : 1 / 1.12)).toFixed(3)));
    chrome.storage.local.set({ [SCALE_KEY]: userScale });
    applyScale();
  }

  function place(node, { left, top }) {
    Object.assign(node.style, { left: `${left}%`, top: `${top}%`, right: 'auto' });
    node.dataset.origin = 'left';
    applyScale();
  }

  function makeDraggable(node) {
    node.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const box = node.parentElement.getBoundingClientRect();
      const start = node.getBoundingClientRect();
      const dx = e.clientX - start.left, dy = e.clientY - start.top;
      let moved = false;
      const move = (ev) => {
        moved = true;
        const left = Math.min(Math.max(0, ev.clientX - dx - box.left), box.width - start.width);
        const top = Math.min(Math.max(0, ev.clientY - dy - box.top), box.height - 20);
        place(node, { left: (left / box.width) * 100, top: (top / box.height) * 100 });
      };
      const up = async () => {
        removeEventListener('mousemove', move, true);
        removeEventListener('mouseup', up, true);
        if (!moved) return;
        node.dataset.dragged = '1';
        setTimeout(() => delete node.dataset.dragged, 0);
        const pos = (await chrome.storage.local.get(POS_KEY))[POS_KEY] || {};
        pos[node.dataset.pos] = { left: parseFloat(node.style.left), top: parseFloat(node.style.top) };
        chrome.storage.local.set({ [POS_KEY]: pos });
      };
      addEventListener('mousemove', move, true);
      addEventListener('mouseup', up, true);
    });
    for (const ev of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'wheel']) node.addEventListener(ev, (e) => e.stopPropagation());
  }

  function versus(entry, opp, matchup, side) {
    const me = civs[entry.civ], other = civs[opp.civ];
    if (!me || !other) return null;
    const picks = countersVs(me, other, entry.age);
    const wr = matchup ? matchup.p[side] : null;
    return el('div', { class: 'aoe2ov-line aoe2ov-vs' }, [
      el('span', { class: 'aoe2ov-vslabel', text: matchup?.map ? `vs ${other.code} · ${matchup.map}` : `vs ${other.code}` }),
      ...picks.map((u) => el('img', { class: 'aoe2ov-uu', src: chrome.runtime.getURL(`assets/units/${u.icon}.png`), alt: u.name, 'data-unit': u.icon, 'data-note': `Good vs ${other.name}` })),
      wr != null && el('span', {
        class: `aoe2ov-wr ${wr >= 50 ? 'aoe2ov-wr-up' : 'aoe2ov-wr-down'}`,
        text: `${Math.round(wr)}% WR`,
        title: `${me.name} win rate vs ${other.name}${matchup.map ? ` on ${matchup.map}` : ' (all maps)'}: ${wr.toFixed(1)}% · RM 1v1, 1900+ Elo, ${matchup.games} games`,
      }),
    ]);
  }

  function armyLine(res, side, entry) {
    const army = res?.armies?.[1 - side];
    const me = civs[entry.civ];
    if (!army?.length || !me) return null;
    const pick = bestCounter(me, army, entry.age);
    if (!pick) return null;
    const vs = pick.vs.map((u) => `${u.n} ${u.unit}`).join(', ');
    const ageNote = entry.age ? `${AGE_NAMES[entry.age]}${entry.ageSrc === 'icon' ? '' : ' (estimated)'} · ` : '';
    return el('div', { class: 'aoe2ov-line aoe2ov-army' }, [
      entry.age && el('img', { class: 'aoe2ov-age', src: chrome.runtime.getURL(`assets/ages/${AGE_ICONS[entry.age]}.png`), alt: AGE_NAMES[entry.age] }),
      el('span', { class: 'aoe2ov-vslabel', text: 'Should build', title: `${ageNote}Best against the enemy army: ${vs}` }),
      ...pick.units.map((u, i) => el('span', { class: 'aoe2ov-pick' }, [
        i > 0 && el('span', { class: 'aoe2ov-sep', text: '+' }),
        el('img', { class: 'aoe2ov-uu', src: chrome.runtime.getURL(`assets/units/${u.icon}.png`), alt: u.name, 'data-unit': u.icon }),
        el('b', { class: 'aoe2ov-build', text: u.name, 'data-unit': u.icon }),
      ])),
    ]);
  }

  function mapLine(res, side, entry) {
    const idx = (res?.teams?.[side] || []).indexOf(entry);
    const r = res?.mapRates?.[side]?.[idx];
    if (!res?.map || !r) return null;
    return el('div', { class: 'aoe2ov-line aoe2ov-map' }, [
      el('span', { class: 'aoe2ov-vslabel', text: `on ${res.map}` }),
      el('span', {
        class: `aoe2ov-wr ${r.wr >= 50 ? 'aoe2ov-wr-up' : 'aoe2ov-wr-down'}`,
        text: `${Math.round(r.wr)}% WR`,
        title: `${civs[entry.civ].name} on ${res.map}: ${r.wr.toFixed(1)}% win rate in RM 1v1 (1900+, ${r.games} games)`,
      }),
    ]);
  }

  function row(entry, side, res) {
    const c = civs[entry.civ];
    if (!c) return el('div', { class: 'aoe2ov-row', text: entry.civ });
    const color = COLORS[entry.color] || '#e6e6e6';
    const details = el('div', { class: 'aoe2ov-details' }, [
      el('div', { class: 'aoe2ov-dlabel', text: 'Best units' }),
      el('ol', { class: 'aoe2ov-best' }, c.bestUnits.map((u, i) =>
        el('li', {}, [el('i', { text: String(i + 1) }), el('img', { src: chrome.runtime.getURL(`assets/units/${u.icon}.png`), alt: '', 'data-unit': u.icon }), el('span', { text: u.name })])
      )),
      el('div', { class: 'aoe2ov-dname', text: `${c.name} · ${c.type}` }),
      el('ul', {}, c.bonuses.map((b) => el('li', { text: b }))),
      c.teamBonus && el('div', { class: 'aoe2ov-dteam', text: `Team: ${c.teamBonus}` }),
    ]);
    const node = el('div', { class: 'aoe2ov-row', style: { borderColor: color } }, [
      el('div', { class: 'aoe2ov-line' }, [
        el('img', { class: 'aoe2ov-emblem', src: chrome.runtime.getURL(`assets/emblems/${entry.civ}.png`), alt: '' }),
        el('b', { class: 'aoe2ov-code', text: c.code, style: { color }, title: `${c.name} · ${c.type}` }),
        el('span', { class: `aoe2ov-spike aoe2ov-spike-${c.spike.toLowerCase()}`, text: c.spike }),
        el('span', { class: 'aoe2ov-type', text: shortType(c.type), title: `${c.type} civilization` }),
        entry.player && el('span', { class: 'aoe2ov-player', text: entry.player.name, style: { color }, title: entry.player.elo ? `${entry.player.name} · RM 1v1 Elo ${entry.player.elo}` : entry.player.name }),
      ]),
      el('div', { class: 'aoe2ov-line aoe2ov-line2' }, [
        ...c.uu.map((u) => el('img', { class: 'aoe2ov-uu', src: chrome.runtime.getURL(`assets/units/${u.icon}.png`), alt: u.name, 'data-unit': u.icon })),
        el('span', { class: 'aoe2ov-uuname', text: c.uu.map((u) => u.name).join(', ') }),
      ]),
      res?.oneVsOne && versus(entry, res.teams[1 - side][0], res.matchup, side),
      !res?.oneVsOne && mapLine(res, side, entry),
      armyLine(res, side, entry),
      details,
    ]);
    node.addEventListener('click', () => {
      if (!node.parentElement?.dataset.dragged) node.classList.toggle('aoe2ov-open');
    });
    return node;
  }

  function rescanButton() {
    const b = el('button', { class: 'aoe2ov-rescan', title: 'Rescan (Alt+S)', text: '\u21bb Rescan' });
    b.addEventListener('mousedown', (e) => e.stopPropagation());
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      scan(true);
    });
    return b;
  }

  function render(res) {
    const teams = res.teams || [];
    const oneVsOne = teams.length === 2 && teams[0]?.length === 1 && teams[1]?.length === 1;
    sides.forEach((side, i) => {
      const rows = (teams[i] || []).map((e) => row(e, i, { ...res, oneVsOne }));
      side.replaceChildren(...(i === 0 && rows.length ? [rescanButton(), ...rows] : rows));
    });
  }

  function grabFrame(v) {
    const h = Math.min(FRAME_MAX_H, v.videoHeight);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((v.videoWidth * h) / v.videoHeight);
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  async function scan(force = false) {
    if (scanning || !active) return;
    const v = video();
    ensureUi();
    setHidden(false);
    if (!v || !v.videoWidth || v.readyState < 2 || document.querySelector('#movie_player.ad-showing')) {
      chrome.runtime.sendMessage({ type: 'badge', state: 'none' }).catch(() => {});
      return;
    }
    const key = currentVideoId();
    if (key !== videoKey) {
      videoKey = key;
      last = null;
      render({ teams: [] });
    }
    let dataUrl;
    try {
      dataUrl = grabFrame(v);
    } catch {
      chrome.runtime.sendMessage({ type: 'badge', state: 'error' }).catch(() => {});
      return;
    }
    scanning = true;
    root?.classList.add('aoe2ov-scanning');
    chrome.runtime.sendMessage({ type: 'badge', state: 'scanning' }).catch(() => {});
    const extra = [];
    if (!v.paused) {
      for (let i = 0; i < 2; i++) {
        await new Promise((r) => setTimeout(r, 400));
        try { extra.push(grabFrame(v)); } catch {}
      }
    }
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'frame', dataUrl, extra, videoId: key, force });
    } catch {
      return;
    } finally {
      scanning = false;
      root?.classList.remove('aoe2ov-scanning');
    }
    if (!res || res.status === 'busy' || res.status === 'error') return;
    civs = res.civs;
    if (res.teams) {
      last = res;
      render(res);
    }
  }

  addEventListener(
    'keydown',
    (e) => {
      if (!active || !e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === 'KeyS') {
        e.preventDefault();
        scan();
      } else if (e.code === 'Equal' || e.code === 'Minus') {
        e.preventDefault();
        bump(e.code === 'Equal' ? 1 : -1);
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        setHidden(!hidden);
      }
    },
    true
  );

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'toggle') return;
    if (active) deactivate();
    else activate();
  });

  const hello = () => chrome.runtime.sendMessage({ type: 'hello' }).catch(() => {});
  hello();
  addEventListener('pageshow', hello);
  let lastUrl = location.href;
  setInterval(() => {
    if (active) {
      if (root && root.parentElement !== host()) ensureUi();
      syncFloating();
    }
    if (location.href === lastUrl) return;
    lastUrl = location.href;
    hello();
    if (!videoKey || currentVideoId() === videoKey) return;
    deactivate();
    last = null;
    videoKey = null;
    render({ teams: [] });
  }, 500);
  addEventListener('resize', syncFloating);
  addEventListener('scroll', syncFloating, true);
  document.addEventListener('fullscreenchange', () => active && ensureUi());
})();
