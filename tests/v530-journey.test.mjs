// 5.3 章节旅程：世界指标门逐章可推进；旧指标（晋升次数 / ES 存量）不再卡章。
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHAPTERS, currentChapter, chapterWorldGateMet, worldModulesOf, epRateOf, rpRateOf } from '../src/data/chapters.js';
import { CHAPTER_RHYTHM, chapterGateOf } from '../src/data/chapterRhythm.js';

globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {}, removeItem() {}, clear() {} };

const MAIN = CHAPTER_RHYTHM.filter(c => !c.legacy);

function worldState(chapter) {
  return {
    chapter: String(chapter),
    _epRate5d: 1e15, _rpRate5d: 1e13,
    upgrades: { warmup_node: 500 },
    projectsDone: 1, cultists: [{ id: 't' }], _riftSeen: true,
    resDiscovered: { rp: true, pt: true, faith: true, dm: true },
    tech: { deep_space: true }, religion: { unlocked: true }, delve: { unlocked: true },
    mirror: { techs: { recycle: 1 } }, resonance: { enabled: true }, prestige: 1,
  };
}

test('主线 1~12 章：世界指标达标即可逐章推进', () => {
  for (const c of MAIN) {
    const S = worldState(c.chapter);
    const gate = chapterGateOf(c.chapter);
    assert.ok(epRateOf(S) >= gate.epRate, `第 ${c.chapter} 章 EP 速率达标`);
    assert.ok(rpRateOf(S) >= gate.rpRate, `第 ${c.chapter} 章 RP 速率达标`);
    assert.ok(worldModulesOf(S) >= gate.worldModules, `第 ${c.chapter} 章模块数达标`);
    assert.equal(chapterWorldGateMet(c.chapter, S), true, `第 ${c.chapter} 章世界门可达`);
    if (c.chapter < 12) {
      assert.equal(currentChapter(S).id, c.chapter + 1, `第 ${c.chapter} 章 → 第 ${c.chapter + 1} 章`);
    }
  }
});

test('世界指标不足时停在本章（速率 / 升级数任一缺口）', () => {
  const S = worldState(5);
  S._epRate5d = 0;
  assert.equal(chapterWorldGateMet(6, S), false, 'EP 速率缺口 → 不推进');
  const T = worldState(5);
  T.upgrades = {};
  assert.equal(chapterWorldGateMet(6, T), false, '大世界升级数缺口 → 不推进');
});

test('旧指标不再决定章节：纯晋升次数 / 纯 ES 存量无法放行', () => {
  const byId = id => CHAPTERS.find(c => c.id === id);
  const legacyThinking = { chapter: '6', prestige: 1e6, prestigePoints: 1e6, es: 1e9 };
  for (const id of [7, 8, 9, 10, 11, 12]) {
    assert.equal(byId(id).cond(legacyThinking), false, `第 ${id} 章不应被晋升/ES 放行`);
  }
});
