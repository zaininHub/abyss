// v3.7.0 review：等级里程碑 / 休战判定下沉为纯函数（data 层无依赖，不会产生循环 import）。
// 之前 economy.js 与 modules/pets.js 各有一份 petMult（同名双实现）：UI 算了里程碑、
// 真实产出却没算；日志说「PT 耗尽加成失效」，computeCps() 却仍在加。现统一为单一真源。
import { SEC_PER_DAY } from '../core/time.js';
export const PET_LEVEL_MILESTONES = [[25, 1.25], [50, 1.5], [80, 1.8], [100, 2.2]];

export function petLevelMilestoneMult(level) {
  let m = 1;
  for (const [lv, mv] of PET_LEVEL_MILESTONES) if ((level || 0) >= lv) m *= mv;
  return m;
}

export function petsStarving(food, activeCount) {
  // v4.6.28：维持消耗从「直接扣 PT」改为「扣粮食（乐园购买）」——参数语义 pt→food，
  //   判定逻辑不变（存量 ≤0 且有出战 → 休战）。这根治了「孵化回填维持」的连续 EP 涓流：
  //   PT 只在玩家主动买粮/买零食时离散扣减，孵化不再被维持牵着连续跑。
  return (food || 0) <= 0 && activeCount > 0;
}

// ===== v4.6.30 饥饿度 =====
// 出战异兽 0~100：进食（粮仓有余粮）回升；断粮下降——低于果腹线「饿肚子」（陪伴经验减速），
//   归零进入濒死倒计时，耗尽即死亡（异兽消失、加成失效，须重新购买解锁）。
export const HUNGER_MAX = 100;
// v4.6.53 用户反馈「pt第三章消耗太少」：进食速率 10→5——一口吃饱要吃双倍粮食（(100-果腹)/5），
//   每只进食异兽平均消耗 0.04→0.08 粮/s，配合口粮涨价把 PT 消耗真正抬起来。
// v3.12.16 用户反馈「宠物的食物消耗可以上涨点」：进食速率 5→4——每份粮只补 4 点果腹度，
//   一口从果腹线吃饱 8→10 粮（从 0 吃满 20→25），进食节奏不变（仍由断粮回落速率决定），
//   平均每只 0.08→0.10 粮/s（+25%）。
export const HUNGER_EAT_RATE = 4;     // 进食回升 +4/粮（每份口粮补 4 点果腹度；果腹线一口 = 10 粮）
export const HUNGER_DECAY_RATE = 0.4; // 断粮下降 -0.4/s（满值→0 约 250 游戏秒 ≈ 4 分钟真实时间）
export const HUNGER_SLOW_BELOW = 60;  // 果腹线：≥ 果腹正常经验，低于即饿肚子
export const HUNGER_SLOW_MULT = 0.35; // 饿肚子经验倍率
export const STARVE_DEATH_SEC = 600;  // 濒死倒计时：600 游戏秒（≈10 分钟真实）仍无粮即死亡
export function hungerState(h) {
  return (h || 0) >= HUNGER_SLOW_BELOW ? 'full' : (h || 0) > 0 ? 'hungry' : 'dying';
}

// v4.6.28 乐园商品（异兽商店新增分类）：粮食按 1:1 兑 PT（经济中性，替代旧的持续扣 PT 维持）。
// v4.6.29 反馈：零食拆「通用 / 专用」双轨——通用便宜效果差（入零食库存、投喂全体出战），
//   专用效果好且贵（买即投喂单只，价格按档位翻倍涨）；粮食/零食都有仓库（解锁 PT 同步送初始仓）。
// v4.6.53 用户反馈「食物涨价」：口粮单价整体上调——干粮 1.0→1.5 PT/份、鲜肉 0.8→1.4、秘酿 0.6→1.05；
//   叠加进食速率减半（一口吃饱吃双倍），养宠的 PT 消耗约 ×3，第三章不再「粮白送」。
// v3.12.16 用户反馈「食物消耗可以上涨点」：进食速率 5→4（见 HUNGER_EAT_RATE），单只平均口粮消耗 0.08→0.10 粮/s。
export const PET_FOOD_PACK = { per: 50, price: 30 };   // 兼容旧调用（= 干粮袋；v4.8.10：PT 产出减半后同步降价）
// v4.6.32 反馈②：口粮分三档（同一种粮，不同包装与性价比）——大宗囤货更划算，
//   给「攒一笔 PT 一次囤够」的节奏；AI 自动买粮仍买最便宜的干粮袋。
// v4.8.10 反馈⑤：PT 速率下调到 0.10/s/级，三档口粮价格同步 ×0.4（75/420/2100 → 30/170/850）。
export const PET_FOOD_GOODS = [
  { id: 'dry',  icon: '🌾', name: '干粮袋', price: 30,   per: 50 },
  { id: 'meat', icon: '🍖', name: '鲜肉箱', price: 170,  per: 300 },
  { id: 'brew', icon: '🍯', name: '秘酿桶', price: 850,  per: 2000 },
];
export const PET_SNACK = { price: 32, exp: 60 };       // 通用零食：入库存，在异兽卡上投喂时该异兽 +60 经验（v4.8.10：80→32，随 PT 速率同步）
export const PET_SNACK_SPECIAL_EXP = 240;              // 专用零食：单只 +240 经验（买即投喂，不占库存）
export function snackSpecialPrice(tier) { return 60 * Math.max(1, tier || 1); } // v4.8.10：150×tier→60×tier（保持与通用零食的价格比）

// v4.8.9 反馈③：口粮/零食分档解锁——先买够前者，才解锁后者（让专用零食的价值立起来）。
//   计数持久化在 S._petBuys（跨晋升保留，避免每次重开都要重新解锁）。
// v4.8.12 反馈①：专用零食也按档位「一只一只」解锁——先买够上一只（低档）的专用零食，
//   下一只（更高档）的专用零食才会出现；专供货架逐格放出，压住高级异兽的速升节奏。
// v5.2.5（用户 12-12）：解锁份数改成递增——第 n 只 = specialStep × n（5/10/15/20/25…），
//   越往后的心头好要囤得越多，不再一律 5 份。
export const PET_GOODS_GATE = { meat: 30, brew: 15, special: 30, specialStep: 5 };
/** 解锁「档序 idx（0 起）」这只专用零食所需的上一只份数：第一只免费，之后 5、10、15… */
export function petSpecialStep(idx) {
  return PET_GOODS_GATE.specialStep * Math.max(0, Math.floor(Number(idx) || 0));
}
export function petBuyCount(st, id) {
  return ((st && st._petBuys && st._petBuys[id]) || 0);
}
export function petGoodsUnlocked(st, id) {
  if (id === 'dry' || id === 'snack') return true;
  if (id === 'meat') return petBuyCount(st, 'dry') >= PET_GOODS_GATE.meat;
  if (id === 'brew') return petBuyCount(st, 'meat') >= PET_GOODS_GATE.brew;
  if (id === 'special') return petBuyCount(st, 'snack') >= PET_GOODS_GATE.special;
  return true;
}
export function petGoodsGateHint(id) {
  if (id === 'meat') return `购买干粮袋 ×${PET_GOODS_GATE.meat} 后解锁`;
  if (id === 'brew') return `购买鲜肉箱 ×${PET_GOODS_GATE.brew} 后解锁`;
  if (id === 'special') return `购买通用零食 ×${PET_GOODS_GATE.special} 后解锁`;
  return '';
}

// 专用零食解锁链：已拥有异兽按「档位从低到高」排队（同档按基础表顺序），
//   第一只默认开放；之后每只要先买够上一只专用零食 ×specialStep 才出现。
function petTierRank(st, id) {
  const p = st && st.pets && st.pets[id];
  if (p && p.tier) return p.tier;
  const def = PETS.find(x => x.id === id);
  return def ? (def.tier || 1) : 6; // 融合/无静态定义按最高档
}
export function petSpecialChain(st) {
  const ids = Object.keys((st && st.pets) || {});
  const order = (id) => { const i = PETS.findIndex(x => x.id === id); return i < 0 ? PETS.length : i; };
  return ids.sort((a, b) => (petTierRank(st, a) - petTierRank(st, b)) || (order(a) - order(b)));
}
export function petSpecialUnlocked(st, id) {
  if (!petGoodsUnlocked(st, 'special')) return false; // 先买够通用零食，专用货架才开张
  // v5.3.1（用户 12-13）：对应异兽没买入就不解锁——链只列已拥有的异兽，
  //   这里再显式挡一次，避免 QA/旧档绕过渲染直接调用购买入口。
  if (!st || !st.pets || !st.pets[id]) return false;
  if (petBuyCount(st, 'sp_' + id) > 0) return true;    // 买过就永久解锁，不因后来买入低档异兽被收回
  const chain = petSpecialChain(st);
  const idx = chain.indexOf(id);
  if (idx < 0) return false;
  if (idx === 0) return true; // 第一只默认开放
  const prev = chain[idx - 1];
  return petBuyCount(st, 'sp_' + prev) >= petSpecialStep(idx);
}

/** v5.3.1（用户 12-13）：下一只专用零食解锁后，这一只改成一次买 5 份。
 *  最后一只没有下一只，仍是 1 份；未拥有该异兽或未解锁时同样退 1。 */
export function petSpecialBatch(st, id) {
  if (!st || !st.pets || !st.pets[id] || !petSpecialUnlocked(st, id)) return 1;
  const chain = petSpecialChain(st);
  const next = chain[chain.indexOf(id) + 1];
  return next && petSpecialUnlocked(st, next) ? 5 : 1;
}

// v4.6.31 反馈③：专用零食「风味化」——不点名适合谁（玩家自己发现），名字走经典联想：
//   庭鼠→芝士块（猫和老鼠）、影猫→毛线球、机巧兵→备用电池、窥视者→水晶球、深渊龙→闪亮宝石、深潜者→星尘罐。
// v4.6.32 反馈③：每味零食配一句拟人短句——不提是谁，但一看就知道是谁的心头好。
export const PET_TREATS = {
  hamster: { icon: '🧀', name: '芝士块', flavor: '放在谁的洞口，谁就会整夜睡不着。' },
  cat:     { icon: '🧶', name: '毛线球', flavor: '滚动的瞬间，总有一双眼睛在暗处跟着。' },
  robot:   { icon: '🔋', name: '备用电池', flavor: '有个家伙为了守着它，一夜没合眼。' },
  ghost:   { icon: '🔮', name: '水晶球', flavor: '凝视它太久的东西，也会回望你。' },
  dragon:  { icon: '💎', name: '闪亮宝石', flavor: '睡在宝物上的家伙，连梦都是亮的。' },
  pixel:   { icon: '🌌', name: '星尘罐', flavor: '来自很深的地方——深到光都记得回声。' },
  relic_moth:      { icon: '📄', name: '旧纸屑', flavor: '只有真正翻过残页的人，才找得到它藏身的那一页。' },
  schism_witness:  { icon: '🕯️', name: '半截蜡烛', flavor: '分宗那夜剩下的那截灯芯，一直没舍得点。' },
  table_guest:     { icon: '🥣', name: '空碗', flavor: '碗底还留着一点汤渍，像是有人刚吃完。' },
};

// ===== 隐藏投喂任务 =====
// 每只异兽每一级随机 3~5 个隐藏任务：经验涨到本级分段节点即冻结（卡面进度条显示「？？？」），
//   但饥饿/进食循环照常；玩家在卡面投喂零食推进任务，专用零食 = 通用零食的 2 倍进度。
//   任务不显式说明——悬浮提示只给该异兽的互动文案；完成后恢复涨经验。
export const PET_QUEST = {
  minPerLevel: 3,
  maxPerLevel: 5,
  baseNeed: 2,        // 1 级单任务需求（通用零食 = 1 点）
  levelGrowth: 2,     // 每升 1 级需求 +2 点：Lv1=2、Lv5=10
  specialPoints: 2,   // 专用零食进度 = 通用 ×2
};
export function petQuestCount(rng = Math.random) {
  const span = PET_QUEST.maxPerLevel - PET_QUEST.minPerLevel + 1;
  return PET_QUEST.minPerLevel + Math.floor((rng ? rng() : Math.random()) * span);
}
export function petQuestNeed(level) {
  return PET_QUEST.baseNeed + PET_QUEST.levelGrowth * (Math.max(1, level || 1) - 1);
}
// 互动文案：不提「投喂零食」，只让玩家从异兽的反应里察觉它想要什么。
export const PET_QUEST_HINTS = {
  hamster: '庭鼠扒着你的指尖，鼻子一抽一抽，像在等你想起什么。',
  cat: '影猫用尾巴绕了绕你的手腕，目光却落在你身后。',
  robot: '机巧兵停下动作，齿轮空转了一声，像在等一个信号。',
  ghost: '窥视者把视线从远处收回，久久停在你身上。',
  dragon: '深渊龙把下巴搁在宝物堆上，喉咙里滚出一声低鸣。',
  pixel: '深潜者的触须微微发亮，朝某个方向轻轻摆动。',
  relic_moth: '残页蠹把翅膀贴在纸页上，微微发烫。',
  schism_witness: '分宗见证者把灯芯转向你，像在等一句迟到的判词。',
  table_guest: '斋堂食客敲了敲空碗，眼巴巴地看着你的口袋。',
  logic_dove: '逻辑鸽收起翅膀，歪着头看你，像在等一个不存在的回信。',
  little_chaos: '小混沌转了个圈，颜色变得比刚才更期待了一点。',
  holy_moth: '圣光蛾落在你手边，翅粉一亮一暗，像在催促什么。',
};
export function petQuestHint(id, name) {
  return PET_QUEST_HINTS[id] || `${name || '它'}安静地望着你，似乎在期待什么。`;
}

// v4.6.29 仓库（库存系统）：解锁 PT（购买饵料仓库 pt_vault）同步解锁初始仓——粮食 200 / 零食 20，
//   消耗 PT 升级扩容（每级容量 ×2）。
export const PET_SILO = {
  // v5.0 反馈：异兽仓库（粮仓/零食仓扩容）价格大幅提高——基础价 ×4、成长各 +0.1
  foodBase: 200, foodGrowth: 2, foodCostBase: 160, foodCostGrowth: 1.9,
  snackBase: 20, snackGrowth: 2, snackCostBase: 96, snackCostGrowth: 2.0,
};
export function petSiloFoodCap(lv) { return Math.round(PET_SILO.foodBase * Math.pow(PET_SILO.foodGrowth, lv || 0)); }
export function petSiloSnackCap(lv) { return Math.round(PET_SILO.snackBase * Math.pow(PET_SILO.snackGrowth, lv || 0)); }
export function siloFoodCost(lv) { return Math.round(PET_SILO.foodCostBase * Math.pow(PET_SILO.foodCostGrowth, lv || 0)); }
export function siloSnackCost(lv) { return Math.round(PET_SILO.snackCostBase * Math.pow(PET_SILO.snackCostGrowth, lv || 0)); }

// 异兽 6 种
// v3.4.5 反馈④：高级异兽（窥视者/深渊龙/深潜者）购入价与维持消耗大幅上调——
//   price 直接抬 2.5~4 倍（需先把饵料仓库等级练起来才买得起），tier 决定维持消耗倍率（1/1/1.2/1.5/2/2.6）。
// v4.6.53 异兽双型：kind:'resident'（常驻型）不可出战、在册即全额生效、吃粮长经验；
//  出战型（默认，无 kind 字段）：v3.13.0 废除 v4.6.50 双轨——不出战/断粮 = 零加成，上阵才有价值。
export const PETS = [
  // v2.8.17 ③：anim 字段——idle 动画类（a 上浮摇摆 / b 左右飘移 / c 呼吸脉冲 / d 旋转游弋）+ 点击粒子字符（差异化反馈，不再统一爱心）
  {id:'hamster',icon:'🐀',name:'庭鼠',price:4,tier:1,desc:'出战 全局 +3%',anim:'a',spark:'·'},
  {id:'cat',icon:'🐈',name:'影猫',price:20,tier:1,desc:'出战 点击 +12%',anim:'b',spark:'✦'},
  {id:'robot',icon:'🦾',name:'机巧兵',price:160,tier:2,kind:'resident',desc:'常驻 全局 +6%',anim:'c',spark:'⚙'},
  {id:'ghost',icon:'👁',name:'窥视者',price:1000,tier:3,desc:'出战 经验 +12%',anim:'d',spark:'✦'},
  {id:'dragon',icon:'🐲',name:'深渊龙',price:4800,tier:4,kind:'resident',desc:'常驻 全局 +15%',anim:'b',spark:'❖',req:['hamster','cat','robot','ghost']},
  {id:'pixel',icon:'🦑',name:'深潜者',price:14400,tier:5,desc:'出战 事件 +12%',anim:'a',spark:'❋',req:['dragon']},
  // v4.8.7 隐藏异兽：达成隐藏条件才在商店出现；不展示条件，只在系统日志里留含糊提示。
  {id:'relic_moth',icon:'🪲',name:'残页蠹',price:6400,tier:4,desc:'出战 残页寻访 FP -8%',anim:'c',spark:'✧',hidden:true,scope:'religion',
    cond: (st) => _relLines(st).some(l => (l.pages || 0) >= 3),
    near: (st) => _relLines(st).some(l => (l.pages || 0) >= 2),
    hint: '旧纸堆深处传来细碎的啃食声，等你靠近时又停了。',
    reveal: '一只沾着纸灰的小虫从残页里钻出来，抖了抖翅膀，落在你的袖口。'},
  {id:'schism_witness',icon:'🕯️',name:'分宗见证者',price:9600,tier:5,desc:'出战 本线推进 FP -10%',anim:'b',spark:'❖',hidden:true,scope:'religion',
    cond: (st) => _relLines(st).some(l => !!l.splitOrg),
    near: (st) => parseInt(st && st.chapter, 10) >= 5,
    hint: '远处有人压低声音争论「正统」二字，灯影里多了一道不属于任何一派的影子。',
    reveal: '一盏旧灯在你分宗的战线尽头亮起，灯芯里蜷着一个小小的身影。'},
  {id:'table_guest',icon:'🍽️',name:'斋堂食客',price:32000,tier:3,desc:'出战 通用零食经验翻倍',anim:'a',spark:'·',hidden:true,scope:'world',
    cond: (st) => ((st && st._petActs && st._petActs.feed) || 0) >= 100,
    near: (st) => ((st && st._petActs && st._petActs.feed) || 0) >= 50,
    hint: '你投喂时，桌脚边总有什么东西在偷偷舔食碎屑。',
    reveal: '桌脚下钻出一只圆滚滚的小东西——它已经蹭了你一百顿饭。'},
];

function _relLines(st) {
  return Object.values((st && st.religion && st.religion.chron && st.religion.chron.lines) || {});
}
export const HIDDEN_PETS = PETS.filter(p => p.hidden);
// 隐藏异兽的日志事件：条件未达成但接近时给一句含糊提示；达成时给一次揭示。
// 由动作侧（投喂 / 残页 / 分宗 / 打开异兽面板）调用，写入系统日志。
export function hiddenPetEvents(st) {
  if (!st) return [];
  st._hiddenPetSeen = st._hiddenPetSeen || {};
  st._hiddenPetHinted = st._hiddenPetHinted || {};
  const out = [];
  for (const p of HIDDEN_PETS) {
    const ok = typeof p.cond === 'function' && p.cond(st);
    if (ok) {
      if (!st._hiddenPetSeen[p.id]) {
        st._hiddenPetSeen[p.id] = true;
        out.push({ type: 'reveal', id: p.id, scope: p.scope, text: p.reveal });
      }
      continue;
    }
    if (typeof p.near === 'function' && p.near(st) && !st._hiddenPetHinted[p.id]) {
      st._hiddenPetHinted[p.id] = true;
      out.push({ type: 'hint', id: p.id, scope: p.scope, text: p.hint });
    }
  }
  return out;
}

// 隐藏异兽日志入队：不立即刷屏，交给 hiddenPetLogTick 按游戏天逐条吐出
export function enqueueHiddenPets(st) {
  const evs = hiddenPetEvents(st);
  if (!evs.length) return;
  st._hiddenPetLogQueue = st._hiddenPetLogQueue || [];
  st._hiddenPetLogQueue.push(...evs);
}
// 每个游戏天最多吐一条；返回事件或 null
export function hiddenPetLogTick(st, dt) {
  const q = st && st._hiddenPetLogQueue;
  if (!Array.isArray(q) || !q.length) { if (st) st._hiddenPetLogClock = 0; return null; }
  st._hiddenPetLogClock = (st._hiddenPetLogClock || 0) + (dt || 0);
  if (st._hiddenPetLogClock < SEC_PER_DAY) return null;
  st._hiddenPetLogClock -= SEC_PER_DAY;
  return q.shift() || null;
}

// 隐藏异兽的分类与效果入口（宗教系 → 宗教机制；大世界系 → 玩法规则，不进数值乘区）
export function petIsActive(st, id) {
  return !!(st && Array.isArray(st.activePets) && st.activePets.includes(id));
}
export function petReligionRelicDiscount(st) {
  return petIsActive(st, 'relic_moth') ? 0.08 : 0;
}
// 战线推进只消耗 FP：分宗见证者出战 → 本线推进 FP -10%
export function petReligionStepDiscount(st) {
  return petIsActive(st, 'schism_witness') ? 0.10 : 0;
}
// 大世界玩法：斋堂食客出战时，通用零食投喂经验翻倍（不改任务进度/产出数值）
export function petGenericSnackExpMult(st) {
  return petIsActive(st, 'table_guest') ? 2 : 1;
}

// v3.13.0 用户反馈「下调宠物所有的加成，低级宠物加成过高」：全线 base ×0.6
//  （庭鼠 1.05→1.03、影猫 1.20→1.12、机巧兵 1.10→1.06、窥视者 1.20→1.12、深渊龙 1.25→1.15、
//   深潜者 1.20→1.12、逻辑鸽 1.12→1.07、小混沌 1.15→1.09、圣光蛾 1.08→1.05）；
//  等级/里程碑/世代乘区不动——砍 base 即按比例传导到所有养成阶段。
export function petBaseMult(petId, key) {
  if (petId === 'hamster' && key === 'global') return 1.03;
  if (petId === 'cat' && key === 'click') return 1.12;
  if (petId === 'robot' && key === 'global') return 1.06;
  // v4.6.49 用户反馈「离线10%不可能让他一直出战」：离线乘区在 offlineRate 顶帽（300%）后无效，
  //   在线期间又是零贡献——换成出战经验 +20%，乘区接在 gainPetExp，只有出战才生效，常驻出战才有价值。
  if (petId === 'ghost' && key === 'exp') return 1.12;
  if (petId === 'dragon' && key === 'global') return 1.15;
  if (petId === 'pixel' && key === 'event') return 1.12;
  // v4.8.7 隐藏异兽不走数值乘区：宗教系改走宗教机制，大世界系改走玩法规则
  // v3.7.0：三条故事线的专属异兽（由 provider 的 pets 变体表接线，只在对应线可购买）
  if (petId === 'logic_dove' && key === 'offline') return 1.07;
  if (petId === 'little_chaos' && key === 'event') return 1.09;
  if (petId === 'holy_moth' && key === 'global') return 1.05;
  return 1;
}

// 常驻份 = 满额 ×0.4（百分位取整）。v3.13.0 起出战型废除常驻份（不出战=零加成），
//   本折算只剩一个用途：常驻型断粮时退回 ×0.4 档（在册仍有四成存在感）。
//   base===1 的键（该宠没有这条乘区）恒为 1——只打折「已有的效果」，绝不凭空造 0.4 惩罚。
export const PET_OWNED_RATIO = 0.4;
export function petOwnedBaseMult(petId, key) {
  const base = petBaseMult(petId, key);
  // 折算打在「加成部分」上：×1.05 的常驻份是 ×1.02（=1+0.05×0.4），不是 ×0.42
  return base === 1 ? 1 : Math.round((1 + (base - 1) * PET_OWNED_RATIO) * 100) / 100;
}

// ===== v4.6.53 异兽双型（常驻型 / 出战型） =====
// 用户反馈：常住类型的就不显示出战而是显示常驻、也要吃粮长经验、不可出战——
//   常驻型（resident）：不可出战、在册即全额生效（shareBase 满额，不折 ×0.4——否则比待命白嫖还亏），
//     同样进「饿了才吃 / 一口吃饱 / 断粮挨饿 / 濒死饿死」循环与经验循环，可投喂可升级。
//   出战型（deploy，默认）：v4.6.50 双轨不变（出战满额 / 待命 ×0.4，待命不吃不饿）。
//   名单原则：纯被动光环（全局产出）转常驻，把 3 个出战位留给点击/经验/事件这类主动效果；
//     融合宠恒为出战型（kind 不继承）。旧档迁移见 state.js（出战位里的常驻型自动摘下）。
export const PET_RESIDENT_IDS = new Set(['robot', 'dragon', 'holy_moth']);
export function petKindOf(petId, p) {
  if (p && p.kind) return p.kind; // 实例显式声明（买入时写入；旧档靠名单兜底）
  return PET_RESIDENT_IDS.has(petId) ? 'resident' : 'deploy';
}
// v4.6.53：参与「吃饭 / 长经验 / 休战判定」的人口 = 出战型的出战者 + 全部在册常驻型。
//   petsStarving 的「有谁在等饭吃」、gainPetExp 的进食与经验循环、petMult 的休战判定都用这份名单。
export function petFedIds(st) {
  const ap = (st && st.activePets) || [];
  const out = [];
  for (const id of Object.keys((st && st.pets) || {})) {
    if (petKindOf(id, st.pets[id]) === 'resident' || ap.includes(id)) out.push(id);
  }
  return out;
}
export function petFedCount(st) { return petFedIds(st).length; }
