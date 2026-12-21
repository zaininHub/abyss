// v3.10.0 新玩法「相位共鸣」——读侧与数值的单一真源（纯函数，可在 Node 下单测）。
//
// 玩法（v5.4.7 反馈）：相位共鸣不再延长潮汐时长，而是让当前相位效果随层数增强。
//   - 工作台运转时每 12 秒叠 1 层（上限 20），换相位时层数减半；
//   - 固定焦点对应一个潮汐相位（涨潮/平潮/退潮/乱流）：只有在该相位内才叠层，
//     且在该相位内相位效果按层数增强（每层 +1%）；
//   - 「随潮汐共鸣」：任意相位都可叠层，但所有相位的增强更弱（每层 +0.5%）。
// 增益效果增加、减益效果减少（产出/薪资/事件时长等增益放大，负面修正向 1 收敛）。
// v4.2.0：相位共鸣绑章节门禁，门禁读 chapterGates.js（无 state 依赖，不成环）。
// v2.4.0：10 → 5（提前到岔路口同章）——前置只是「项目 ≥12 或晋升 ≥2」，第 5 章自然满足。
import { accessCheck } from './access.js'; // v2.3.0：相位共鸣解锁走访问层（章节 resonance + 资产门槛）
//
// 接线纪律（与项目「无死数据」红线一致）：
//   - 当前相位效果只经 economy.tideMultForPhase() 进入相位倍率，不再改变潮汐计时；
//   - 默认 enabled:false，未解锁 / 未开启 / 非法存档一律返回 1 —— 对既有存档零数值漂移；
//   - 状态字段由 stateSchema.COMPAT_KEYS 声明即自动兜底，SAVE_VERSION 保持 6，无迁移成本；
//   - 推进由帧系统 tide-schedule 调用 tickResonance(S, dt)，不新增系统 id、不碰 tick()。

export const RESONANCE_FOCI = Object.freeze([
  { id: 'ep', name: '涨潮', icon: '🌊', label: '涨潮相位', phase: 0 },
  { id: 'rp', name: '平潮', icon: '⚖️', label: '平潮相位', phase: 1 },
  { id: 'pt', name: '退潮', icon: '⬇️', label: '退潮相位', phase: 2 },
  { id: 'dm', name: '乱流', icon: '🌀', label: '乱流相位', phase: 3 },
]);
const FOCUS_IDS = new Set(RESONANCE_FOCI.map(f => f.id));
// 五选项互斥：「随潮汐共鸣」+ 四条固定相位焦点。
//   选中「随潮汐共鸣」时，焦点随深渊潮汐相位轮换：涨潮→ep、平潮→rp、退潮→pt、乱流→dm。
export const RESONANCE_TIDE_ID = 'tide';
export const RESONANCE_TIDE_FOCI = Object.freeze(['ep', 'rp', 'pt', 'dm']);
const CHOICE_IDS = new Set([...FOCUS_IDS, RESONANCE_TIDE_ID]);

// 解锁门槛是编排解锁门槛（3 任务 / 1 晋升）的严格超集，因此无需再调 orchestrationUnlocked，
// 避免 orchestration.js ↔ resonance.js 循环依赖；包含关系由 v3100 单测静态断言锁死。
export const RESONANCE_UNLOCK = Object.freeze({ projectsDone: 12, prestige: 2 });

export const RESONANCE_TUNING = Object.freeze({
  maxLayers: 20,
  secondsPerLayer: 12,
  phaseDecay: 0.5,
  // 固定相位焦点：同相位时每层使相位效果增强 1%
  effectPerLayer: 0.01,
  // 随潮汐共鸣：任意相位叠层，每层使相位效果增强 0.5%
  tideEffectPerLayer: 0.005,
});

export const DEFAULT_RESONANCE = Object.freeze({
  enabled: false, layers: 0, focus: 'ep', phase: -1, acc: 0,
});

/** 规范化状态：旧档 / 非法存档一律回落安全值，绝不放大数值。 */
export function resonanceState(S) {
  const raw = (S && S.resonance && typeof S.resonance === 'object') ? S.resonance : {};
  const layers = Number.isFinite(raw.layers) ? Math.min(RESONANCE_TUNING.maxLayers, Math.max(0, Math.floor(raw.layers))) : 0;
  return {
    enabled: !!raw.enabled,
    layers,
    focus: CHOICE_IDS.has(raw.focus) ? raw.focus : 'ep',
    phase: Number.isInteger(raw.phase) && raw.phase >= 0 && raw.phase <= 3 ? raw.phase : -1,
    acc: Number.isFinite(raw.acc) ? Math.max(0, raw.acc) : 0,
  };
}

export function resonanceUnlocked(S) {
  if (!S) return false;
  // v4.2.0：相位共鸣绑章节（另一条时间线的你=相位）——原资产条件保留，AND 章节门禁（v2.4.0 起第 5 章）。
  // v2.3.0：条件收敛到 access 的 'resonance.open'（章节 + 12 项目/2 晋升），与 UI 文案同源。
  return accessCheck('resonance.open', S).ok;
}

/** 当前潮汐相位对应的相位焦点 id（涨潮→ep / 平潮→rp / 退潮→pt / 乱流→dm）。 */
export function resonanceTideFocus(S) {
  const phase = Number.isInteger(S && S.tidePhase) ? ((S.tidePhase % 4) + 4) % 4 : 0;
  return RESONANCE_TIDE_FOCI[phase] || 'ep';
}

/** 实际生效的焦点（随潮汐共鸣按当前相位解析；否则为固定相位焦点）。 */
export function resonanceEffectiveFocus(S) {
  const st = resonanceState(S);
  return st.focus === RESONANCE_TIDE_ID ? resonanceTideFocus(S) : st.focus;
}

/** 当前潮汐相位是否命中焦点（随潮汐共鸣恒命中；固定焦点需与当前相位一致）。 */
export function resonancePhaseMatches(S) {
  const st = resonanceState(S);
  return st.focus === RESONANCE_TIDE_ID || st.focus === resonanceTideFocus(S);
}

/**
 * 相位共鸣对当前相位效果的增强倍率：1 = 无增强，>1 = 增益更强 / 减益更弱。
 * 只读当前相位是否命中焦点；真正的乘区在 economy.tideMultForPhase 中消费。
 */
export function resonanceEffectMult(S) {
  if (!resonanceUnlocked(S)) return 1;
  const st = resonanceState(S);
  if (!st.enabled || st.layers <= 0) return 1;
  const perLayer = st.focus === RESONANCE_TIDE_ID
    ? RESONANCE_TUNING.tideEffectPerLayer
    : (st.focus === resonanceTideFocus(S) ? RESONANCE_TUNING.effectPerLayer : 0);
  if (perLayer <= 0) return 1;
  return 1 + st.layers * perLayer;
}

/**
 * 兼容旧 QA 钩子：相位共鸣不再操控潮汐时长，恒返回 1。
 * 保留导出只为旧脚本不抛错。
 */
export function resonanceTideRate() {
  return 1;
}

/**
 * 兼容旧 QA 钩子：相位共鸣已不再提供四管线资源倍率，恒返回 1。
 * 真正的相位效果增强由 resonanceEffectMult / tideMult 消费。
 */
export function resonanceMult() {
  return 1;
}

/**
 * 每帧推进：dt 为秒。相位切换时层数按 phaseDecay 衰减（保留跨相位经营感）。
 * 固定焦点只在对应相位内叠层；随潮汐共鸣任意相位叠层。
 * 返回 { changed, layers, phaseChanged } 供调用方决定要不要置脏。
 */
export function tickResonance(S, dt) {
  if (!S) return { changed: false, layers: 0, phaseChanged: false };
  const st = resonanceState(S);
  const raw = (S.resonance && typeof S.resonance === 'object') ? S.resonance : {};
  const phase = Number.isInteger(S.tidePhase) ? ((S.tidePhase % 4) + 4) % 4 : 0;
  let layers = st.layers, acc = st.acc, changed = false, phaseChanged = false;

  if (!resonanceUnlocked(S) || !st.enabled) {
    // 未解锁 / 关闭时只记录相位，不累积；已有层数保留（开回去继续用）
    if (st.phase !== phase) { S.resonance = { ...raw, ...st, phase }; changed = true; }
    return { changed, layers, phaseChanged };
  }

  if (st.phase !== phase) {
    layers = Math.floor(layers * RESONANCE_TUNING.phaseDecay);
    acc = 0;
    phaseChanged = true;
    changed = true;
  }
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const matches = st.focus === RESONANCE_TIDE_ID || st.focus === resonanceTideFocus(S);
  if (matches) acc += step;
  const gain = Math.floor(acc / RESONANCE_TUNING.secondsPerLayer);
  if (gain > 0) {
    acc -= gain * RESONANCE_TUNING.secondsPerLayer;
    const next = Math.min(RESONANCE_TUNING.maxLayers, layers + gain);
    if (next !== layers) { layers = next; changed = true; }
  }
  // 累加器每帧静默写入；只有层数 / 相位变化才通知 UI 置脏，避免每帧重建面板 DOM。
  if (acc !== st.acc || st.phase !== phase || layers !== st.layers) {
    S.resonance = { ...raw, ...st, enabled: true, layers, phase, acc };
  }
  return { changed, layers, phaseChanged };
}

/** 玩家操作入口：严格校验，非法输入不写状态。 */
export function setResonanceEnabled(S, on) {
  if (!S || !resonanceUnlocked(S)) return false;
  const st = resonanceState(S);
  S.resonance = { ...st, enabled: !!on, acc: 0 };
  return true;
}
export function toggleResonanceEnabled(S) {
  return setResonanceEnabled(S, !resonanceState(S).enabled);
}
export function setResonanceFocus(S, id) {
  if (!S || !CHOICE_IDS.has(id)) return false;
  const st = resonanceState(S);
  S.resonance = { ...st, focus: id, acc: 0 };
  return true;
}

/**
 * 面板五个互斥选项的统一入口（随潮汐共鸣 + 四固定相位焦点）。
 *  - 选中未开启 / 其他项：开启共鸣并选该项；
 *  - 再次点击当前已选中的项：关闭共鸣（五项全部取消选中）。
 * 严格校验：未解锁 / 非法 id 不写状态。
 */
export function chooseResonanceOption(S, id) {
  if (!S || !CHOICE_IDS.has(id) || !resonanceUnlocked(S)) return false;
  const st = resonanceState(S);
  if (st.enabled && st.focus === id) return setResonanceEnabled(S, false);
  S.resonance = { ...st, enabled: true, focus: id, acc: st.focus === id ? st.acc : 0 };
  return true;
}

/** 面板用：当前相位 / 焦点 / 层数 / 相位效果增强倍率（玩家可读，不暴露实现术语）。 */
export function resonanceSummary(S) {
  const st = resonanceState(S);
  const tideFollow = st.focus === RESONANCE_TIDE_ID;
  const currentFocus = resonanceTideFocus(S);
  const effectiveFocus = tideFollow ? currentFocus : st.focus;
  const phaseMatches = tideFollow || st.focus === currentFocus;
  const effectMult = resonanceEffectMult(S);
  return {
    unlocked: resonanceUnlocked(S),
    enabled: st.enabled,
    layers: st.layers,
    focus: st.focus,
    tideFollow,
    effectiveFocus,
    currentFocus,
    phaseMatches,
    tideRate: 1,
    effectMult,
    maxLayers: RESONANCE_TUNING.maxLayers,
    secondsPerLayer: RESONANCE_TUNING.secondsPerLayer,
    rows: RESONANCE_FOCI.map(f => ({
      key: f.id, label: f.label, name: f.name, icon: f.icon, phase: f.phase,
      focused: f.id === effectiveFocus,
      current: f.id === currentFocus,
    })),
  };
}
