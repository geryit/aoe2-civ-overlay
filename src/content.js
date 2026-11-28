(() => {
  const FRAME_H = 540;
  const POS_KEY = 'aoe2-overlay-pos';

  let scanning = false;
  let panel, body, statusEl, lastTeams = null, civs = null, videoKey = null, hidden = false, collapsed = false;

  const el = (tag, props = {}, children = []) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c) n.append(c);
    return n;
  };

  const currentVideoId = () => new URLSearchParams(location.search).get('v') || location.pathname;
  const video = () => document.querySelector('#movie_player video') || document.querySelector('video');

  function ensurePanel() {
    const host = document.querySelector('#movie_player') || document.body;
    if (panel && panel.parentElement === host) return;
    panel?.remove();
    statusEl = el('span', { class: 'aoe2ov-status', text: 'press Scan (Alt+S)' });
    body = el('div', { class: 'aoe2ov-body' });
    const header = el('div', { class: 'aoe2ov-header' }, [
      el('span', { class: 'aoe2ov-title', text: 'AoE2 Civs' }),
      statusEl,
      el('button', { class: 'aoe2ov-btn aoe2ov-scan', title: 'Scan civs (Alt+S)', text: 'Scan', onclick: (e) => { e.stopPropagation(); scan(); } }),
      el('button', { class: 'aoe2ov-btn', title: 'Collapse', text: '–', onclick: (e) => { e.stopPropagation(); collapsed = !collapsed; panel.classList.toggle('aoe2ov-collapsed', collapsed); } }),
    ]);
    panel = el('div', { class: 'aoe2ov-panel' }, [header, body]);
    host.append(panel);
    makeDraggable(panel, header);
    chrome.storage.local.get(POS_KEY).then((r) => r[POS_KEY] && place(r[POS_KEY]));
    panel.classList.toggle('aoe2ov-hidden', hidden);
    if (lastTeams && civs) render(lastTeams);
  }

  function place({ left, top }) {
    panel.style.left = `${left}%`;
    panel.style.top = `${top}%`;
    panel.style.transform = 'none';
  }

  function makeDraggable(node, handle) {
    handle.addEventListener('mousedown', (e) => {
      if (e.target.closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      const host = node.parentElement.getBoundingClientRect();
      const start = node.getBoundingClientRect();
      const dx = e.clientX - start.left, dy = e.clientY - start.top;
      const move = (ev) => {
        const left = Math.min(Math.max(0, ev.clientX - dx - host.left), host.width - start.width);
        const top = Math.min(Math.max(0, ev.clientY - dy - host.top), host.height - 30);
        place({ left: (left / host.width) * 100, top: (top / host.height) * 100 });
      };
      const up = () => {
        removeEventListener('mousemove', move, true);
        removeEventListener('mouseup', up, true);
        chrome.storage.local.set({ [POS_KEY]: { left: parseFloat(node.style.left), top: parseFloat(node.style.top) } });
      };
      addEventListener('mousemove', move, true);
      addEventListener('mouseup', up, true);
    });
    for (const ev of ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup']) node.addEventListener(ev, (e) => e.stopPropagation());
  }

  function card(id) {
    const c = civs[id];
    if (!c) return el('div', { class: 'aoe2ov-card', text: id });
    const details = el('div', { class: 'aoe2ov-details' }, [
      el('div', { class: 'aoe2ov-label', text: 'Bonuses' }),
      el('ul', {}, c.bonuses.map((b) => el('li', { text: b }))),
      el('div', { class: 'aoe2ov-label', text: 'Unique techs' }),
      el('ul', {}, c.uniqueTechs.map((b) => el('li', { text: b }))),
      c.teamBonus && el('div', { class: 'aoe2ov-label', text: `Team bonus: ${c.teamBonus}` }),
    ]);
    const node = el('div', { class: 'aoe2ov-card', title: 'Click for bonuses' }, [
      el('img', { src: chrome.runtime.getURL(`assets/emblems/${id}.png`), alt: '' }),
      el('div', { class: 'aoe2ov-info' }, [
        el('div', { class: 'aoe2ov-name' }, [el('b', { text: c.name }), el('span', { class: 'aoe2ov-type', text: c.type })]),
        el('div', { class: 'aoe2ov-units' }, [el('span', { class: 'aoe2ov-k', text: 'Best: ' }), (c.bestUnits || []).join(' · ')]),
        el('div', { class: 'aoe2ov-uu' }, [el('span', { class: 'aoe2ov-k', text: 'UU: ' }), c.uniqueUnits]),
        details,
      ]),
    ]);
    node.addEventListener('click', () => node.classList.toggle('aoe2ov-open'));
    return node;
  }

  function render(teams) {
    body.replaceChildren(
      ...teams.map((team, i) =>
        el('div', { class: `aoe2ov-team aoe2ov-team${i + 1}` }, [el('div', { class: 'aoe2ov-teamname', text: `Team ${i + 1}` }), ...team.map(card)])
      )
    );
  }

  function setStatus(text) {
    if (statusEl) statusEl.textContent = text;
  }

  function grabFrame(v) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round((v.videoWidth * FRAME_H) / v.videoHeight);
    canvas.height = FRAME_H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  }

  async function scan(force = false) {
    if (scanning) return;
    const v = video();
    ensurePanel();
    if (!v || !v.videoWidth || v.readyState < 2) return setStatus('video not ready');
    if (document.querySelector('#movie_player.ad-showing')) return setStatus('ad playing, try after it');
    const key = currentVideoId();
    if (key !== videoKey) {
      videoKey = key;
      lastTeams = null;
      body.replaceChildren();
    }
    let dataUrl;
    try {
      dataUrl = grabFrame(v);
    } catch (e) {
      setStatus('cannot read video frame');
      return;
    }
    setStatus('scanning…');
    let res;
    scanning = true;
    try {
      res = await chrome.runtime.sendMessage({ type: 'frame', dataUrl, videoId: key, force });
    } catch (e) {
      setStatus('extension reloaded, refresh page');
      return;
    } finally {
      scanning = false;
    }
    if (!res || res.status === 'busy') return;
    if (res.status === 'error') return setStatus(`error: ${res.error}`);
    civs = res.civs;
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (res.teams && JSON.stringify(res.teams) !== JSON.stringify(lastTeams)) {
      lastTeams = res.teams;
      render(res.teams);
    }
    setStatus(res.status === 'none' ? (lastTeams ? `no HUD · ${stamp}` : 'no civs found yet') : `${res.status} · ${stamp} · ${res.ms}ms`);
  }

  addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === 'KeyS') {
        e.preventDefault();
        scan();
      } else if (e.code === 'KeyC') {
        e.preventDefault();
        hidden = !hidden;
        panel?.classList.toggle('aoe2ov-hidden', hidden);
      }
    },
    true
  );

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== 'scan') return;
    hidden = false;
    panel?.classList.remove('aoe2ov-hidden');
    scan();
  });

  setInterval(() => {
    const v = video();
    if (v && v.videoWidth && !(panel && panel.isConnected && panel.parentElement === (document.querySelector('#movie_player') || document.body))) ensurePanel();
  }, 1500);
})();
