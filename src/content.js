(() => {
  const FRAME_MAX_H = 1080;
  const POS_KEY = 'aoe2-overlay-pos2';
  const SCALE_KEY = 'aoe2-overlay-scale';
  const COLORS = { blue: '#5b86ff', red: '#ff5252', green: '#4bd65f', yellow: '#ffd60a', cyan: '#34d8f2', purple: '#db6cf2', orange: '#ff9a33' };

  let active = false;
  let scanBtn;
  let root, bar, statusEl, winEl, sides = [], hidden = false, scanning = false, userScale = 1, resizeObs;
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

  const currentVideoId = () => new URLSearchParams(location.search).get('v') || location.pathname;
  const video = () => document.querySelector('#movie_player video') || document.querySelector('video');
  const host = () => document.querySelector('#movie_player') || document.body;
  const pct = (p) => `${Math.round(p * 100)}%`;

  function ensureUi() {
    if (root && root.isConnected && root.parentElement === host()) return;
    root?.remove();
    statusEl = el('span', { class: 'aoe2ov-status', text: 'Alt+S' });
    winEl = el('span', { class: 'aoe2ov-win' });
    bar = el('div', { class: 'aoe2ov-bar', 'data-pos': 'bar' }, [
      (scanBtn = el('button', { class: 'aoe2ov-scan', title: 'Scan civs (Alt+S)', text: 'Scan', onclick: (e) => { e.stopPropagation(); scan(); } })),
      winEl,
      statusEl,
      el('button', { class: 'aoe2ov-btn', title: 'Smaller (Alt+-)', text: 'A−', onclick: (e) => { e.stopPropagation(); bump(-1); } }),
      el('button', { class: 'aoe2ov-btn', title: 'Bigger (Alt+=)', text: 'A+', onclick: (e) => { e.stopPropagation(); bump(1); } }),
      el('button', { class: 'aoe2ov-btn', title: 'Close (extension icon to reopen)', text: '×', onclick: (e) => { e.stopPropagation(); deactivate(); } }),
    ]);
    sides = [0, 1].map((i) => el('div', { class: `aoe2ov-side aoe2ov-side${i + 1}`, 'data-pos': `side${i}` }));
    bar.dataset.origin = 'center';
    sides[0].dataset.origin = 'left';
    sides[1].dataset.origin = 'right';
    root = el('div', { class: 'aoe2ov-root' }, [bar, ...sides]);
    host().append(root);
    for (const node of [bar, ...sides]) makeDraggable(node);
    chrome.storage.local.get([POS_KEY, SCALE_KEY]).then((r) => {
      const pos = r[POS_KEY] || {};
      for (const node of [bar, ...sides]) if (pos[node.dataset.pos]) place(node, pos[node.dataset.pos]);
      userScale = r[SCALE_KEY] || 1;
      applyScale();
    });
    resizeObs?.disconnect();
    resizeObs = new ResizeObserver(applyScale);
    resizeObs.observe(host());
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
    resizeObs?.disconnect();
    root?.remove();
    root = null;
    last = null;
    videoKey = null;
  }

  function setHidden(v) {
    hidden = v;
    root?.classList.toggle('aoe2ov-hidden', hidden);
  }

  function applyScale() {
    if (!root) return;
    const h = host().getBoundingClientRect().height || 720;
    const z = Math.min(2.2, Math.max(0.55, h / 720)) * userScale;
    for (const node of [bar, ...sides]) {
      const o = node.dataset.origin;
      node.style.transformOrigin = o === 'center' ? 'top center' : o === 'right' ? 'top right' : 'top left';
      node.style.transform = `${o === 'center' ? 'translateX(-50%) ' : ''}scale(${z.toFixed(3)})`;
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
      if (e.target.closest('button') || e.button !== 0) return;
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

  function row(entry, side) {
    const c = civs[entry.civ];
    if (!c) return el('div', { class: 'aoe2ov-row', text: entry.civ });
    const color = COLORS[entry.color] || '#e6e6e6';
    const details = el('div', { class: 'aoe2ov-details' }, [
      el('div', { class: 'aoe2ov-dname', text: `${c.name} · ${c.type}` }),
      el('ul', {}, c.bonuses.map((b) => el('li', { text: b }))),
      c.teamBonus && el('div', { class: 'aoe2ov-dteam', text: `Team: ${c.teamBonus}` }),
    ]);
    const node = el('div', { class: 'aoe2ov-row', style: { borderColor: color } }, [
      el('div', { class: 'aoe2ov-line' }, [
        el('img', { class: 'aoe2ov-emblem', src: chrome.runtime.getURL(`assets/emblems/${entry.civ}.png`), alt: '' }),
        el('b', { class: 'aoe2ov-code', text: c.code, style: { color }, title: `${c.name} · ${c.type}` }),
        el('span', { class: `aoe2ov-spike aoe2ov-spike-${c.spike.toLowerCase()}`, text: c.spike }),
        entry.player && el('span', { class: 'aoe2ov-player', text: entry.player.name, style: { color }, title: [entry.player.name, entry.player.team, entry.player.elo && `Elo ${entry.player.elo}`].filter(Boolean).join(' · ') }),
      ]),
      el('div', { class: 'aoe2ov-line aoe2ov-line2' }, [
        ...c.uu.map((u) => el('img', { class: 'aoe2ov-uu', src: chrome.runtime.getURL(`assets/units/${u.icon}.png`), alt: u.name, title: u.name })),
        el('span', { class: 'aoe2ov-uuname', text: c.uu.map((u) => u.name).join(', ') }),
      ]),
      details,
    ]);
    node.addEventListener('click', () => {
      if (!node.parentElement?.dataset.dragged) node.classList.toggle('aoe2ov-open');
    });
    return node;
  }

  function render(res) {
    const teams = res.teams || [];
    sides.forEach((side, i) => side.replaceChildren(...(teams[i] || []).map((e) => row(e, i))));
    if (res.win) {
      const [a, b] = res.win.p;
      const note = res.win.known.some((k, i) => k < res.win.total[i]) ? ` (${res.win.known[0]}/${res.win.total[0]} vs ${res.win.known[1]}/${res.win.total[1]} players)` : '';
      winEl.replaceChildren(
        el('b', { text: pct(a) }),
        el('span', { class: 'aoe2ov-winbar' }, [el('i', { style: { width: pct(a) } })]),
        el('b', { text: pct(b) })
      );
      winEl.title = `Win chance from aoe-elo.com tournament Elo: ${res.win.avg[0]} vs ${res.win.avg[1]}${note}`;
    } else {
      winEl.replaceChildren();
      winEl.removeAttribute('title');
    }
  }

  const setStatus = (t) => statusEl && (statusEl.textContent = t);

  function setScanning(v) {
    scanning = v;
    if (!scanBtn) return;
    scanBtn.textContent = v ? 'Scanning…' : 'Scan';
    scanBtn.disabled = v;
    bar?.classList.toggle('aoe2ov-busy', v);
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
    if (!v || !v.videoWidth || v.readyState < 2) return setStatus('video not ready');
    if (document.querySelector('#movie_player.ad-showing')) return setStatus('ad playing');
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
      return setStatus('cannot read frame');
    }
    setStatus('');
    setScanning(true);
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: 'frame', dataUrl, videoId: key, force });
    } catch {
      return setStatus('reload page');
    } finally {
      setScanning(false);
    }
    if (!res || res.status === 'busy') return;
    if (res.status === 'error') return setStatus('error');
    civs = res.civs;
    if (res.teams) {
      last = res;
      render(res);
    }
    setStatus(res.status === 'none' ? (last ? 'no HUD' : 'no civs') : res.status === 'same' ? '' : `${(res.ms / 1000).toFixed(1)}s`);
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

  document.addEventListener('yt-navigate-finish', () => active && currentVideoId() !== videoKey && videoKey && deactivate());
})();
