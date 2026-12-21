// 资源定义（参考 Kittens Game 多层资源链）
// EP = 效能点（基础资源，线程产出）
// RP = 研究点（科技树消耗）
// ES = 永恒碎片（转生后获得）
// FA = 信仰（宗教系统）
// PT（原「异兽饼干」，v3.0.5 统一改名 PT）= 异兽系统货币
// DM = 深渊物质（后期稀有资源）

// v5.3.2（用户 12-16）：内存条图标（内联 SVG，随 currentColor 适配主题）——替代脑子图标。
export const MEM_ICON = '<svg class="mem-ico" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false" style="vertical-align:-2px"><rect x="2.5" y="7" width="19" height="9" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M6 16v3.5M9.5 16v3.5M13 16v3.5M16.5 16v3.5M20 16v2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M6 10h12M6 12.5h7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>';

export const RESOURCES = {
  ep: { name: '效能点', icon: '⚡', desc: '基础资源，线程自动产出' },
  rp: { name: '研究点', icon: '🔬', desc: '用于科技树研究' },
  es: { name: '永恒碎片', icon: '💎', desc: '转生后获得，永久加成' },
  fa: { name: '信仰', icon: '🙏', desc: '深渊宗教产出' },
  pt: { name: 'PT', icon: '🍪', desc: '购买/升级异兽的饼干资源' },
  dm: { name: '深渊物质', icon: '🌀', desc: '最稀有资源，解锁科技' },
};

// ---------------------------------------------------------------------------
// 5.3 资源注册表（单一真源）
// layer: base（EP/RP）| gameplay（玩法主资源）| sub（子货币）| meta（晋升层）
// bar:   是否允许出现在顶栏（只有 base 与 gameplay 主资源可以为 true）
// owner: 归属玩法 id；base/meta 为 null
// parent: 子货币的父资源 id；非 sub 为 null
// ---------------------------------------------------------------------------
export const RESOURCE_LAYERS = Object.freeze({
  BASE: 'base', GAMEPLAY: 'gameplay', SUB: 'sub', META: 'meta',
});

const r = (layer, name, icon, owner, extra = {}) => ({
  layer, name, icon, owner, parent: null, bar: false, ...extra,
});

export const RESOURCE_REGISTRY = Object.freeze({
  // L0 基础
  ep: r('base', '效能点', '⚡', null, { bar: true, desc: '基础资源，所有玩法的启动/维持' }),
  rp: r('base', '研究点', '🔬', null, { bar: true, desc: '只由 EP 经灵感工坊转化' }),
  // L1 玩法主资源（顶栏在已解锁且可兑换时显示）
  dm: r('gameplay', '深渊物质', '🌀', 'abyss', { bar: true }),
  pt: r('gameplay', 'PT', '🍪', 'pets', { bar: true }),
  faith: r('gameplay', '信仰', '🙏', 'religion', { bar: true }),
  starCps: r('gameplay', '星际燃料', '🛰️', 'star', { bar: true }),
  merit: r('gameplay', '战功', '🎖️', 'mirror', { bar: true }),
  vs: r('gameplay', '虚空碎片', '🕳️', 'delve', { bar: true }),
  // L1 子货币（只在所属玩法面板显示）
  ember: r('sub', '余烬', '🔥', 'abyss', { parent: 'dm' }),
  mem: r('sub', '内存', MEM_ICON, 'abyss', { parent: 'dm' }), // v5.2.1：赛车维护消耗，DM 购买、无上限、不上顶栏
  petFood: r('sub', '口粮', '🥩', 'pets', { parent: 'pt' }),
  petSnack: r('sub', '零食', '🍬', 'pets', { parent: 'pt' }),
  devotion: r('sub', '虔诚', '🕯️', 'religion', { parent: 'faith' }),
  transcend: r('sub', '超验', '✨', 'religion', { parent: 'faith' }),
  starCore: r('sub', '星核', '🌟', 'star', { parent: 'starCps' }),
  stardust: r('sub', '星尘', '🌌', 'star', { parent: 'starCps' }),
  exo: r('sub', '异星遗物', '🗿', 'star', { parent: 'starCps' }),
  voidcrystal: r('sub', '虚空结晶', '💠', 'star', { parent: 'starCps' }),
  credits: r('sub', '信用点', '💳', 'star', { parent: 'starCps' }),
  kyber: r('sub', '凯伯', '🔶', 'star', { parent: 'starCps' }),
  troops: r('sub', '兵员', '💂', 'star', { parent: 'starCps' }), // v5.5：军队资源，由星际线程产出
  // L2 元层（不上顶栏）
  pp: r('meta', '职级点', '🏅', null, { desc: '本局开局协议' }),
  echo: r('meta', '回响', '🔁', null, { desc: '晋升评分产物' }),
  memoryShard: r('meta', '记忆碎片', '🧩', null, { desc: '拾取记忆的货币' }),
  es: r('meta', '永恒碎片', '💎', null, { desc: '玩法深度钥匙' }),
});

/** 顶栏允许出现的资源：EP/RP + 已解锁玩法主资源（由 UI 再做解锁过滤）。 */
export function topBarResourceIds() {
  return Object.entries(RESOURCE_REGISTRY)
    .filter(([, def]) => def.bar)
    .map(([id]) => id);
}

export function primaryResources() {
  return Object.values(RESOURCE_REGISTRY)
    .filter(def => def.layer === 'gameplay')
    .map(def => def);
}

export function subResourcesOf(resourceId) {
  return Object.entries(RESOURCE_REGISTRY)
    .filter(([, def]) => def.layer === 'sub' && def.parent === resourceId)
    .map(([id]) => id);
}

/** 注册表自检：ID 唯一、子货币有父、bar 只给基础/主资源、主资源必须属于某玩法。 */
export function validateResourceRegistry() {
  const errors = [];
  for (const [id, def] of Object.entries(RESOURCE_REGISTRY)) {
    if (!id || !def.name || !def.icon) errors.push(`${id}: 展示字段不完整`);
    if (def.layer === 'sub') {
      if (!def.parent) errors.push(`${id}: 子货币缺少 parent`);
      else if (!RESOURCE_REGISTRY[def.parent]) errors.push(`${id}: parent ${def.parent} 不存在`);
      else if (RESOURCE_REGISTRY[def.parent].layer !== 'gameplay') errors.push(`${id}: parent 必须是玩法主资源`);
      if (def.bar) errors.push(`${id}: 子货币不允许上顶栏`);
    }
    if (def.layer === 'gameplay' && !def.owner) errors.push(`${id}: 主资源缺少 owner`);
    if (def.layer === 'meta' && def.bar) errors.push(`${id}: 元资源不允许上顶栏`);
  }
  return errors;
}
