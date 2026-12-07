// v5.0 星际征召（抽卡）模块：星核消耗、保底、重复共鸣、线程升级。
import { S, save } from '../state.js';
import { fmt } from './economy.js';
import { log, toast, dirty } from '../core/runtime.js';
import { starState, gachaUnlocked, addStarCore, galacticState } from './starState.js';
import { GACHA, drawGacha, gachaCost } from '../data/gacha.js';
import { STAR_THREAD_BY_ID, starThreadUpgradeCost, STAR_THREAD_MAX_LV } from '../data/starThreads.js';

// 最近一次抽卡结果（UI 展示用；会话级，不落盘）
let lastGachaResults = [];
export function getLastGachaResults() { return lastGachaResults; }

function addStarRes(key, n) {
  if (!key) return;
  S.starRes = S.starRes || {};
  S.starRes[key] = (S.starRes[key] || 0) + (Number(n) || 0);
}

function applyResourceCard(card, gained) {
  if (card.starCore) { addStarCore(card.starCore); gained.push(`星核 +${fmt(card.starCore)}`); }
  if (card.cps) { S.starCps = (S.starCps || 0) + card.cps; gained.push(`CPS +${fmt(card.cps)}`); }
  if (card.credits) { const g = galacticState(); g.credits += card.credits; gained.push(`信用点 +${fmt(card.credits)}`); }
  if (card.starRes) { addStarRes(card.starRes.key, card.starRes.n); gained.push(`${card.starRes.key} +${fmt(card.starRes.n)}`); }
}

/** 抽 1 / 10 次。返回 { ok, results }。 */
export function pullStarGacha(count = 1) {
  if (!gachaUnlocked()) return { ok: false, reason: '累计完成 3 次星际探索后开放星际征召' };
  const n = count >= 10 ? 10 : 1;
  const cost = gachaCost(n);
  const st = starState();
  if ((st.starCore || 0) < cost) return { ok: false, reason: `星核不足（需 ${fmt(cost)}，当前 ${fmt(st.starCore || 0)}）` };
  st.starCore -= cost;
  const results = drawGacha(st.gacha, n);
  const gained = [];
  for (const r of results) {
    if (r.type === 'thread') {
      const owned = st.gacha.owned[r.id] || 0;
      st.gacha.owned[r.id] = owned + 1;
      if (!st.threads[r.id]) {
        st.threads[r.id] = { lv: 1, dupe: 0, mood: r.mood || '正常', active: false };
        r.isNew = true;
      } else {
        const t = st.threads[r.id];
        t.dupe = Math.min(6, (t.dupe || 0) + 1);
        r.isNew = false;
      }
    } else {
      applyResourceCard(r, gained);
    }
  }
  lastGachaResults = results;
  save(S);
  dirty.expedition = true;
  const c5 = results.filter(r => r.rarity === 5).length;
  const c4 = results.filter(r => r.rarity === 4).length;
  const c3 = results.length - c5 - c4;
  log(`星际征召 ${n} 抽：5★×${c5} / 4★×${c4} / 3★×${c3}${gained.length ? `（${gained.join('、')}）` : ''}`, 'good');
  if (c5 > 0) {
    const names = results.filter(r => r.rarity === 5).map(r => r.name).join('、');
    toast(`🌟 5★ 星际线程：${names}`);
  }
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
  log(`星际线程「${def.name}」升至 Lv.${t.lv}（-${fmt(cost)} CPS）`, 'good');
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
