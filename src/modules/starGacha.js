// v5.0 星际征召（抽卡）模块：星核消耗、保底、重复共鸣、线程升级。
import { S, save } from '../state.js';
import { fmt } from './economy.js';
import { dirty } from '../core/runtime.js';
import { starState, gachaUnlocked, addStarCore, galacticState } from './starState.js';
import { GACHA, drawGacha, gachaCost } from '../data/gacha.js';
import { STAR_THREAD_BY_ID, starThreadUpgradeCost, STAR_THREAD_MAX_LV } from '../data/starThreads.js';
import { recordAlbum } from '../data/gachaAlbum.js';
import { relativityComplete } from '../data/relativity.js';

function addStarRes(key, n) {
  if (!key) return;
  // v5.7（用户 12-18）：星尘/虚空结晶只在跃迁玩法解锁后才进入库存；未解锁时折算为燃料。
  if (!relativityComplete(S)) { S.starCps = (S.starCps || 0) + (Number(n) || 0); return; }
  S.starRes = S.starRes || {};
  S.starRes[key] = (S.starRes[key] || 0) + (Number(n) || 0);
}

function applyResourceCard(card) {
  if (card.starCore) addStarCore(card.starCore);
  if (card.cps) S.starCps = (S.starCps || 0) + card.cps;
  if (card.credits) { const g = galacticState(); g.credits += card.credits; }
  if (card.starRes) {
    if (!relativityComplete(S)) {
      card.desc = `${card.itemName || '星资源'}未解锁跃迁，折算为燃料 +${card.starRes.n} CPS`;
    }
    addStarRes(card.starRes.key, card.starRes.n);
  }
}

/** 抽 1 / 10 次。返回 { ok, results }。 */
export function pullStarGacha(count = 1) {
  if (!gachaUnlocked()) return { ok: false, reason: '获得星核后开放星际征召' };
  const n = count >= 10 ? 10 : 1;
  const cost = gachaCost(n);
  const st = starState();
  if ((st.starCore || 0) < cost) return { ok: false, reason: `星核不足（需 ${fmt(cost)}，当前 ${fmt(st.starCore || 0)}）` };
  st.starCore -= cost;
  const results = drawGacha(st.gacha, n);
  for (const r of results) {
    if (r.type === 'thread') {
      const owned = st.gacha.owned[r.id] || 0;
      st.gacha.owned[r.id] = owned + 1;
      if (!st.threads[r.id]) {
        // v5.0：抽到即入班组「星际」池，默认空闲（未分配航线）；只有空闲线程可执行任务。
        st.threads[r.id] = { lv: 1, dupe: 0, mood: r.mood || '正常', line: '', active: false };
        r.isNew = true;
      } else {
        const t = st.threads[r.id];
        t.dupe = Math.min(6, (t.dupe || 0) + 1);
        r.isNew = false;
      }
    } else {
      applyResourceCard(r);
    }
    st.gacha.album = recordAlbum(st.gacha.album, r);
  }
  save(S);
  dirty.expedition = true;
  return { ok: true, results };
}

/** 线程升级：消耗 CPS，等级 1~10。 */
export function upgradeStarThread(id) {
  const st = starState();
  const t = st.threads[id];
  const def = STAR_THREAD_BY_ID[id];
  if (!def || !t) return { ok: false, reason: '尚未拥有该星际线程' };
  if ((t.lv || 1) >= STAR_THREAD_MAX_LV) return { ok: false, reason: '已满级' };
  const cost = starThreadUpgradeCost(t.lv || 1);
  if ((S.starCps || 0) < cost) return { ok: false, reason: `星际燃料 CPS 不足（需 ${fmt(cost)}）` };
  S.starCps -= cost;
  t.lv = (t.lv || 1) + 1;
  save(S);
  dirty.expedition = true;
  return { ok: true, lv: t.lv };
}

/** 星核购买（远征/任务产出之外的兜底展示用，不额外开放付费渠道）。 */
export function gachaPityInfo() {
  const g = starState().gacha;
  return {
    pity5: g.pity5 || 0,
    pity4: g.pity4 || 0,
    total: g.total || 0,
    costSingle: GACHA.singleCost,
    costTen: GACHA.tenCost,
  };
}
