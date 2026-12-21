import { S, save } from '../state.js';
import { perDay } from '../core/format.js'; // v5.2.0：孵化速率改「/天」一位小数
import { switchHtml } from '../core/uiSwitch.js'; // v4.3.30 反馈①：自动开关统一滑块
import { petBaseMult, petLevelMilestoneMult, petsStarving as _petsStarving, petKindOf, petFedIds, PET_FOOD_GOODS, PET_SNACK, PET_SNACK_SPECIAL_EXP, PET_TREATS, PET_QUEST, petQuestCount, petQuestNeed, petQuestHint, enqueueHiddenPets, hiddenPetLogTick, petGenericSnackExpMult, snackSpecialPrice, petSiloFoodCap, petSiloSnackCap, siloFoodCost, siloSnackCost, petGoodsUnlocked, petSpecialUnlocked, petSpecialChain, petSpecialBatch, HUNGER_MAX, HUNGER_EAT_RATE, HUNGER_DECAY_RATE, HUNGER_SLOW_BELOW, HUNGER_SLOW_MULT, STARVE_DEATH_SEC } from '../data/pets.js';
import { getStorylinePets } from '../core/storylineContent.js'; // v3.7.0：异兽表按当前故事线动态合并
import { elv, echoLv, fmt, petMult, ptCap, spendRes, buyRes } from './economy.js'; // v3.3.9 反馈⑦：PT 上限（满仓即停） // v5.1.12：回响·异兽共鸣（宠经 +100%/级）
import { BALANCE, hatchCfgFor } from '../data/balance.js'; // v3.4.0 反馈③：孵化汇率与 tick 同源；v5.2.0 按章折算
import { accessCheck } from '../core/access.js'; // v2.3.0：异兽购买走访问层（PT 锚点）
import { petsModuleUnlocked } from './disclosure.js'; // v4.1.0：异形例外——组织玩家未过异兽锚点时引导行渲染
import { ownedShapeDefs, shapeCardHtml, ensureShapes } from './shapes.js'; // 已显形异形并入异兽网格展示
import { converterThreadBoost, setConverterEnabled } from './threadBinding.js'; // v3.3.3 反馈⑦：孵化产出随绑定线程加成（显示与 tick 同口径） // v4.3.20 反馈②：孵化关闭线程下岗
import { checkEasterEggs } from './progression.js';
import { log } from '../core/runtime.js';
import { flowMultiplier } from '../core/flowEngine.js'; // v4.8.8：孵化速率与真实结算同源（效能编排 × 领导）
import { GAME_SEC_PER_REAL, gameNow } from '../core/time.js'; // v4.8.14：陪伴任务按游戏秒累计；v5.3.1：宠物经验事件改游戏时钟

// v4.8.7：隐藏异兽的日志先入队，按游戏天逐条出现（不一次性刷屏）
function flushHiddenPets() {
  enqueueHiddenPets(S);
}
function tickHiddenPetLogs(dt) {
  const e = hiddenPetLogTick(S, dt);
  if (!e) return;
  // v4.8.10 反馈①：隐藏异兽日志统一前缀「[异兽]」，不再区分宗教/大世界
  log(`[异兽] ${e.text}`, e.type === 'reveal' ? 'good' : '');
}

// v3.7.0：不能把表在模块加载时固化——main.js 才在启动链里 setStoryline，
// 且玩家立誓后当前线会变化。每次读取时按当前线动态合并基础表 + 线专属变体。
function petTable() { return getStorylinePets(); }

export function activePetIds() {
  return S.activePets.filter(id => S.pets[id]);
}

// v3.7.0 review：此处原有一份与 economy.js 同名的 petMult，但全项目无人 import（死实现）。
// 它算了等级里程碑与 PT 休战，真实产出那份却没算 → UI/日志与 computeCps 口径分叉。
// 现在里程碑与休战统一下沉 data/pets.js，真实乘数只认 economy.js 的 petMult。

export function petExpNeed(level) {
  // v2.7.3 ⑦：升级减速——需求曲线抬高（1000×l^2.5 → 1200×l^2.8），防止后期产出爆炸导致宠物等级飞涨
  return Math.floor(1200 * Math.pow(level, 2.8));
}

// ===== 隐藏投喂任务 =====
// 每级随机 3~5 段：经验涨到第 done+1 个分段节点即冻结（卡面「？？？」），投喂零食推进任务。
// 旧档/新买入首次接触时懒初始化；已积累的经验不倒退，按已越过的节点回填 done。
function initPetQuest(p) {
  const total = petQuestCount();
  const xpNeed = petExpNeed(p.level || 1);
  const exp = p.exp || 0;
  let done = 0;
  for (let i = 1; i <= total; i++) if (exp >= xpNeed * i / (total + 1)) done = i;
  p.quest = { total, done, need: 0, prog: 0 };
  return p.quest;
}
function ensurePetQuest(p) {
  if (!p.quest || typeof p.quest !== 'object') return initPetQuest(p);
  const q = p.quest;
  if (!Number.isFinite(q.total)) q.total = petQuestCount();
  if (!Number.isFinite(q.done)) q.done = 0;
  if (!Number.isFinite(q.need)) q.need = 0;
  if (!Number.isFinite(q.prog)) q.prog = 0;
  // v4.8.7：旧档已激活的任务按新需求上调（只升不降），避免低级任务仍被一包专用零食带走
  if (q.need > 0) {
    const need = petQuestNeed(p.level);
    if (q.need < need) q.need = need;
  }
  return q;
}
// 任务激活判定（只读）：need > 0 且尚未投喂到需求。
export function petQuestActive(p) {
  return !!(p && p.quest && p.quest.need > 0 && p.quest.prog < p.quest.need);
}
// 本级第 index 个分段节点（index 从 1 开始）。
function petQuestNode(xpNeed, index, total) {
  return xpNeed * index / (total + 1);
}

// v3.4.5 反馈④：异兽分档（tier 1~6，融合兽按 6）——档位越高，升级饼干与维持消耗越贵
export function petTierOf(id, p) {
  if (p && p.tier) return p.tier;
  const def = petTable().find(x => x.id === id);
  if (def) return def.tier || 1;
  return 6; // 融合异兽（无静态定义）
}

// v3.0.3 第二批⑤：宠物升级消耗异兽饼干（PT）——成本陡峭（20 起步 ×1.55/级），升级依赖饼干
// v3.4.5 反馈④：30 起步 ×1.60/级，且按档位再乘 (1+0.12×(tier-1))——高级异兽练级显著更贵
export function petPtNeed(level, tier = 1) {
  // v4.8.10 反馈⑤：PT 产出降到 0.10/s/级，升级底价 30→12（保持升级所需时间大致不变）
  return Math.floor(12 * Math.pow(1.60, level) * (1 + (tier - 1) * 0.12));
}

export function gainPetExp(dt) {
  tickHiddenPetLogs(dt);
  // v4.6.53 异兽双型：吃饭/长经验人口 = 出战型出战者 + 全部在册常驻型（petFedIds）——
  //   常驻型不可出战但同样「饿了才吃 / 一口吃饱 / 断粮挨饿 / 濒死饿死」，也照样攒经验。
  const ids = petFedIds(S);
  const hasFood = (S.petFood || 0) > 0;
  // v4.6.42 用户反馈：宠物「饿了才吃」——果腹度跌破果腹线（HUNGER_SLOW_BELOW）且仓里有粮才进食，
  //   吃到满即停；果腹线以上不进食、粮食不消耗，但果腹度仍按 HUNGER_DECAY_RATE 缓慢回落。
  //   断粮（仓空）时持续下降，归零后濒死倒计时走完 → 饿死（须重新购买解锁）。
  for (const id of [...ids]) {
    const p = S.pets[id];
    if (!p) continue;
    const h0 = p.hunger == null ? HUNGER_MAX : p.hunger;
    if (hasFood && h0 < HUNGER_SLOW_BELOW) {
      // v4.6.45 用户反馈：饿了就「一口吃饱」——需要多少粮食一次扣清，果腹度直接回满（HUNGER_MAX）；
      //   仓粮不足则有多少吃多少（部分回填，下一帧继续尝试）。粮食扣减在此处一次完成，
      //   pt:upkeep 流（petEatingUpkeepPerSec → 0）不再连续扣，避免双重计费。
      const need = (HUNGER_MAX - h0) / HUNGER_EAT_RATE;
      const take = Math.min(need, S.petFood || 0);
      S.petFood = (S.petFood || 0) - take;
      p.hunger = Math.min(HUNGER_MAX, h0 + take * HUNGER_EAT_RATE);
      p.starveSec = 0;
    } else {
      p.hunger = Math.max(0, h0 - HUNGER_DECAY_RATE * dt);
      if (p.hunger <= 0) {
        p.starveSec = (p.starveSec || 0) + dt;
        if (p.starveSec >= STARVE_DEATH_SEC) { killPet(id, '饿死'); continue; }
      } else p.starveSec = 0;
    }
  }
  // v4.6.32 反馈④：陪伴任务口径——出战时间累计（游戏秒）。v4.6.53：陪伴仍只算出战同行者
  //   （常驻型住在乐园里，不算「陪伴散步」），避免常驻入手后陪伴任务直接躺赢。
  if (activePetIds().length > 0) {
    // v4.6.47 用户反馈「陪伴散步任务不那么好完成，改版」：散步陪伴不再要求粮仓有粮
    //   （一口吃饱模式下粮仓说空就空，挂粮条件让陪伴时长几乎必然断档）——出战即陪伴。
    // v4.8.14：dt 是现实秒，任务目标按游戏秒记账——此处同步乘换算系数，否则目标被放大 144×（任务实际无法完成）。
    S._petActs = S._petActs || { feed: 0, food: 0, care: 0 };
    S._petActs.care += dt * GAME_SEC_PER_REAL;
  }
  // v3.2.1 反馈⑨：粮食断供时休战（不获得经验、出战份失效）——恢复缓冲：补粮即回
  if (petStarving()) return;
  let mult = 1;
  if (gameNow(S) < S.petXpUntil) mult *= 2;
  mult *= petMult('exp'); // v4.6.49 窥视者「出战经验 +20%」：petMult 出战口径——休战/未出战不生效
  // v5.1.12：回响·异兽共鸣「宠物经验 +100%/级」实装——原描述在 balance.js 挂着但全仓无消费点（死数据）。
  mult *= 1 + echoLv('echo_pet');
  const alive = petFedIds(S); // 重新取：饿死者已在上方移除
  for (const id of alive) {
    const p = S.pets[id];
    if (!p || p.level >= 100) continue;
    const q = ensurePetQuest(p);
    // 隐藏任务激活：只冻结经验，上面的饥饿/进食循环已经照常跑过（继续吃粮）
    if (petQuestActive(p)) continue;
    // v3.3.9 反馈③：经验按「陪伴时间」累积（与实际产脱钩）——每级固定耗时，买入不会秒满级
    // v4.6.30：果腹以上正常速度，饿肚子（饥饿 < 果腹线）经验减速
    const hm = (p.hunger == null ? HUNGER_MAX : p.hunger) < HUNGER_SLOW_BELOW ? HUNGER_SLOW_MULT : 1;
    p.exp += petXpPerSec(p.level) * dt * mult * hm;
    // 本级任务未走完：跨过分段节点即把经验钉在节点并开启隐藏任务（进度条转「？？？」）
    const xpNeed = petExpNeed(p.level);
    if (q.done < q.total) {
      const node = petQuestNode(xpNeed, q.done + 1, q.total);
      if (p.exp >= node) {
        p.exp = node;
        q.need = petQuestNeed(p.level);
        q.prog = 0;
        continue;
      }
    }
    // v3.3.7 反馈④：异兽不再自动升级（不再自动扣 PT）——经验满即封顶，
    // 由玩家在卡面点「升级」按钮手动消耗异兽饼干（levelUpPet）
    if (p.exp > xpNeed) p.exp = xpNeed;
  }
}

// v4.6.30 饿死：异兽永久消失（加成失效、解锁链收回），须重新购买解锁
let _deathLog = null, _deathToast = null;
export function setPetDeathNotify(log, toast) { _deathLog = log; _deathToast = toast; }
export function killPet(id, why) {
  const p = S.pets[id];
  if (!p) return;
  delete S.pets[id];
  S.activePets = (S.activePets || []).filter(x => x !== id);
  _gridSig = '';
  if (_deathLog) _deathLog(`💔 ${p.name || id} ${why || '饿死'}了……加成消失，需要重新购买解锁`, 'bad');
  if (_deathToast) _deathToast(`💔 ${p.name || id} ${why || '饿死'}了！重新购买后才会回来`);
  save(S);
}

// v3.3.7 反馈④：手动升级——经验满 ∧ PT 足够时由玩家点击升级（原自动升级已移除）
export function levelUpPet(id) {
  const p = S.pets[id];
  if (!p || p.level >= 100) return { ok: false, reason: '已满级' };
  if (p.exp < petExpNeed(p.level)) return { ok: false, reason: '经验未满' };
  const ptNeed = petPtNeed(p.level, petTierOf(id, p));
  if ((S.pt || 0) < ptNeed) return { ok: false, reason: `PT 不足（需 ${fmt(ptNeed)}）` };
  S.pt = Math.max(0, (S.pt || 0) - ptNeed);
  p.exp = Math.max(0, p.exp - petExpNeed(p.level));
  p.level++;
  p.quest = { total: petQuestCount(), done: 0, need: 0, prog: 0 }; // 新等级重新掷 3~5 次隐藏任务
  save(S);
  return { ok: true, level: p.level };
}

// v3.2.1 反馈⑨ → v4.6.28：异兽存活维持——出战异兽每秒消耗「粮食」（乐园整包购买，随等级增长），粮食耗尽自动休战，补粮后重新出战
// v3.4.5 反馈④：维持消耗大幅上调——基数 0.02→0.04、等级指数 1→1.10、按档位再乘（tier 1/1.2/1.5/2/2.6/3.2）、
//   世代加成 25%→30%/代。
// v3.4.6 反馈⑪：继续增长——基数 0.04→0.05、等级指数 1.10→1.15：高级异兽（tier ≥3）10 级起维持 ≥1 PT/s
//   （ghost Lv.10 ≈1.06 / dragon ≈1.41 / pixel ≈1.83 / 融合 ≈2.26；基础兽 Lv.10 ≈0.71 仍亲民）
const PET_UPKEEP_BASE = 0.05;
const PET_TIER_UPKEEP = [1, 1, 1.2, 1.5, 2, 2.6, 3.2]; // 下标 = tier（0 位占位）
export function petUpkeepPerSec(p, id) {
  const lv = p ? p.level : 1;
  const gen = (p && p.gen) ? p.gen : 1;
  const tier = petTierOf(id, p);
  const tierMult = PET_TIER_UPKEEP[Math.min(PET_TIER_UPKEEP.length - 1, Math.max(1, tier))];
  return PET_UPKEEP_BASE * Math.pow(lv, 1.15) * tierMult * (1 + (gen - 1) * 0.30);
}
export function petUpkeepTotalPerSec() {
  let sum = 0;
  for (const id of activePetIds()) { const p = S.pets[id]; if (p) sum += petUpkeepPerSec(p, id); }
  return sum;
}

// v4.6.42 用户反馈「饿了才吃」：粮食只在进食窗口消耗——只统计果腹度低于果腹线的出战异兽。
// pt:upkeep 流改用本函数结算；果腹线以上不消耗粮食（卡面 idle 不再显示状态词，v3.13.1）。
export function petEatingUpkeepPerSec() {
  // v4.6.45「一口吃饱」：进食改为离散事件（gainPetExp 内一次扣清粮食），不再有连续进食维持——
  //   恒 0；pt:upkeep 流保持接线（扣 0 = 不动账），卡面不再展示按秒进食费率。
  return 0;
}
export function petStarving() {
  // v4.6.53：休战判定人口 = 出战者 + 在册常驻型（petFedIds）——常驻型也等饭吃
  return _petsStarving(S.petFood, petFedIds(S).length); // v4.6.28：维持改耗粮食（乐园购买）；与 economy.js 真实乘数共用同一判定
}

// v4.6.53 异兽双型：该异兽当前是否「服役」——常驻型在册即服役，出战型需出战。
//   卡面的经验条/升级按钮/果腹条以服役为准（服役 ∧ 未休战 → 可攒经验可升级）。
export function petInService(id) {
  const p = S.pets[id];
  if (!p) return false;
  return petKindOf(id, p) === 'resident' ? true : S.activePets.includes(id);
}

// v3.12.13 反馈#168：异兽链式解锁——深渊龙需前置全部购买，深潜者需深渊龙已购。
// 未解锁的异兽在商店显示为「???」占位，且不可购买（仅影响可见性，不动购买/升级逻辑）。
export function isUnlocked(petDef) {
  if (!petDef) return true;
  if (petDef.hidden && typeof petDef.cond === 'function' && !petDef.cond(S)) return false;
  for (const r of (petDef.req || [])) if (!S.pets[r]) return false;
  return true;
}

export function buyPet(petDef) {
  if (!accessCheck('pets.buy', S).ok) return false; // v2.3.0：PT 未解锁时直调也被拦
  if (!isUnlocked(petDef)) return false; // 未解锁不可购买
  // v5.1.12：已拥有的异兽不再售卖（下方赋值为整条记录覆写，重复购买会把等级/经验冲回 1 级）。
  //   渲染侧 buyable 已过滤在册异兽，此处补函数内守卫，防直调 / 连点绕过。
  if (S.pets && S.pets[petDef.id]) return false;
  if ((S.pt || 0) < petDef.price) return false;
  S.pt -= petDef.price;
  spendRes('pt', petDef.price); buyRes('pt');
  S.pets[petDef.id] = { icon: petDef.icon, name: petDef.name, level: 1, exp: 0, gen: 1, tier: petDef.tier || 1, hunger: HUNGER_MAX, starveSec: 0, quest: { total: petQuestCount(), done: 0, need: 0, prog: 0 } }; // v4.6.30：新伙计吃饱上线
  // v4.6.53：常驻型不占出战位（不可出战）——买入即在册生效，直接开始吃粮长经验
  if (petKindOf(petDef.id) !== 'resident' && S.activePets.length < 3) S.activePets.push(petDef.id);
  S.petFood = Math.min(petFoodCap(), (S.petFood || 0) + 100); // v4.6.28：新伙计附赠口粮（v4.6.29 起受粮仓容量限制）
  return true;
}

// v4.6.28 乐园：粮食整包购买（1 粮食 = 1 PT，经济中性替代旧的持续扣 PT 维持）。
// v4.6.29：入库受「粮食仓」容量限制，满仓买不进（先升级仓库）。
export function petSilo() {
  if (!S.petSilo || typeof S.petSilo !== 'object') S.petSilo = { foodLv: 0, snackLv: 0 }; // 旧档兜底
  if (S.petSilo.foodLv == null) S.petSilo.foodLv = 0;
  if (S.petSilo.snackLv == null) S.petSilo.snackLv = 0;
  return S.petSilo;
}
export function petFoodCap() { return petSiloFoodCap(petSilo().foodLv); }
export function petSnackCap() { return petSiloSnackCap(petSilo().snackLv); }

export function buyFoodPack() {
  // v4.6.32 反馈②：口粮分三档后，旧接口 = 买「干粮袋」
  return buyFoodGoods('dry');
}
// v4.6.32 反馈②：按档买粮（干粮袋 / 鲜肉箱 / 秘酿桶），同入粮仓、受仓容截断
export function buyFoodGoods(goodsId) {
  const g = PET_FOOD_GOODS.find(x => x.id === goodsId) || PET_FOOD_GOODS[0];
  if (!petGoodsUnlocked(S, g.id)) return false; // v4.8.9：分档解锁（先买够前者）
  if ((S.pt || 0) < g.price) return false;
  if ((S.petFood || 0) >= petFoodCap()) return false; // 粮仓已满
  S.pt -= g.price;
  spendRes('pt', g.price); buyRes('pt');
  S.petFood = Math.min(petFoodCap(), (S.petFood || 0) + g.per);
  S._petActs = S._petActs || { feed: 0, food: 0, care: 0 };
  S._petActs.food += 1; // v4.6.32 反馈④：囤粮任务口径
  S._petBuys = S._petBuys || {};
  S._petBuys[g.id] = (S._petBuys[g.id] || 0) + 1; // v4.8.9：分档解锁计数
  // v4.6.31 反馈②：返回 {ok, food, cap, price} 供 AI 日志使用（truthy 兼容旧布尔调用）
  return { ok: true, food: S.petFood, cap: petFoodCap(), price: g.price, name: g.name, per: g.per };
}

// v4.6.29 通用零食：买入「零食仓」（便宜效果差），在异兽卡上点「投喂」才消耗 1 份 → 该异兽 +exp。
// v4.6.46 用户反馈：零食仓专用/通用合并计数——总库存 = 通用零食 + 各专用货架之和，共用一个零食仓容量
export function snackTotalStock() {
  const spec = Object.values(S.petSnackSpecial || {}).reduce((a, b) => a + (b || 0), 0);
  return Math.floor(S.petSnack || 0) + spec;
}
export function buySnack() {
  if ((S.pt || 0) < PET_SNACK.price) return false;
  if (snackTotalStock() >= petSnackCap()) return false; // 零食仓已满（专用+通用合并计数，v4.6.46）
  S.pt -= PET_SNACK.price;
  spendRes('pt', PET_SNACK.price); buyRes('pt');
  S.petSnack = Math.min(petSnackCap(), (S.petSnack || 0) + 1);
  S._petBuys = S._petBuys || {};
  S._petBuys.snack = (S._petBuys.snack || 0) + 1; // v4.8.9：买够通用零食后解锁专用
  return true;
}

// v4.6.38 反馈（m09922）：零食消费唯一入口——异兽卡上的「投喂」按钮。
// v5.2.1 定稿：投喂×5 的三条件见 petFeedBatch；不满足时一律「投喂」（1 份/次），
//   不再出现灰掉的批量按钮。两种投喂都先消耗该异兽的专属零食。
export function petFeedBatch(p, id) {
  // 三个条件同时满足才给「投喂×5」：① Lv>=5；② 专属零食存量 >=5；
  // ③ 当前隐藏任务剩余需求 >=5。任一不满足就是单份「投喂」。
  if (!p || (Number(p.level) || 0) < 5) return 1;
  const spec = Math.floor((id && S.petSnackSpecial && S.petSnackSpecial[id]) || 0);
  if (spec < 5) return 1;
  const q = p.quest;
  const remain = q && Number.isFinite(q.need) && q.need > 0
    ? q.need - (Number(q.prog) || 0) : 0;
  return remain >= 5 ? 5 : 1;
}

// 先吃该异兽的专用零食（+240，效果好），没有再用通用零食（+60，效果平平）；都没有则失败。
// 每次成功投喂 _petActs.feed +1（加餐时光任务口径）。
export function feedPet(id, count = 1) {
  const n = Math.max(1, Math.floor(Number(count) || 1));
  let last = false;
  let fed = 0;
  for (let i = 0; i < n; i++) {
    last = feedPetOnce(id);
    if (!last) break;
    fed++;
  }
  if (!fed) return false;
  return { ...last, count: fed };
}

function feedPetOnce(id) {
  const p = S.pets[id];
  if (!p || p.level >= 100) return false;
  // v4.8.12 反馈②：本级经验已满时不可投喂——先点「升级」再喂，避免零食白费；
  //   隐藏任务激活时经验已冻结（< 升级线），投喂只推进任务，不受此限。
  if (!petQuestActive(p) && (p.exp || 0) >= petExpNeed(p.level)) return false;
  S.petSnackSpecial = S.petSnackSpecial || {};
  let kind = '';
  let exp = 0;
  if ((S.petSnackSpecial[id] || 0) > 0) {
    S.petSnackSpecial[id]--;
    kind = 'special';
    exp = PET_SNACK_SPECIAL_EXP;
  } else if ((S.petSnack || 0) >= 1) {
    S.petSnack--;
    kind = 'generic';
    // v4.8.12 反馈③：斋堂食客出战时，通用零食经验翻倍
    exp = PET_SNACK.exp * petGenericSnackExpMult(S);
  } else {
    return false; // 零食仓（专用/通用）都没有存货
  }
  S._petActs = S._petActs || { feed: 0, food: 0, care: 0 };
  S._petActs.feed += 1; // 投喂任务口径
  const q = ensurePetQuest(p);
  // 隐藏任务激活：投喂不涨经验，只推进任务——专用固定 2 点；
  //   v4.8.9 反馈①：通用零食按「专用零食价格」换算进度（2×32/(60×tier)），
  //   高星异兽的专用零食价值因此立起来。
  if (petQuestActive(p)) {
    const pts = kind === 'special'
      ? PET_QUEST.specialPoints
      : Math.round(PET_QUEST.specialPoints * (PET_SNACK.price / snackSpecialPrice(petTierOf(id, p))) * 100) / 100;
    q.prog += pts;
    let done = false;
    if (q.prog >= q.need) {
      q.done = Math.min(q.total, q.done + 1);
      q.need = 0;
      q.prog = 0;
      done = true;
    }
    flushHiddenPets();
    return { ok: true, kind, exp: 0, quest: true, done };
  }
  p.exp = Math.min(petExpNeed(p.level), (p.exp || 0) + exp);
  flushHiddenPets();
  return { ok: true, kind, exp };
}

// v4.6.29 专用零食：效果好且贵——m09922 后改为买入「零食仓·专用货架」（按宠物类型分格），
// 在该异兽卡上点「投喂」才消耗（feedPet 先吃专用）；价格按档位 60×tier。
// v5.3.1：下一只解锁后本档一次买 5 份；买不起 5 份/仓容不够时自动退回单份。
export function snackSpecialBuyPlan(id, st = S) {
  const p = st.pets && st.pets[id];
  if (!p || p.level >= 100) return null;
  const unit = snackSpecialPrice(petTierOf(id, p));
  const full = petSpecialBatch(st, id);
  const room = petSnackCap() - snackTotalStock();
  const n = (full > 1 && ((Number(st.pt) || 0) < unit * full || room < full)) ? 1 : full;
  return { n, unit, cost: unit * n, exp: PET_SNACK_SPECIAL_EXP * n, room, ok: room >= n && (Number(st.pt) || 0) >= unit * n };
}

export function buySnackSpecial(id) {
  const p = S.pets[id];
  if (!p || p.level >= 100) return false;
  if (!petGoodsUnlocked(S, 'special')) return false; // v4.8.9：先买够通用零食
  if (!petSpecialUnlocked(S, id)) return false;      // v4.8.12：专用货架逐只解锁
  const plan = snackSpecialBuyPlan(id);
  if (!plan || !plan.ok) return false;
  S.pt -= plan.cost;
  spendRes('pt', plan.cost); buyRes('pt');
  S.petSnackSpecial = S.petSnackSpecial || {};
  S.petSnackSpecial[id] = (S.petSnackSpecial[id] || 0) + plan.n;
  S._petBuys = S._petBuys || {};
  S._petBuys['sp_' + id] = (S._petBuys['sp_' + id] || 0) + plan.n; // v4.8.12：解锁下一只的专用货架（×5 一次补齐）
  return true;
}

// v4.6.29 仓库升级：消耗 PT 扩容（粮食/零食仓各自独立，每级容量 ×2）。
export function upgradeSilo(kind) {
  const silo = petSilo();
  const lvKey = kind === 'food' ? 'foodLv' : 'snackLv';
  const cost = kind === 'food' ? siloFoodCost(silo.foodLv) : siloSnackCost(silo.snackLv);
  if ((S.pt || 0) < cost) return false;
  S.pt -= cost;
  spendRes('pt', cost); buyRes('pt');
  silo[lvKey]++;
  return true;
}

export function togglePetActive(id) {
  if (petKindOf(id, S.pets[id]) === 'resident') return false; // v4.6.53：常驻型不可出战
  const idx = S.activePets.indexOf(id);
  if (idx >= 0) {
    S.activePets.splice(idx, 1);
  } else {
    if (S.activePets.length >= 3) return false;
    S.activePets.push(id);
  }
  return true;
}

export function fusePets(aId, bId) {
  const a = S.pets[aId], b = S.pets[bId];
  if (!a || !b) return null;
  if (a.level < 50 || b.level < 50) return null;
  if (aId === bId) return null;
  const keys = ['global', 'click', 'exp', 'offline', 'event']; // v4.6.49：融合混入经验（旧融合宠缺 mixed.exp 按 1 处理、卡面自动隐藏）
  const mixed = {};
  for (const k of keys) {
    const va = petBaseMult(aId, k) - 1;
    const vb = petBaseMult(bId, k) - 1;
    mixed[k] = 1 + (va + vb) * 0.5 * (1 + 0.3 * Math.random());
  }
  const newId = 'fused_' + Date.now();
  const gen = Math.max(a.gen, b.gen) + 1;
  const names = ['星噬', '暗裔', '深渊眷属', '虚空织者', '苍穹守望', '碧潭行者', '饕餮', '福瑞', '外神之影', '不可名状'];
  S.pets[newId] = {
    icon: '✨', name: names[Math.floor(Math.random() * names.length)] + ` G${gen}`,
    level: 1, exp: 0, gen, tier: 6, mixed, fused: true, parentA: aId, parentB: bId,
    quest: { total: petQuestCount(), done: 0, need: 0, prog: 0 }
  };
  delete S.pets[aId]; delete S.pets[bId];
  S.activePets = S.activePets.filter(x => x !== aId && x !== bId);
  if (S.activePets.length < 3) S.activePets.push(newId);
  S.fusesDone++;
  return S.pets[newId];
}

// v3.3.9 反馈③：异兽升级条件改为「陪伴时间」——每级需累积固定时长，购买/升级后必从头计时，
// 杜绝「高产出下买入即满经验、立即可升」。
// v3.4.1 反馈③：口径由「秒级」抬到「小时级」且逐级更陡——1 级 1 小时，之后每级 ×1.12（复利）：
// Lv.1 1.0h / Lv.5 1.6h / Lv.10 2.8h / Lv.20 8.6h / Lv.30 27h / Lv.40 83h，越练越慢
export function petLevelSeconds(level) {
  return Math.round(3600 * Math.pow(1.12, Math.max(1, level) - 1));
}

// v3.4.1 反馈③：时长可读化（小时级后不再显示「升级 3612s」）
export function fmtPetDur(sec) {
  sec = Math.max(0, Math.ceil(sec));
  if (sec >= 3600) {
    const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    return m > 0 && h < 100 ? `${h}h ${m}m` : `${h}h`;
  }
  if (sec >= 60) {
    const m = Math.floor(sec / 60), s2 = sec % 60;
    return s2 > 0 && m < 10 ? `${m}m ${s2}s` : `${m}m`;
  }
  return `${sec}s`;
}
export function petXpPerSec(level) {
  return petExpNeed(level) / petLevelSeconds(level);
}
export function petXpRemainSec(p) {
  if (!p || p.level >= 100) return 0;
  const rate = petXpPerSec(p.level);
  return Math.max(0, Math.ceil((petExpNeed(p.level) - p.exp) / Math.max(rate, 1e-9)));
}

// v3.3.9 反馈⑥：卡面展示异兽当前实际加成（等级/世代/里程碑/永恒宠物乘区都算进去）
const PET_EFFECT_KEYS = [['global', '全局'], ['click', '点击'], ['exp', '经验'], ['offline', '离线'], ['event', '事件']]; // v4.6.49：+经验（窥视者）；离线键保留给 logic_dove/融合宠
export function petEffectText(id, p) {
  if (!p) return '';
  const isRes = petKindOf(id, p) === 'resident'; // v4.6.53：常驻型单行「常驻 X +a%」（满额），不显示出战轨
  const parts = [];
  for (const [k, label] of PET_EFFECT_KEYS) {
    const shareBase = p.mixed ? (p.mixed[k] || 1) : petBaseMult(id, k);
    // v3.13.0 单轨：常驻型显「常驻 X +a%」；出战型不再标「出战」——出战态由卡面滑块表达
    if (shareBase <= 1.0001) continue;
    const levelMult = 1 + p.level * 0.02;
    const mileMult = petLevelMilestoneMult(p.level); // v3.7.0：与真实产出共用 data 层常量
    const genMult = 1 + (p.gen - 1) * 0.5 * (1 + elv('fuse') * 0.1);
    const petElv = 1 + elv('pet') * 0.08;
    const total = shareBase * levelMult * genMult * mileMult * petElv;
    parts.push(`${isRes ? '常驻 ' : ''}${label} +${Math.round((total - 1) * 100)}%`);
  }
  if (!parts.length) {
    const def = petTable().find(x => x.id === id);
    return def ? def.desc : '无加成';
  }
  return parts.join(' · ');
}

let _gridSig = '';
let _floatHtml = '';
const _petEls = new Map(); // id -> card el（原地刷新用）

function petCardHtml(id, p, actives, starving) {
  // v4.6.53 异兽双型：常驻型卡面在册即服役——无休战行、果腹条常驻显示（v3.13.1：Lv 行常驻标已撤）
  const isRes = petKindOf(id, p) === 'resident';
  const isActive = !isRes && actives.includes(id);
  const inSvc = isRes || isActive; // 服役（吃饭/长经验/果腹条）：常驻型在册即服役，出战型需出战
  const def = petTable().find(x => x.id === id);
  const genTag = p.gen > 1 ? `<div class="gen">G${p.gen}</div>` : '';
  // v5.0 反馈：卡面高度固定——状态行/果腹条/按钮区常驻占位，避免出现进度条或按钮时卡片高度跳动。
  // v5.0 反馈：出战滑块并入等级行右侧（不再单占一行，压缩卡面高度）——整卡点击不再切换出战，
  //   避免与投喂/升级误触；等级行与效果行也不标注「出战」字样。常驻型不可出战，右侧只留断粮提示。
  const lvText = `Lv.${p.level}${isActive && starving ? ' · <span style="color:var(--warn)">💤 休战中</span>' : ''}`;
  const lvRight = isRes
    ? (starving ? '<span style="position:absolute;right:0;top:50%;transform:translateY(-50%);font-size:10px;color:var(--red,#f85149)">断粮</span>' : '')
    : `<span style="position:absolute;right:0;top:50%;transform:translateY(-50%);display:inline-flex">${switchHtml({ on: isActive, attrs: `data-pet-active-toggle="${id}"`, title: isActive ? '出战：开' : '出战：关', aria: '出战开关' })}</span>`;
  // 等级文字居中；出战滑块绝对定位到行右端，不参与居中计算，避免把等级挤偏
  const lvRow = `<div class="lv" style="position:relative;display:flex;align-items:center;justify-content:center;min-height:16px;line-height:16px;text-align:center"><span>${lvText}</span>${lvRight}</div>`;
  // v4.6.30 反馈②：卡面双进度条——经验条（粉）+ 粮食条（绿，全局粮仓水位），百分比写进条内；
  //   不再显示「果腹度」文字行（饥饿状态由粮食条颜色表达：<30% 黄=饿肚子风险，0% 红=濒死）
  // v4.6.32 反馈①：卡面粮食条改显示「果腹度」（这只异兽自己的饥饿值），不再显示全仓水位——
  //   粮仓水位在粮仓分区有专门的大条；条色：≥60 绿（果腹）、<60 黄（饿肚子减速）、濒死红。
  const hunger = p.hunger == null ? HUNGER_MAX : p.hunger;
  const hgPct = Math.min(100, Math.floor(hunger / HUNGER_MAX * 100));
  const xpNeed = petExpNeed(p.level);
  const questOn = petQuestActive(p); // 隐藏任务：进度条转「？？？」，经验冻结
  const xpReady = inSvc && !starving && !questOn && p.level < 100 && p.exp >= xpNeed; // v4.6.53：常驻型不看出战位
  const xpTitle = p.level >= 100 ? '已满级'
    : questOn ? petQuestHint(id, p.name)
    : `经验 ${Math.floor(Math.min(p.exp, xpNeed))} / ${Math.floor(xpNeed)} · 还需陪伴 ${fmtPetDur(petXpRemainSec(p))}${xpReady ? ` · 点击「升级」消耗 ${fmt(petPtNeed(p.level, petTierOf(id, p)))} PT` : ''}`;
  const upBtn = xpReady
    ? `<button class="btn pet-up-btn${(S.pt || 0) >= petPtNeed(p.level, petTierOf(id, p)) ? '' : ' disabled'}" data-pet-up="${id}" style="flex:1;padding:3px 6px;font-size:11px">升级 -${fmt(petPtNeed(p.level, petTierOf(id, p)))} PT</button>`
    : '';
  // v4.6.38 反馈（m09922）：零食消费唯一入口——卡面「投喂」按钮（先吃专用后通用）
  // v4.6.39 反馈（m10193）：按钮不显示存量细节——优先级（专用→通用）与库存细节进悬浮说明即可
  const specN = (S.petSnackSpecial && S.petSnackSpecial[id]) || 0;
  const genN = S.petSnack || 0;
  const feedStock = specN + genN;
  const batch = petFeedBatch(p, id);
  // v4.8.12 反馈②：本级经验已满（未升级）时不可投喂——按钮灰显并说明原因
  const expFull = !questOn && p.level < 100 && p.exp >= xpNeed;
  const feedBlocked = expFull || feedStock < batch;
  // 隐藏任务期间不承诺经验收益（投喂只推进任务），避免悬浮说明与结算不符
  const feedTitle = expFull
    ? '经验已满——先点「升级」再投喂'
    : feedStock >= batch
    ? (questOn ? `投喂该异兽：一次消耗 ${batch} 份零食` : `投喂该异兽：一次消耗 ${batch} 份零食——先吃它的心头好（专用 +${PET_SNACK_SPECIAL_EXP} 经验），再吃通用零食（+${PET_SNACK.exp * petGenericSnackExpMult(S)} 经验）`)
    : `投喂该异兽：一次消耗 ${batch} 份零食。库存不足（${feedStock}/${batch}），先去乐园购买`;
  // v5.0 反馈：可升级时经验已满、投喂本就不可用——隐藏投喂按钮，让「升级」独占整行，避免两按钮挤压导致文字溢出卡边。
  const feedLabel = batch > 1 ? `🍽️ 投喂×${batch}` : '🍽️ 投喂';
  const feedBtn = p.level >= 100 || xpReady ? '' : `<button class="btn pet-feed-btn${feedBlocked ? ' disabled' : ''}" data-pet-feed="${id}" data-pet-feed-count="${batch}"${feedBlocked ? ' disabled' : ''} style="flex:1;padding:3px 6px;font-size:11px" title="${feedTitle}">${feedLabel}</button>`;
  const xpPct = Math.min(100, Math.floor(p.exp / xpNeed * 100));
  const xpBar = questOn
    ? `<div class="pet-xp quest" data-pet-xp="${id}" data-tip="${petQuestHint(id, p.name)}"><span>？？？</span></div>`
    : `<div class="pet-xp" data-pet-xp="${id}" title="${xpTitle}"><div style="width:${xpPct}%"></div><span>经验 ${xpPct}%</span></div>`;
  const foodNow = Math.floor(S.petFood || 0);
  const foodCapNow = petFoodCap();
  const hgCls = hgPct >= Math.floor(HUNGER_SLOW_BELOW / HUNGER_MAX * 100) ? 'food' : 'food low';
  const foodTitle = `果腹度 ${Math.floor(hunger)}/${HUNGER_MAX}（${hgPct}%）——果腹以上正常经验，饿肚子经验 ×${HUNGER_SLOW_MULT}，归零后 ${STARVE_DEATH_SEC} 游戏秒不吃就饿死。粮仓 ${foodNow}/${foodCapNow}${inSvc ? '（与全体进食异兽共享）' : '（未出战不消耗）'}`;
  // v5.0 反馈：未服役不再渲染隐形空条——占一行空白很丑，卡片按内容自然缩短
  const foodBar = inSvc
    ? `<div class="pet-bar ${hgCls}" data-food-bar="${id}" title="${foodTitle}"><div style="width:${hgPct}%"></div><span>果腹 ${hgPct}%</span></div>`
    : '';
  return `<div class="pet-card${isActive ? ' on' : ''}${starving && (isActive || isRes) ? ' starving' : ''}" data-pet-card="${id}">${genTag}
      <div class="icon">${def ? def.icon : p.icon}</div>
      <div class="n">${p.name}</div>
      ${lvRow}
      <div class="pet-fx" title="当前加成">${petEffectText(id, p)}</div>
      ${foodBar}
      ${xpBar}
      ${upBtn || feedBtn ? `<div style="display:flex;gap:6px;height:24px;margin-top:4px">${upBtn}${feedBtn}</div>` : ''}</div>`;
}

// 结构未变时只做原地数值刷新（经验条/倒计时/按钮灰态）——原实现每帧因经验条宽度变化整面重建，
// 升级按钮被反复销毁重建，视觉上一直闪
function refreshPetGridLive(container) {
  const actives = activePetIds();
  const starving = petStarving();
  // v4.6.43 用户反馈「计数不生效」：粮仓/乐园标题计数要跟随存量实时刷新
  //   （否则自动买粮/AI 补粮后标题停在旧值，直到切页才更新）。
  const foodNow = Math.floor(S.petFood || 0);
  const foodCapNow = petFoodCap();
  const snackNow = Math.floor(S.petSnack || 0);
  const snackCapNow = petSnackCap();
  const specTotalNow = Object.values(S.petSnackSpecial || {}).reduce((a, b) => a + (b || 0), 0);
  const foodHead = container.querySelector('[data-pets-food-head]');
  if (foodHead) {
    foodHead.textContent = `粮仓 · 口粮 ${foodNow}/${foodCapNow}`; // v4.8.11：与首渲同格式，购买后不再变回括号
    foodHead.style.color = starving ? 'var(--red,#f85149)' : 'var(--green)';
    const bar = container.querySelector('[data-pets-food-bar] > div');
    if (bar) bar.style.width = `${Math.min(100, Math.floor(foodNow / Math.max(1, foodCapNow) * 100))}%`;
    const barWrap = container.querySelector('[data-pets-food-bar]');
    if (barWrap) barWrap.classList.toggle('low', foodNow / Math.max(1, foodCapNow) < 0.3);
  }
  const snackHead = container.querySelector('[data-pets-snack-head]');
  if (snackHead) snackHead.textContent = `乐园 · 零食 ${snackNow + specTotalNow}/${snackCapNow}`; // v4.6.46 合并计数；v4.8.11 与首渲同格式
  for (const [id, el] of _petEls) {
    const p = S.pets[id];
    if (!p || !el.isConnected) continue;
    const xpNeed = petExpNeed(p.level);
    const questOn = petQuestActive(p);
    // 隐藏任务期间进度条固定「？？？」——原地刷新不能把真实百分比写回去
    if (!questOn) {
      const fill = el.querySelector('.pet-xp > div');
      const pct = Math.min(100, Math.floor(p.exp / xpNeed * 100));
      if (fill) fill.style.width = `${pct}%`;
      const xpSpan = el.querySelector('.pet-xp > span');
      if (xpSpan) xpSpan.textContent = `经验 ${pct}%`;
    }
    // v4.6.31 反馈①：升级按钮随 xpReady 显隐（「可升级/升级 Xs」文字行已删，进度满即出按钮）
    // v4.6.53：显隐按「服役」口径——常驻型在册即可升级（不出战也行），出战型需出战
    const inSvc = petInService(id);
    const upBtn = el.querySelector('.pet-up-btn');
    const wantBtn = inSvc && !starving && !questOn && p.level < 100 && p.exp >= xpNeed;
    if (upBtn && !wantBtn) upBtn.remove();
    // v4.6.31 反馈①：宠物卡不再有「可升级 / 升级 Xs」文字行（信息并入进度条 title）
    // v4.6.32 反馈①：卡面粮食条 = 这只异兽的果腹度（不再读全仓水位）
    if (inSvc) {
      const hg = p.hunger == null ? HUNGER_MAX : p.hunger;
      const hgPct = Math.min(100, Math.floor(hg / HUNGER_MAX * 100));
      const fBar = el.querySelector(`[data-food-bar="${id}"]`);
      if (fBar) {
        const fFill = fBar.querySelector('div');
        const fSpan = fBar.querySelector('span');
        if (fFill) fFill.style.width = `${hgPct}%`;
        fBar.classList.toggle('low', hg < HUNGER_SLOW_BELOW);
        if (fSpan) fSpan.textContent = `果腹 ${hgPct}%`;
      }
    }
    const btn = el.querySelector('[data-pet-up]');
    if (btn) {
      const can = petInService(id) && !starving && !petQuestActive(p) && (S.pt || 0) >= petPtNeed(p.level, petTierOf(id, p)) && p.exp >= xpNeed; // v4.6.53：服役口径
      btn.classList.toggle('disabled', !can);
      btn.disabled = !can;
    }
    // v4.6.38：投喂按钮原地刷新灰态（零食是手动消耗，数量只在购买/投喂时变）
    const fBtn = el.querySelector('[data-pet-feed]');
    if (fBtn && p.level < 100) {
      const specN = (S.petSnackSpecial && S.petSnackSpecial[id]) || 0;
      const genN = S.petSnack || 0;
      const stock = specN + genN;
      const batch = petFeedBatch(p, id);
      // v4.8.12 反馈②：经验已满（未升级）同样灰显，避免原地刷新把按钮重新点亮
      const expFull = !questOn && p.exp >= xpNeed;
      const blocked = stock < batch || expFull;
      if (fBtn.dataset.petFeedCount !== String(batch)) {
        fBtn.dataset.petFeedCount = String(batch);
        fBtn.textContent = batch > 1 ? `🍽️ 投喂×${batch}` : '🍽️ 投喂';
      }
      fBtn.classList.toggle('disabled', blocked);
      fBtn.disabled = blocked;
      if (expFull) fBtn.title = '经验已满——先点「升级」再投喂';
      else if (stock < batch) fBtn.title = `一次需 ${batch} 份零食，当前库存不足（${stock}/${batch}）`;
    }
  }
  refreshShapeHunger(container);
}

function refreshShapeHunger(container) {
  const recs = ensureShapes(S);
  container.querySelectorAll('[data-shape-hunger]').forEach(bar => {
    const org = bar.dataset.shapeHunger;
    const rec = recs[org];
    const hunger = rec && rec.hunger != null ? rec.hunger : HUNGER_MAX;
    const pct = Math.min(100, Math.floor(hunger / HUNGER_MAX * 100));
    const fill = bar.querySelector('div');
    if (fill) fill.style.width = `${pct}%`;
    const span = bar.querySelector('span');
    if (span) span.textContent = `果腹 ${pct}%`;
    bar.classList.toggle('low', hunger < HUNGER_SLOW_BELOW);
  });
}

export function renderPetGrid(container) {
  if (!container) return;
  const ownedShapes = ownedShapeDefs(S);
  const shapeRecs = ensureShapes(S);
  const shapeCards = ownedShapes.map(def => shapeCardHtml(def, shapeRecs[def.org])).join('');
  // v4.1.0：异形例外——组织玩家（首组织解锁但未走异兽 PT 锚点）只开异形分区，此处渲染引导行而非整卡
  if (!petsModuleUnlocked(S)) {
    const hint = `<div style="grid-column:1/-1;font-size:12px;color:var(--text-3);padding:6px 2px">异兽商店尚未开启（需异兽 PT 锚点解锁）。</div>`;
    const html = hint + shapeCards;
    if (container.innerHTML !== html) container.innerHTML = html;
    refreshShapeHunger(container);
    _gridSig = '';
    return;
  }
  flushHiddenPets();
  const actives = activePetIds();
  const starving = petStarving(); // v3.2.3 反馈⑥：休战状态在卡片/浮标可见（异兽「回家」）
  const ptOn = S.ptDistillOn === true;
  const autoHatch = S.ptAutoHatch === true;
  const hatchLv = S.ptHatchLv || 1;
  const ownedIds = Object.keys(S.pets);
  const buyable = petTable().filter(p => !ownedIds.includes(p.id) && !(p.hidden && !isUnlocked(p)));
  const ptFull = (S.pt || 0) >= ptCap() - 1e-9; // v3.3.9 反馈⑦：满仓停产提示（开关保持开启）

  // v3.3.9 反馈③⑥：结构签名——只在「等级/出战/可升级/孵化开关/可购买品种/休战」变化时重建，
  // 经验条与倒计时走原地刷新（杜绝按钮闪烁）
  const sig = [
    actives.length, starving ? 1 : 0,
    `sh:${ownedShapes.map(def => {
      const rec = shapeRecs[def.org];
      return `${def.org}:${rec ? (rec.dormant ? 'd' : 'a') : '-'}`;
    }).join(',')}`,
    ...ownedIds.map(id => {
      const p = S.pets[id];
      // v4.6.53：结构签名按「服役」口径（常驻型在册即服役，经验满也出升级按钮）
      const svc = petInService(id);
      const questOn = petQuestActive(p);
      const xpReady = svc && !starving && !questOn && p.level < 100 && p.exp >= petExpNeed(p.level);
      return `${id}:${p.level}:${p.gen}:${svc ? 1 : 0}:${xpReady ? 1 : 0}:${questOn ? 1 : 0}`;
    }),
    `b:${buyable.map(p => p.id).join(',')}`,
    `u:${buyable.map(p => isUnlocked(p) ? 1 : 0).join(',')}`, // v3.12.13 #168：解锁态变化需重建
    `h:${autoHatch ? 1 : 0}${ptOn ? 1 : 0}${hatchLv}${ptFull ? 'f' : ''}${S._hatchStalled ? 's' : ''}`, // v4.6.52：欠供标注需重建
  ].join('|');
  if (sig === _gridSig && container.childElementCount > 0) {
    refreshPetGridLive(container);
    return;
  }
  _gridSig = sig;

  let html = '';
  // v4.6.53：头部补常驻计数——常驻型不可出战、在册即全额生效（吃粮长经验），出战位只留给出战型
  const resCount = ownedIds.filter(id => petKindOf(id, S.pets[id]) === 'resident').length;
  html += `<div style="grid-column:1/-1;font-size:11px;color:var(--text-2);margin-bottom:4px">出战位 ${actives.length}/3${starving ? ' —— <b style="color:var(--bad)">粮食不足，全部休战中</b>' : ''}${resCount > 0 ? ` · <span style="color:var(--purple,#b18cff)">常驻 ${resCount}</span>` : ''}</div>`;
  for (const id of ownedIds) html += petCardHtml(id, S.pets[id], actives, starving);
  html += shapeCards;

  const hatchCfg = hatchCfgFor(S.chapter); // v5.2.0：与 pt:hatch 流同源
  const hatchBoost = converterThreadBoost('hatch');
  const hatchPtPerSec = (hatchCfg.epPerSec / Math.max(hatchCfg.epPerPt, 1)) * hatchLv * hatchBoost * flowMultiplier('pt', { S });
  const hatchEpPerSec = hatchCfg.epPerSec * hatchLv * hatchBoost;
  // v2.8.0 反馈③：未解锁时不再显示「孵化未解锁——到商店购买」提示（纯噪音，商店里自然看得到）
  // v3.12.17 用户反馈：PT 已满不在孵化条显示任何提示（先撤长文案，后连「· 已满」状态词一并去掉；语义见 title / 消耗明细）
  const hatchCtl = autoHatch
    ? `<span style="font-size:12px;color:var(--text-2)" title="消耗 ${perDay(hatchEpPerSec).toFixed(1)} EP/天（${fmt(hatchCfg.epPerPt)} EP/PT）">异兽孵化 ×${hatchLv}：<b style="color:var(--pink)">+${perDay(hatchPtPerSec).toFixed(1)} PT/天</b>${S._hatchStalled ? ' <b style="color:var(--warn)">· EP 不足，暂停</b>' : ''}</span>
      ${switchHtml({ on: ptOn, attrs: 'data-pt-distill-toggle="1" style="margin-left:auto"', label: ptOn ? '孵化开' : '孵化关', aria: '孵化开关' })}`
    : '';
  if (hatchCtl) html += `<div style="grid-column:1/-1;display:flex;align-items:center;gap:10px;margin:4px 0;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--bg-2,#141821)">${hatchCtl}</div>`;
  // v4.6.30：维持行文案删除（用户反馈）——饥饿警示并入乐园标题
  if (buyable.length > 0) {
    html += `<div style="grid-column:1/-1;font-size:12px;font-weight:700;color:var(--pink);letter-spacing:1px;margin:10px 0 4px;border-top:1px solid var(--border);padding-top:8px">异兽</div>`;
    for (const p of buyable) {
      if (!isUnlocked(p)) {
        // v3.12.13 #168：未解锁——名称与图标均显示为「???」，不可购买
        html += `<div class="pet-card cant" data-pet-locked="${p.id}">
          <div class="icon">???</div><div class="n">???</div>
          <div class="lv" style="color:var(--text-3)">未解锁</div>
          <div class="pet-fx">前置异兽集齐后解锁</div></div>`;
        continue;
      }
      const afford = (S.pt || 0) >= p.price;
      html += `<div class="pet-card${!afford ? ' cant' : ''}" data-pet-buy="${p.id}">
        <div class="icon">${p.icon}</div><div class="n">${p.name}</div>
        <div class="lv" style="color:var(--pink)">${p.price} PT</div>
        <div class="pet-fx">${p.desc}</div></div>`;
    }
  }
  // v4.6.28 乐园 → v4.6.29 双仓库存 → v4.6.30 反馈③：粮仓单开一类（粮食包 + 粮仓扩容），
  //   乐园只管零食（通用入仓投喂 / 风味零食买即投喂）；零食仓扩容也在乐园。
  if (Object.keys(S.pets || {}).length > 0) {
    const food = Math.floor(S.petFood || 0);
    const fCap = petFoodCap();
    const snackStock = snackTotalStock(); // v4.6.46：专用+通用合并
    const sCap = petSnackCap();
    const foodFull = food >= fCap;
    const snackFull = snackStock >= sCap;
    const snackAfford = (S.pt || 0) >= PET_SNACK.price && !snackFull;
    const silo = petSilo();
    const fCost = siloFoodCost(silo.foodLv);
    const sCost = siloSnackCost(silo.snackLv);
    // —— 粮仓（独立分类：粮食水位 + 三档口粮 + 扩容）—— v4.6.32 反馈②
    // v4.6.43 用户反馈：标题只保留「粮仓 · 口粮 X/Y」——水位条保留为纯图形（去掉条内文字），耗尽警示并入颜色（红）
    const foodPct = Math.min(100, Math.floor(food / Math.max(1, fCap) * 100));
    html += `<div style="grid-column:1/-1;font-size:12px;font-weight:700;color:${starving ? 'var(--red,#f85149)' : 'var(--green)'};letter-spacing:1px;margin:10px 0 4px;border-top:1px solid var(--border);padding-top:8px" data-pets-food-head>粮仓 · 口粮 ${food}/${fCap}</div>`;
    html += `<div class="pet-bar food${foodPct < 30 ? ' low' : ''}" data-pets-food-bar style="grid-column:1/-1" title="全体出战异兽共享粮仓；耗尽会掉饥饿，濒死倒计时归零即饿死"><div style="width:${foodPct}%"></div></div>`;
    for (const g of PET_FOOD_GOODS) {
      // v4.8.10 反馈②：解锁不展示——买够前者后下一档自动出现
      if (!petGoodsUnlocked(S, g.id)) continue;
      // v4.6.33 反馈②：库存已满（买了会溢出）或 PT 不足都灰显，点击不生效
      const afford = (S.pt || 0) >= g.price && !foodFull;
      const sfx = foodFull ? '粮仓已满' : `一次囤 ${g.per} 份`;
      html += `<div class="pet-card${afford ? '' : ' cant'}" data-pet-food-buy="${g.id}" title="${foodFull ? '粮仓已满——升级仓库后再囤' : `口粮补给：- ${g.price} PT，粮仓 +${g.per}`}">
      <div class="icon">${g.icon}</div><div class="n">${g.name} ×${g.per}</div>
      <div class="lv">-${g.price} PT</div>
      <div class="pet-fx">${sfx}</div></div>`;
    }
    // —— 乐园（零食）—— v4.6.38（m09922）：所有零食购买后入仓，投喂只在异兽卡上进行
    // v4.6.43 用户反馈：标题只保留「乐园 · 零食 X/Y」，去掉入仓提示语；
    //   计数覆盖通用+专用（专用 >0 时才追加「· 专用 N」，避免「买了专用零食计数不动」的错觉）
    html += `<div style="grid-column:1/-1;font-size:12px;font-weight:700;color:var(--purple);letter-spacing:1px;margin:10px 0 4px;border-top:1px solid var(--border);padding-top:8px" data-pets-snack-head>乐园 · 零食 ${snackStock}/${sCap}</div>`;
    html += `<div class="pet-card${snackAfford ? '' : ' cant'}" data-pet-snack-buy="1" title="${snackFull ? '零食仓已满——升级仓库后再囤' : '买入零食仓，到异兽卡上点「投喂」消耗'}">
      <span class="pet-stock-badge">${Math.floor(S.petSnack || 0)}</span>
      <div class="icon">🍪</div><div class="n">通用零食</div>
      <div class="lv">-${PET_SNACK.price} PT</div>
      <div class="pet-fx">${snackFull ? '零食仓已满' : `+${PET_SNACK.exp} 经验`}</div></div>`;
    if (petGoodsUnlocked(S, 'special')) {
      // v4.8.10 反馈②：专用零食解锁前不展示，买够通用零食后自动出现
      // v4.8.12 反馈①：专用货架逐只解锁——按档位先养低阶，才轮得到高阶
      // v4.8.14 用户反馈：专用零食按解锁链顺序排列（档位升序，同档按基础表顺序），不再跟随买入先后
      for (const id of petSpecialChain(S)) {
        if (!petSpecialUnlocked(S, id)) continue;
        const p = S.pets[id];
        const plan = snackSpecialBuyPlan(id);
        if (!plan) continue;
        // v5.3.1：下一只解锁后卡面直接写 ×5（价格 / 经验同步 ×5），买不起则退回单份口径
        // v4.6.31 反馈③：风味零食——不点名适合谁（「芝士块」而不是「庭鼠零食」），icon 给联想线索
        // v4.6.32 反馈③：描述走拟人短句（flavor）——不提是谁，但一看就知道是谁的心头好
        const tr = PET_TREATS[id] || { icon: p.icon, name: `${p.name}粮`, flavor: '总有一位会惦记的小食。' };
        const ownN = (S.petSnackSpecial && S.petSnackSpecial[id]) || 0;
        html += `<div class="pet-card${plan.ok ? '' : ' cant'}" data-pet-snack-special="${id}" title="${tr.flavor}（买入零食仓·专用货架${ownN > 0 ? `，存量 ${ownN}` : ''}，在该异兽卡上点「投喂」消耗 +${PET_SNACK_SPECIAL_EXP} 经验）">
        <span class="pet-stock-badge">${ownN}</span>
        <div class="icon">${tr.icon}</div><div class="n">${tr.name}${plan.n > 1 ? ` ×${plan.n}` : ''}</div>
        <div class="lv">-${plan.cost} PT</div>
        <div class="pet-fx">+${plan.exp} 经验</div></div>`;
      }
    }
    // —— 仓库（扩容）—— v4.6.39 反馈②（m10193）：粮仓/零食仓的库存升级单独分一类
    html += `<div style="grid-column:1/-1;font-size:12px;font-weight:700;color:var(--warn,#c8a24a);letter-spacing:1px;margin:10px 0 4px;border-top:1px solid var(--border);padding-top:8px">仓库</div>`;
    html += `<div class="pet-card${(S.pt || 0) >= fCost ? '' : ' cant'}" data-pet-silo-food="1" title="粮仓扩容：${fCap} → ${petSiloFoodCap(silo.foodLv + 1)}">
      <div class="icon">🧺</div><div class="n">粮仓扩容 Lv.${silo.foodLv + 1}</div>
      <div class="lv">-${fCost} PT</div>
      <div class="pet-fx">+${petSiloFoodCap(silo.foodLv + 1) - fCap} 容量</div></div>`;
    html += `<div class="pet-card${(S.pt || 0) >= sCost ? '' : ' cant'}" data-pet-silo-snack="1" title="零食仓扩容：${sCap} → ${petSiloSnackCap(silo.snackLv + 1)}">
      <div class="icon">🍬</div><div class="n">零食仓扩容 Lv.${silo.snackLv + 1}</div>
      <div class="lv">-${sCost} PT</div>
      <div class="pet-fx">+${petSiloSnackCap(silo.snackLv + 1) - sCap} 容量</div></div>`;
  }
  container.innerHTML = html;
  _petEls.clear();
  container.querySelectorAll('[data-pet-card]').forEach(el => _petEls.set(el.dataset.petCard, el));
  if (!container._ptDelegated) {
    container._ptDelegated = true;
    container.addEventListener('click', (ev) => {
      // v4.6.33 反馈②：灰显卡（.cant）一律不准购买——PT 不足 / 仓满会溢出 / 等级封顶等
      if (ev.target.closest && ev.target.closest('.pet-card.cant')) return;
      const up = ev.target.closest ? ev.target.closest('[data-pet-up]') : null;
      if (up) {
        ev.stopPropagation();
        const r = levelUpPet(up.dataset.petUp);
        if (!r.ok && r.reason !== '经验未满') console.debug('[pet] levelUp:', r.reason);
        _gridSig = ''; // 等级变化 → 允许重建
        renderPetGrid(container);
        const fel = document.getElementById('pet-float');
        if (fel) renderPetFloat(fel);
        return;
      }
      const tog = ev.target.closest ? ev.target.closest('[data-pt-distill-toggle]') : null;
      if (tog) {
        // v4.3.21 反馈⑤：快捷开关类操作全部静默（开关/下岗均不打日志）——下岗功能本身保留
        S.ptDistillOn = S.ptDistillOn === true ? false : true;
        if (S.ptDistillOn !== true) setConverterEnabled('hatch', false);
        save(S);
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      const buy = ev.target.closest ? ev.target.closest('[data-pet-buy]') : null;
      if (buy) {
        const p = petTable().find(x => x.id === buy.dataset.petBuy);
        if (p && buyPet(p)) {
          _gridSig = '';
          renderPetGrid(container);
          const fel = document.getElementById('pet-float');
          if (fel) renderPetFloat(fel);
        }
        return;
      }
      const foodBtn = ev.target.closest ? ev.target.closest('[data-pet-food-buy]') : null;
      if (foodBtn) {
        // v4.6.32 反馈②：data-pet-food-buy 现在携带档位 id（dry/meat/brew）
        buyFoodGoods(foodBtn.dataset.petFoodBuy || 'dry');
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      const snackBtn = ev.target.closest ? ev.target.closest('[data-pet-snack-buy]') : null;
      if (snackBtn) {
        buySnack();
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      // v4.6.38（m09922）：卡面「投喂」是零食消费唯一入口（先吃专用后通用）
      const feedPetBtn = ev.target.closest ? ev.target.closest('[data-pet-feed]') : null;
      if (feedPetBtn) {
        if (feedPetBtn.classList.contains('disabled')) return;
        feedPet(feedPetBtn.dataset.petFeed, Number(feedPetBtn.dataset.petFeedCount) || 1);
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      const specBtn = ev.target.closest ? ev.target.closest('[data-pet-snack-special]') : null;
      if (specBtn) {
        buySnackSpecial(specBtn.dataset.petSnackSpecial);
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      const siloFoodBtn = ev.target.closest ? ev.target.closest('[data-pet-silo-food]') : null;
      if (siloFoodBtn) {
        upgradeSilo('food');
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      const siloSnackBtn = ev.target.closest ? ev.target.closest('[data-pet-silo-snack]') : null;
      if (siloSnackBtn) {
        upgradeSilo('snack');
        _gridSig = '';
        renderPetGrid(container);
        return;
      }
      // v5.0：出战只认卡上的独立滑块——整卡点击不再切换，避免投喂/升级误触
      const actToggle = ev.target.closest ? ev.target.closest('[data-pet-active-toggle]') : null;
      if (actToggle) {
        ev.stopPropagation();
        togglePetActive(actToggle.dataset.petActiveToggle);
        _gridSig = '';
        renderPetGrid(container);
        const fel = document.getElementById('pet-float');
        if (fel) renderPetFloat(fel);
        return;
      }
      const card = ev.target.closest ? ev.target.closest('[data-pet-card]') : null;
      if (card) {
        const id = card.dataset.petCard;
        if (id === 'cat') {
          S._catClicks = (S._catClicks || 0) + 1;
          checkEasterEggs('pet_click', S);
        }
      }
    });
  }
}

export function renderPetFloat(container) {
  if (!container) return;
  // v4.8.7：恢复浮标点击互动——按异兽 spark 字符冒粒子，影猫额外计点击彩蛋
  if (!container._petFloatClick && container.addEventListener) {
    container._petFloatClick = true;
    container.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-pet-float]') : null;
      if (!btn) return;
      const id = btn.dataset.petFloat;
      const def = petTable().find(x => x.id === id);
      const spark = (def && def.spark) || '✦';
      const node = document.createElement('div');
      node.className = 'pet-spark';
      node.textContent = spark;
      node.style.left = `${ev.clientX}px`;
      node.style.top = `${ev.clientY}px`;
      document.body.appendChild(node);
      setTimeout(() => node.remove(), 850);
      if (id === 'cat') {
        S._catClicks = (S._catClicks || 0) + 1;
        checkEasterEggs('pet_click', S);
      }
    });
  }
  const ids = activePetIds();
  const starving = petStarving(); // v3.2.3 反馈⑥：PT 不足时浮标异兽灰显回家
  let html = '';
  if (ids.length > 0) {
    for (const id of ids) {
      const def = petTable().find(x => x.id === id);
      const p = S.pets[id];
      const mile = p.level >= 100 ? '神临' : p.level >= 80 ? '异化' : p.level >= 50 ? '觉醒' : p.level >= 25 ? '成长' : '幼体';
      const anim = def && def.anim ? def.anim : 'a';
      const icon = def ? def.icon : p.icon;
      const state = starving ? '休战中' : '同行中';
      const tip = `${p.name} Lv.${p.level} · ${mile}${starving ? ' · PT 不足，正在休战' : ''}`;
      // 与面板一致的小徽记：头像 + 同行状态，不再用霓虹圆环/轨道
      html += `<button class="pet-item pet-anim-${anim}${starving ? ' starving' : ''}" data-pet-anim="${anim}" data-pet-float="${id}" aria-label="${tip}" title="${tip}">
        <span class="pet-icon">${icon}</span>
        <span class="pet-meta"><b>${p.name}</b><small>${state} · Lv.${p.level}</small></span>
      </button>`;
    }
  }
  // v2.5.7 检查修复：相同内容不重建——否则每帧重设 innerHTML 会不断重启浮动动画
  if (html === _floatHtml) return;
  _floatHtml = html;
  container.innerHTML = html;
}

// v2.8.26：宠物商店 PT 可购判断每秒刷新（此前渲染时一次性——PT 花掉后卡仍亮）
// v3.3.7 反馈④：升级按钮灰态同步原地刷新（PT 变动不整面重建）
export function refreshPetsAffordability() {
  const cards = document.querySelectorAll('#pet-grid [data-pet-buy]');
  for (const card of cards) {
    const p = petTable().find(x => x.id === card.dataset.petBuy);
    if (!p) continue;
    card.classList.toggle('cant', (S.pt || 0) < p.price);
  }
  const upBtns = document.querySelectorAll('#pet-grid [data-pet-up]');
  for (const btn of upBtns) {
    const p = S.pets[btn.dataset.petUp];
    if (!p) continue;
    const can = (S.pt || 0) >= petPtNeed(p.level, petTierOf(btn.dataset.petUp, p)) && p.exp >= petExpNeed(p.level);
    btn.classList.toggle('disabled', !can);
    btn.disabled = !can;
  }
}

// v3.0.3 第四批③：异兽孵化升级成本——EP 指数曲线（参考其他升级项），消耗大幅增多
export function ptHatchUpgCost(lv) {
  // v5.0 反馈：购买价再降——首级 20 万→10 万（成长 2.3 不变）。
  return Math.ceil(100000 * Math.pow(2.3, lv - 1));
}
