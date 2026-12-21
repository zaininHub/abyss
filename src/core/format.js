// 纯数值/时间格式化（无 S / 无 DOM 依赖）
// 原定义在 economy.js，v3.6.1 抽出为公共内核：所有模块与 UI 构件统一引用，避免各面板自造格式化。
import { SEC_PER_DAY } from './time.js';

// ===== v5.2.0：游戏天速率口径（用户 12-11 反馈 9）=====
// 游戏的节奏单位是「游戏天」（1 天 = SEC_PER_DAY 游戏秒）。内部仍按秒连续结算，
// 但凡是给玩家看的长线速率（信仰、深渊物质、虚空碎片、余烬、赛车产出）一律折算成
// 「每天多少」并保留一位小数——0.03/s 这种读数对玩家没有意义。
export function perDay(perSec) {
  return (Number(perSec) || 0) * SEC_PER_DAY;
}
/** 每秒速率 → 「X.X/天」。零值给 0.0，避免出现空白。 */
export function fmtPerDay(perSec, digits = 1) {
  return `${perDay(perSec).toFixed(digits)}/天`;
}
/** 每秒速率 → 玩家可读的「每天」数值（不含单位后缀）：小数保一位，大数走 K/M 两位小数。 */
export function fmtRateValue(perSec) {
  const d = perDay(perSec);
  const a = Math.abs(d);
  if (!(a > 0)) return '0';
  if (a < 100) return d.toFixed(1);
  return fmt(d);
}
/** 每秒速率 → 玩家可读的「每天」速率（如 1.4M/天）；卡面需要「X EP/天」时用 fmtRateValue 拼资源名。 */
export function fmtRatePerDay(perSec) {
  return `${fmtRateValue(perSec)}/天`;
}

/** 已经是「每天」口径的数值 → 「X.X/天」。 */
export function fmtDayValue(perDayValue, digits = 1) {
  return `${(Number(perDayValue) || 0).toFixed(digits)}/天`;
}

export function fmt(n) {
  if (!isFinite(n)) return '∞';
  if (n < 1000) return n < 10 ? (Math.round(n * 10) / 10).toString() : Math.floor(n).toString();
  const units = ['K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc', 'Ud', 'Dd'];
  let u = -1;
  while (n >= 1000 && u < units.length - 1) { n /= 1000; u++; }
  return n.toFixed(2) + units[u];
}

// 资源数值统一口径——低于 1000 保 2 位小数、≥1000 走 k/M 缩写（避免「2000.00 / 2.00k」混排）。
export function fmtRes(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) < 1000) return v.toFixed(2);
  return fmt(v);
}

// 每秒速率格式化——极小数保留足够精度（0.0008 而非 0）。
// 原型是 shop.js 的 fmtDmPerSec（v2.8.15）：fmt 对 <10 的数只留 1 位小数，
// 会把 0.0008 量级的 DM/s 舍成「+0/s」，产出明明在走却显示 0（v4.6.48 反馈①）。
export function fmtRate(v) {
  const n = Number(v) || 0;
  if (n <= 0) return '0';
  if (n < 0.01) return n.toFixed(4).replace(/\.?0+$/, '');
  return Number(n.toFixed(3)).toString();
}

export function fmtTime(sec) {
  sec = Math.floor(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${mm}:${ss}`;
  return `${mm}:${ss}`;
}

// v3.10.2：天/小时级可读时长（原在 expedition.js，下沉为公共内核，供顶栏「EP 耗尽预估」复用）。
// fmtTime 只输出 H:MM:SS，24 小时会被写成 24:00:00，长时段需按天/小时表达。
export function fmtLongDuration(sec) {
  sec = Math.max(0, Math.floor(sec));
  if (sec >= 86400) { const d = sec / 86400; return `${Number.isInteger(d) ? d : d.toFixed(1)} 天`; }
  if (sec >= 3600) { const h = sec / 3600; return `${Number.isInteger(h) ? h : h.toFixed(1)} 小时`; }
  return fmtTime(sec);
}

// 顶栏净流为负时的「预期 EP 耗尽时间」：0 / 负数 / 非法值显式兜底。
// 展示统一按游戏天口径（1 游戏天 = SEC_PER_DAY = 600 游戏秒），与顶栏速率 / 玩法计时一致。
export function fmtDepletionEta(sec) {
  if (!Number.isFinite(sec)) return '—';
  if (sec <= 0) return '已耗尽';
  const days = sec / SEC_PER_DAY;
  return `${Math.max(0.01, days).toFixed(2)} 天`;
}

// 顶栏净流为负时的耗尽秒数：EP 余额 / 每秒净亏空。非有限或已耗尽返回 0（文案由 fmtEta 兜底）。
export function epDepletionSec(ep, outputPerSec, drainPerSec) {
  const net = (Number(drainPerSec) || 0) - (Number(outputPerSec) || 0);
  if (!(net > 0) || !(Number(ep) > 0)) return 0;
  return (Number(ep) || 0) / net;
}

// ========== v3.12.0 反馈⑮：资源增减文案的正负号单一真源 ==========
// 模块卡面凡「增加产出 / 减少产出」都必须带显式 + / -，不允许只写「×1.3」「0.85」这类无符号倍率。
// 这里只提供纯字符串/数值口径（零 DOM、零状态依赖），数据表文案与动态描述共用。
export function deltaSign(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return '±';
  return n > 0 ? '+' : '-';
}

// 百分比增量 → "+30%" / "-12%"；digits 用于 2.5% 这类非整数。
export function fmtDelta(v, { unit = '%', digits = 0 } = {}) {
  const n = Number(v) || 0;
  let body = Math.abs(n).toFixed(digits);
  // 只在「有小数部分」时去掉尾部零：直接套 /\.?0+$/ 会把整数末尾的 0 也吃掉
  // （30 → 3、-10 → -1），汇率 ×0.90 / 燃料 ×1.50 都会显示错误百分比。
  if (body.includes('.')) body = body.replace(/\.?0+$/, '');
  if (body === '' || body === '-') body = '0';
  return `${n < 0 ? '-' : '+'}${body}${unit}`;
}

// 倍率（×1.3 / ×0.88）→ 带符号百分比（+30% / -12%）。
export function fmtMultDelta(m, opts) {
  return fmtDelta(((Number(m) || 0) - 1) * 100, opts);
}

// 防御性归一：把数据表里漏写的「×N」补成「+X%（×N）」/「-X%（×N）」。
// 已有 + / - 的文案原样返回，避免重复标注。
export function signedDesc(desc) {
  const s = String(desc || '');
  if (/[+\-−]/.test(s)) return s;
  const m = s.match(/×\s*(\d+(?:\.\d+)?)/);
  if (!m) return s;
  return s.replace(m[0], `${fmtMultDelta(m[1])}（${m[0]}）`);
}

// 卡面角标：从任意数据对象的效果字段推出 + / - / ±，供 .delta-badge 渲染。
// 判定序与数据表书写习惯一致：fx.value / fx.v → cps / produces.rate → desc 内首个带符号数 → ×N 倍率。
export function effectSignOf(u) {
  if (!u || typeof u !== 'object') return '';
  const fx = u.fx && typeof u.fx === 'object' ? u.fx : null;
  if (fx) {
    const raw = fx.v != null ? fx.v : fx.value;
    if (typeof raw === 'number' && Number.isFinite(raw)) {
      // 只有字段名明确是乘区（*Mul / *Mult / costMul）才按「相对 1」判定；
      // 不能用 raw<1 反推——加区字段常见 0.1 表示 +10%，会被误判成 -90%。
      const isMul = /mul|mult/i.test(String(fx.key || ''));
      return deltaSign(isMul ? raw - 1 : raw);
    }
  }
  for (const v of [u.cps, u.produces && u.produces.rate, u.rpRate]) {
    if (typeof v === 'number' && Number.isFinite(v) && v !== 0) return deltaSign(v);
  }
  const desc = String(u.desc || '');
  const signed = desc.match(/([+\-−])\s*\d/);
  if (signed) return signed[1] === '−' ? '-' : signed[1];
  const mult = desc.match(/×\s*(\d+(?:\.\d+)?)/);
  if (mult) return deltaSign(Number(mult[1]) - 1);
  return '';
}
