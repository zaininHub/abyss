import { S, save } from '../state.js';
import { UPGRADES } from '../data/upgrades.js';
import { computeCps, eventFreqMult, offlineRate, fmt, elv, tideMult, addEp, addRp, addDm } from './economy.js';
import { fxValue } from '../core/effectEngine.js'; // v2.1 建筑驱动：机会感知器·锐
import { getStorylineEvents } from '../core/storylineContent.js'; // v3.7.0：事件池唯一入口（含线专属变体规范化）

// v3.3.1 反馈③：预言系统（信仰线科技 prophecy）——把「抽取下一个事件」拆出来，
// 供神谕广播（每 30 秒预告）与实际触发共用同一结果，预告不再是空话
export function eventPool() {
  const cps = computeCps();
  // v3.7.0：改走规范化入口。旧实现直读 getEvents()，线专属变体因缺 minCps 被
  //   `cps >= undefined` 全量过滤掉（18 个事件从未触发），且 buffMult/weight 无人消费。
  const pool = getStorylineEvents().filter(e => cps >= e.minCps);
  return S.runTalent === 'lucky2' ? pool.filter(e => !e.rare || Math.random() < 0.5) : pool;
}
function weightedPick(pool) {
  const weighted = [];
  for (const e of pool) {
    let w = e.rare ? 2 : 10;
    // v2.0 潮汐：乱流相位下负面事件权重 ×2（tideMult('eventBad')）
    if (e.type === 'debuff' || e.type === 'lose_ep') w *= tideMult('eventBad');
    for (let i = 0; i < w; i++) weighted.push(e);
  }
  return weighted[Math.floor(Math.random() * weighted.length)] || null;
}
export function peekNextEvent() {
  const pool = eventPool();
  if (!pool.length) return null;
  return weightedPick(pool);
}

export function maybeTriggerEvent() {
  if (Date.now() < S.nextEventAt) return null;
  const base = (4 * 3600 + Math.random() * 3 * 3600) * 1000 / eventFreqMult();
  S.nextEventAt = Date.now() + base;
  const pool = eventPool();
  if (pool.length === 0) return null;
  // v3.3.1：若已预告，优先兑现预言（保证「神谕广播」说的是真的）
  let ev = null;
  if (S.prophecyNext && S.prophecyNext.id) {
    ev = pool.find(e => e.id === S.prophecyNext.id) || null;
  }
  S.prophecyNext = null;
  if (!ev) ev = weightedPick(pool);
  if (!ev) return null;
  // v2.0 潮汐：正面增益事件时长受 eventGoodDur 相位系数影响（涨潮 ×1.5）
  applyEvent(ev, tideMult('eventGoodDur'));
  return ev;
}

export function applyEvent(ev, durMult = 1) {
  S.eventsSeen++;
  const cps = computeCps();
  const luckyMult = 1 + elv('lucky') * 0.05;
  // v5.1.12：深渊供能「事件奖励 +100%」实装——原描述在数据表里挂着但全仓无消费点（死数据）。
  //   只放大直接资源奖励（EP/RP/DM），不改 buff 时长、不算离线加速这类「非奖励」事件。
  const dmfeedMult = (S.upgrades && S.upgrades.dmfeed) ? 2 : 1;
  if (ev.type === 'ep') {
    // v3.10.0：红包数值回归数据表单一真源（此前 amount:0 与此处 10000 双口径）
    const gain = cps * ev.amount * luckyMult * dmfeedMult;
    if (isFinite(gain) && gain > 0) {
      addEp(gain); // v2.1 D1：统一入口，受 EP 存储上限约束
    }
  } else if (ev.type === 'buff') {
    S.buffMult = ev.mult;
    S.buffUntil = Date.now() + ev.dur * 1000 * durMult;
  } else if (ev.type === 'debuff') {
    S.buffMult = ev.mult;
    S.buffUntil = Date.now() + ev.dur * 1000; // 负面效果时长不放大
  } else if (ev.type === 'clickbuff') {
    S.clickBuffMult = ev.mult;
    S.clickBuffUntil = Date.now() + ev.dur * 1000 * durMult;
  } else if (ev.type === 'rp') {
    addRp(Math.ceil(ev.amount * luckyMult * (1 + fxValue('eventRewardAdd')) * dmfeedMult)); // v2.8.27 ②：RP 上限 // v2.1 建筑驱动：机会感知器·锐 +50%/级
  } else if (ev.type === 'dm') {
    // v3.7.0：深渊线「虚空赠礼」——与主表 DM 到账统一走 addDm（受 DM 容量约束）
    addDm(Math.ceil(ev.amount * luckyMult * dmfeedMult));
  } else if (ev.type === 'focus') {
    S.focusLevel += ev.amount;
  } else if (ev.type === 'freelevel') {
    const owned = UPGRADES.filter(u => (S.upgrades[u.id] || 0) > 0);
    if (owned.length) {
      const u = owned[Math.floor(Math.random() * owned.length)];
      S.upgrades[u.id] = (S.upgrades[u.id] || 0) + 1;
    }
  } else if (ev.type === 'petxp') {
    S.petXpMult = 2; S.petXpUntil = Date.now() + 60000 * durMult;
  } else if (ev.type === 'offrush') {
    const gain = cps * 4 * 3600 * offlineRate();
    if (isFinite(gain) && gain > 0) {
      addEp(gain); // v2.1 D1：统一入口，受 EP 存储上限约束
    }
  } else if (ev.type === 'fuse_luck') {
    S.fuseLuckUntil = Date.now() + 300000 * durMult;
  } else if (ev.type === 'lose_ep') {
    const loss = S.ep * ev.amount;
    S.ep -= loss;
  } else if (ev.type === 'purify') {
    // v2.0 腐化：深渊净化事件，立即清除全部腐化
    S.corruption = 0;
  }
  save(S); // 事件触发后立即存档（设计方案 §6.5），beforeunload 存档保留不动
  return ev;
}
