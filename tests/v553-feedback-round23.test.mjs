// v5.5（用户 12-16 第 23 轮）：V21 已学收起 / 线程与职级解锁可见 / 星际线程涨价 /
// 星际线路逐步解锁 / 存储与同调数值 / 星战本地泡需进攻且驻军来源可见。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };
globalThis.window = { addEventListener() {} };
globalThis.performance = globalThis.performance || { now: () => Date.now() };

const mkEl = (tag = 'div') => {
  const el = {
    tagName: String(tag).toUpperCase(), children: [], parentNode: null,
    dataset: {}, style: {}, _innerHTML: '', _text: '', listeners: {},
    get className() { return this._className || ''; },
    set className(v) { this._className = v; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = v; if (v === '') this.children = []; },
    get textContent() { return this._text; },
    set textContent(v) { this._text = v; },
    classList: {
      add(...names) { const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean)); for (const n of names) set.add(n); el.className = [...set].join(' '); },
      remove(...names) { const set = new Set(String(el.className || '').split(/\s+/).filter(Boolean)); for (const n of names) set.delete(n); el.className = [...set].join(' '); },
      contains(n) { return String(el.className || '').split(/\s+/).includes(n); },
    },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    prepend(c) { c.parentNode = this; this.children.unshift(c); },
    insertBefore(c, ref) { c.parentNode = this; const i = this.children.indexOf(ref); if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; },
    addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); },
    querySelectorAll(sel) {
      const cls = sel.startsWith('.') ? sel.slice(1) : null;
      const out = [];
      const walk = (n) => {
        for (const c of n.children || []) {
          if (cls ? c.classList && c.classList.contains(cls) : c.tagName === String(sel).toUpperCase()) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    get previousElementSibling() { if (!this.parentNode) return null; const i = this.parentNode.children.indexOf(this); return i > 0 ? this.parentNode.children[i - 1] : null; },
    get nextElementSibling() { if (!this.parentNode) return null; const i = this.parentNode.children.indexOf(this); return i >= 0 && i + 1 < this.parentNode.children.length ? this.parentNode.children[i + 1] : null; },
    contains(n) { if (n === this) return true; return (this.children || []).some(c => c.contains && c.contains(n)); },
  };
  return el;
};
globalThis.document = {
  getElementById: () => null,
  createElement: (tag) => mkEl(tag),
  createDocumentFragment: () => mkEl('fragment'),
  body: mkEl('body'),
  addEventListener() {},
};

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const readSrc = p => readFileSync(join(ROOT, 'src', p), 'utf8');
const { S, defaultState } = await import('../src/state.js');
const shop = await import('../src/modules/shop.js');
const buildings = await import('../src/data/buildings.js');
const { BALANCE } = await import('../src/data/balance.js');
const { starThreadUpgradeCost } = await import('../src/data/starThreads.js');
const threads = await import('../src/modules/starThreads.js');
const W = await import('../src/modules/galacticWar.js');
const { starState } = await import('../src/modules/starState.js');

function fresh() {
  const d = defaultState();
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, d);
  return S;
}
function v21ReadyState() {
  fresh();
  Object.assign(S, {
    startedAt: Date.now() - 3 * 86400000,
    chapter: '1', allTimeEp: 1e12, chEpStart: 0,
    rp: 1e6, resDiscovered: { rp: true },
    unlockedBuildings: {}, buildings: {}, milesDone: {}, boughtOrder: [],
  });
  // 把非 E 项全部设为已解锁，让 E 组成为链上唯一待解锁组
  for (const b of buildings.V21_BUILDINGS) {
    if (b.via === 'upgrade') continue;
    if (b.cat !== 'E') S.unlockedBuildings[b.id] = true;
  }
}
const has = (root, pred) => {
  if (pred(root)) return root;
  for (const c of root.children || []) { const r = has(c, pred); if (r) return r; }
  return null;
};
const findText = (root, text) => has(root, n => String(n._text || '').includes(text) || String(n._innerHTML || '').includes(text));

test('v553-1 线程与职级解锁后显示 E 组升级项（不再因里程碑 5/6/7 被滤空）', () => {
  v21ReadyState();
  const c = mkEl();
  shop.renderV21Buildings(c);
  assert.equal(!!findText(c, '线程与职级'), true, '应渲染线程与职级组');
  const card = has(c, n => n.dataset && n.dataset.v21 === 'coop_hall');
  assert.ok(card, '应渲染协作大厅锁卡/升级项');
  assert.match(card.innerHTML, /协作大厅/);
  assert.equal(card.classList.contains('lock-card'), true, '未解锁时应为锁卡');
});

test('v553-2 满级 V21 项进入本组「已学」折叠区，不再丢失', () => {
  v21ReadyState();
  S.unlockedBuildings.coop_hall = true;
  S.buildings.coop_hall = 5; // cap=5
  S.boughtOrder = ['coop_hall'];
  const c = mkEl();
  shop.renderV21Buildings(c);
  assert.equal(!!findText(c, '线程与职级'), true, '满级项所在组应存在');
  const ownedHdr = has(c, n => n.classList.contains('owned-header'));
  assert.ok(ownedHdr, '应生成已学折叠头');
  assert.match(ownedHdr.innerHTML, /已学/);
  const ownedCard = has(c, n => n.dataset && n.dataset.v21Owned === '1');
  assert.ok(ownedCard, '满级项应作为已学卡片渲染');
  assert.match(ownedCard.innerHTML, /协作大厅/);
  assert.match(ownedCard.innerHTML, /已满级/);
  assert.equal(c.querySelectorAll('.owned-box').length > 0, true, '应生成 owned-box');
});

test('v553-3 线程与职级组只保留 E 组，且已满级项可见（I 组当前无数据，不再是空组）', () => {
  const src = readSrc('modules/shop.js');
  assert.ok(src.includes("{ title: '线程与职级', cats: ['E', 'I'] }"));
  // 功能回归：milesDone 为空时 E 项也必须进入链（minMile=0）
  for (const b of buildings.V21_BUILDINGS) if (b.cat === 'E') assert.equal(buildings.unlockMilestoneV21(b), 0);
});

test('v553-4 星际线程大幅涨价（基础 300 CPS，成长 ×1.75）', () => {
  assert.equal(starThreadUpgradeCost(1), 300);
  assert.equal(starThreadUpgradeCost(2), 525);
  assert.equal(starThreadUpgradeCost(3), 919);
});

test('v553-5 星际线路逐步解锁：前一条线路需先升到 Lv.1', () => {
  fresh();
  Object.assign(S, { chapter: '5', expeditionsDone: 20, starchart: { lines: { explore: { lv: 1, points: 0 }, fleet: { lv: 0, points: 0 }, war: { lv: 0, points: 0 }, tech: { lv: 0, points: 0 } } } });
  assert.equal(threads.starLineUnlocked('fleet'), true, '远航线 Lv.1 后船坞线解锁');
  assert.equal(threads.starLineUnlocked('war'), false, '船坞线未 Lv.1 时银河线锁定');
  assert.match(threads.starLineLockReason('war'), /船坞/);
  S.starchart.lines.fleet.lv = 1;
  assert.equal(threads.starLineUnlocked('war'), true);
  assert.equal(threads.starLineUnlocked('tech'), false);
});

test('v553-6 存储/同调数值：存储节点更贵且加值更低，深井仓储更贵；RP/PT 基座同步下调', () => {
  assert.equal(BALANCE.storage.capPer, 6000);
  assert.equal(BALANCE.storage.capGrowth, 1.10);
  assert.equal(BALANCE.deepBin.capPer, 5e5);
  assert.equal(BALANCE.deepBin.base, 8e6);
  assert.equal(BALANCE.deepBin.capGrowth, 1.10);
  const src = readSrc('modules/economy.js');
  assert.ok(src.includes("0.05, 'rp_vault'") && src.includes("0.03, 'pt_vault'"), 'RP 5% / PT 3% 基座');
  assert.ok(readSrc('data/wiki.js').includes('产出基座「当前 EP 上限 ×5%」'));
});

test('v553-7 星球大战：本地泡也需进攻（第 25 轮改为占用线程+天数推进）', () => {
  fresh();
  Object.assign(S, { chapter: '5', expeditionsDone: 12, galactic: { faction: 'rebel', fleet: { scout: 1 } } });
  starState().threads = { st_luke: { lv: 1, active: false, mood: '正常' } };
  assert.equal(W.sectorState('local').controlled, false, '本地泡初始未控制');
  assert.equal(W.sectorState('mars').controlled, false);
  assert.equal(W.sectorUnlocked('local'), true);
  assert.equal(W.sectorUnlocked('mars'), false, '需先攻占本地泡');
  const r = W.attackSector('local');
  assert.equal(r.ok, true, '本地泡可被进攻');
  assert.equal(r.started, true, '进攻开始并占用线程');
  starState().day += 1;
  W.tickGalactic(0);
  assert.equal(W.sectorState('local').controlled, true, '战力足够时攻占本地泡');
  assert.equal(W.sectorUnlocked('mars'), true, '攻占本地泡后解锁火星');
  const exp = readSrc('modules/expedition.js');
  assert.ok(!exp.includes('驻军来源：'), '星区解释性文案已删除');
  const gw = readSrc('data/galacticWar.js');
  assert.ok(!gw.includes('garrisonSource'), '星区驻军来源字段已删除');
});
