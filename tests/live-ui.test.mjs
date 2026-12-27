import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import vm from 'node:vm';

// src/ui.html의 실제 스크립트를 최소 가짜 화면 위에서 그대로 실행한다.
const HTML = readFileSync(new URL('../src/ui.html', import.meta.url), 'utf8');
const SCRIPT = HTML.match(/<script>([\s\S]*?)<\/script>/)[1];

const camel = (name) => name.slice(5).replace(/-(\w)/g, (_, c) => c.toUpperCase());

class El {
  constructor(attrs = {}) {
    this.attrs = {};
    this.dataset = {};
    this.kids = [];
    this.listeners = {};
    this.hidden = false;
    this.scrollTop = 0;
    this.className = '';
    this.classList = { toggle() {} };
    for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
  }
  setAttribute(k, v) {
    this.attrs[k] = v;
    if (k.startsWith('data-')) this.dataset[camel(k)] = v;
  }
  removeAttribute(k) { delete this.attrs[k]; }
  append(...kids) { this.kids.push(...kids); }
  replaceChildren(...kids) { this.kids = kids; }
  after() {}
  focus() {}
  addEventListener(type, fn) { this.listeners[type] = fn; }
  set innerHTML(_) { this.content = { firstChild: new El() }; }
  set textContent(text) { this.kids = [text]; }
  get textContent() { return this.kids.map((k) => (typeof k === 'string' ? k : k.textContent)).join(''); }
}

const bundleOf = (id, title, draft) => ({
  version: 1,
  project: { id, name: id },
  engines: [{ id: 'core', name: 'core', group: 'module', role: '', live_paths: [] }],
  items: [{ id: 'core/a', title, engine: 'core', tier: 'P0', kind: 'mechanism', status: 'planned', scene: title, must_keep: [], not_enough: [], done_when: [], evidence: [], refs: [], adrs: [], issues: [], live_paths: [], ignore_paths: [] }],
  decisions: [{ id: 'd1', kind: 'decided', date: '2026-01-01', title: `결정 ${title}`, now: title, affects: [] }],
  ...(draft && { draft }),
});
const DRAFT = { baseCommit: 'abc1234', updatedAt: '2026-01-01T00:00:00.000Z' };

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };

async function open({ down = false, hub = true, sse = true, search = '?project=alpha', hash = '' } = {}) {
  const app = { calls: [], sources: [], win: {}, doc: {}, projects: ['alpha', 'beta'], bundles: {}, down, gate: null };
  app.bundles = {
    alpha: { draft: bundleOf('alpha', '초안내용', DRAFT), main: bundleOf('alpha', '정식내용', DRAFT) },
    beta: { draft: bundleOf('beta', '베타초안', DRAFT), main: bundleOf('beta', '베타정식', DRAFT) },
  };
  const ids = {};
  for (const [, id] of HTML.matchAll(/\bid="([\w-]+)"/g)) ids[id] = new El();
  ids.draft.hidden = true;
  const tabs = ['map', 'feed'].map((t) => new El({ 'data-tab': t }));
  const views = [...HTML.matchAll(/data-view="(\w+)"/g)].map(([, v]) => new El({ 'data-view': v }));

  const json = (value, status = 200) => ({
    ok: status === 200,
    status,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify(value),
    json: async () => value,
  });
  const respond = (url) => {
    if (app.down) throw new TypeError('network');
    if (!hub) return url === './bundle.json' ? json(bundleOf('static', '정적내용')) : json({}, 404);
    if (url === './api/projects' || url === './api/projects?view=main') return json({ projects: app.projects.map((id) => ({ id, name: id })) });
    const m = url.match(/^\.\/api\/projects\/(\w+)\/bundle(\?view=main)?$/);
    return m ? json(app.bundles[m[1]][m[2] ? 'main' : 'draft']) : json({}, 404);
  };

  class EventSource {
    constructor(url) { this.url = url; this.readyState = 0; app.sources.push(this); }
    close() { this.readyState = 2; }
  }
  const location = { pathname: '/', search, hash, get href() { return `http://hub/${this.search}${this.hash}`; } };
  const go = (_s, _t, url) => {
    const u = new URL(url, 'http://hub/');
    location.search = u.search;
    location.hash = u.hash;
  };
  const document = {
    hidden: false,
    getElementById: (id) => ids[id],
    querySelectorAll: (sel) => (sel === '[data-tab]' ? tabs : views),
    createElement: () => new El(),
    addEventListener: (type, fn) => { app.doc[type] = fn; },
  };
  vm.runInNewContext(SCRIPT, {
    document,
    location,
    URLSearchParams,
    AbortSignal,
    navigator: {},
    history: { pushState: go, replaceState: go },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener: (type, fn) => { app.win[type] = fn; },
    setInterval: (fn, ms) => { app.tick = fn; app.tickMs = ms; },
    fetch: async (url) => {
      app.calls.push(url);
      const res = respond(url); // 요청 시점의 내용을 응답으로 고정한다
      if (app.gate) await app.gate;
      return res;
    },
    ...(sse && { EventSource }),
  });

  Object.assign(app, {
    ids,
    location,
    document,
    text: () => ids.view.textContent,
    pressed: () => views.find((v) => v.attrs['aria-pressed'] === 'true').dataset.view,
    notify: async () => { app.sources.at(-1).onmessage({ data: 'v' }); await settle(); },
    show: async (view) => {
      ids.draft.listeners.click({ target: { closest: () => views.find((v) => v.dataset.view === view) } });
      await settle();
    },
    click: async (attrs) => {
      const a = new El(attrs);
      a.hash = attrs.href.replace(/^[^#]*/, '');
      a.href = `http://hub/${location.search}${a.hash}`;
      app.win.click({ target: { closest: (s) => (s === 'a' ? a : null) }, button: 0, preventDefault() {} });
      await settle();
    },
    visible: async (on) => { document.hidden = !on; app.doc.visibilitychange(); await settle(); },
    wait: async (seconds) => { for (let i = 0; i < seconds; i++) { app.tick(); await settle(); } },
  });
  await settle();
  return app;
}

describe('live draft UI', () => {
  it('shows the draft by default and keeps view, tab, hash and scroll across live updates', async () => {
    const app = await open();
    assert.equal(app.sources[0].url, './api/events');
    assert.equal(app.ids.draft.hidden, false);
    assert.equal(app.pressed(), 'draft');
    assert.match(app.text(), /초안내용/);

    await app.click({ href: '#feed' });
    app.ids.main.scrollTop = 420;
    await app.show('main');
    assert.equal(app.pressed(), 'main');
    assert.match(app.text(), /결정 정식내용/);

    app.bundles.alpha.main = bundleOf('alpha', '정식갱신', DRAFT);
    await app.notify();
    assert.match(app.text(), /결정 정식갱신/);
    assert.equal(app.pressed(), 'main');
    assert.equal(app.ids.draft.hidden, false);
    assert.equal(app.location.hash, '#feed');
    assert.equal(app.ids.main.scrollTop, 420);

    await app.show('draft');
    assert.match(app.text(), /결정 초안내용/);
  });

  it('restores the default view when the draft ends or the project changes', async () => {
    const app = await open();
    await app.show('main');
    const formal = bundleOf('alpha', '정식내용');
    const before = app.bundles.alpha;
    app.bundles.alpha = { draft: formal, main: formal };
    await app.notify();
    assert.equal(app.ids.draft.hidden, true);

    app.bundles.alpha = before;
    await app.notify();
    assert.equal(app.ids.draft.hidden, false);
    assert.equal(app.pressed(), 'draft');
    assert.match(app.text(), /초안내용/);

    await app.show('main');
    await app.click({ href: '?project=beta', 'data-project': 'beta' });
    assert.equal(app.pressed(), 'draft');
    assert.match(app.text(), /베타초안/);
  });

  it('re-reads once when changes arrive mid-load and lets a view switch win over older requests', async () => {
    const app = await open();
    let release;
    app.gate = new Promise((r) => { release = r; });
    app.sources[0].onmessage({});
    app.bundles.alpha.draft = bundleOf('alpha', '두번째', DRAFT);
    app.sources[0].onmessage({});
    app.sources[0].onmessage({});
    app.calls.length = 0;
    app.gate = null;
    release();
    await settle();
    assert.match(app.text(), /두번째/);
    assert.equal(app.calls.filter((u) => u === './api/projects').length, 1);

    app.gate = new Promise((r) => { release = r; });
    app.sources[0].onmessage({});
    app.gate = null;
    await app.show('main');
    release();
    await settle();
    assert.match(app.text(), /정식내용/);
    assert.equal(app.pressed(), 'main');
  });

  it('polls every second without a live stream and reconnects after a closed one', async () => {
    for (const sse of [true, false]) {
      const app = await open({ sse });
      assert.equal(app.tickMs, 1000);
      if (sse) {
        await app.notify();
        app.calls.length = 0;
        await app.wait(1);
        assert.deepEqual(app.calls, []);
        app.sources[0].readyState = 2;
        app.sources[0].onerror();
      }
      app.bundles.alpha.draft = bundleOf('alpha', '폴링갱신', DRAFT);
      await app.wait(1);
      assert.match(app.text(), /폴링갱신/);
      assert.equal(app.sources.length, sse ? 2 : 0);
    }
  });

  it('keeps the last content through an outage and recovers, including a failed first load', async () => {
    const app = await open();
    app.down = true;
    await app.wait(1);
    assert.match(app.text(), /초안내용/);
    assert.match(app.ids.err.textContent, /불러오지 못했습니다/);
    app.down = false;
    await app.wait(1);
    assert.match(app.text(), /초안내용/);
    assert.equal(app.ids.err.textContent, '');

    app.down = true;
    await app.click({ href: '?project=beta', 'data-project': 'beta' });
    assert.equal(app.text(), '');
    assert.equal(app.ids.draft.hidden, true);
    app.down = false;
    await app.wait(1);
    assert.match(app.text(), /베타초안/);

    const cold = await open({ down: true });
    assert.equal(cold.text(), '');
    cold.down = false;
    await cold.wait(1);
    assert.match(cold.text(), /초안내용/);
    assert.equal(cold.sources.length, 1);
  });

  it('rests while hidden and catches up with a fresh stream when visible again', async () => {
    const app = await open();
    await app.notify();
    await app.visible(false);
    assert.equal(app.sources[0].readyState, 2);
    app.calls.length = 0;
    await app.wait(6);
    assert.deepEqual(app.calls, []);
    app.bundles.alpha.draft = bundleOf('alpha', '복귀갱신', DRAFT);
    await app.visible(true);
    assert.match(app.text(), /복귀갱신/);
    assert.equal(app.sources.length, 2);
  });

  it('keeps static sites on bundle.json with no stream, no draft controls and 5s refresh', async () => {
    const app = await open({ hub: false, search: '' });
    assert.match(app.text(), /정적내용/);
    assert.equal(app.ids.draft.hidden, true);
    assert.equal(app.sources.length, 0);
    app.calls.length = 0;
    await app.wait(4);
    assert.deepEqual(app.calls, []);
    await app.wait(1);
    assert.deepEqual(app.calls, ['./bundle.json']);
  });
});
