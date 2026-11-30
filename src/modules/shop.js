// v1.3 模块 E：全列表「可购买置前（成本升序，??? 最后）+ 已升级折叠」分区规范
// 交互约束：容器级事件委托 + 购后原地更新（×N/成本/灰态），严禁整列表 DOM 重建
import { S, save } from '../state.js';
import { geomCostBase } from '../core/pricing.js'; // v4.6.2：价格公式收口到纯函数层
import { faithCap, religionUnlocked } from '../data/religions.js'; // v3.5.0 ②：FP 上限建筑（誓约圣龛）
import { UPGRADES } from '../data/upgrades.js';
import { OFF_UPGRADES } from '../data/offlineUpgrades.js';
import { CROSSROAD_BUILDINGS, buildingCost, buildingLevel, buildingMaxed, V21_BUILDINGS, v21Level, v21Maxed, unlockRpV21, unlockMilestoneV21, capOf, crossroadById, crossroadOwned } from '../data/buildings.js';
import { getBuildings, getTechs } from '../core/provider.js';
import { computeCps, costMult, globalMult, fmt, unitCost, bulkCostCalc, vehicleDmPerMin, vehicleEpPerDm, vehicleRateMult, probeFlowPerSec, CAP_EXPANSION_IDS, hasTech, v21BuildingCost, totalDrainPerSec, epStorageCap, epCapAfterBuy, rpCap, dmCap, ptCap, rpCapParts, ptCapParts, dmCapParts, staffOutputPerSec, staffSalaryPerSec, rpEffScale, prestigeBoost, spendRes, buyRes, rpDistillRate } from './economy.js'; // v2.8.30 ③：禁购检查 // v3.0.8：epCapAfterBuy 存储文案统一口径 // v3.0.9：线程产出/薪资变化量 // v3.1.1 反馈⑤：探采汇率递增 // v3.3.3 反馈③：RP 效率递增 // v3.10.5：rpCapParts/ptCapParts/dmCapParts 上限构成分解 // v3.12.13：资源增减/升级统计（任务进度口径） // v4.3.5 反馈⑤：prestigeBoost 工坊总计口径 // v4.3.7 反馈④：rpDistillRate 蒸馏按钮并入开关行
import { BALANCE } from '../data/balance.js';
import { signedDesc } from '../core/format.js'; // v3.12.0 反馈⑮：效果文案正负号兜底单一真源
import { buildOwnedSection, pushBoughtOrder, scheduleMoveToOwned, ownedItemHtml, boughtOrderIndex } from './listkit.js';
import { chainSplit, renderChainedGroups, anchorShown, anchorDone, riftShown, starChartUnlocked, CHAIN_PREVIEW, BADGE_ICON_HOARD } from './disclosure.js'; // v2.0.0：囤囤鼠认证徽章图形 // v2.5 ①：裂隙门控（riftShown）接管探采平台/深渊商店
import { gateOpen } from '../core/chapterGates.js'; // v4.3.35 反馈①：研究项章节门禁（政策研究绑第 7 章）
import { accessCheck, accessStage } from '../core/access.js'; // v2.3.0：购买权限唯一出口（离线升级 / 岔路口设施）
import { dirty, log } from '../core/runtime.js'; // v3.0.0 测试性解耦：侧效工具下沉到 DOM 无关的 core
import { ptHatchUpgCost } from './pets.js'; // v3.3.1 反馈②：孵化升级卡移入设施区（成本口径与异兽页一致）
import { converterEnabled, setConverterEnabled, converterThreadBoost, converterUnlocked } from './threadBinding.js';
import { switchHtml } from '../core/uiSwitch.js'; // v4.3.30 反馈①：自动开关统一滑块 // v3.3.1：蒸馏开关与班组/快捷开关同口径 // v4.3.7 反馈③：探采页头开关加载具解锁门
import { autoBuildUnlocked, autoBuildActivateCost, autoBuildActivable, activateAutoBuild, allResDiscovered } from './ai.js'; // v4.0.9 反馈⑧：自动购建激活入口迁入研究点「AI 助手」类目
// v2.3.2 反馈②：命名彩蛋移除后 checkEasterEggs 在本模块零调用，import 一并清理
import { loadStoryline, lockStorylineSwitch } from '../core/storylineManager.js';
import { getStorylinePackage } from '../core/storylineManager.js';
import { museumStationProgress, hoarderStorageProgress } from './progression.js'; // v2.0.0：囤囤鼠认证实时进度 // v4.3.25 反馈①：馆藏认证按当前工位实时复核

// v2.3.1 ⑥（rev18 9.4）：倍率交互整节移除——bulkN / setBulk / getBulk 删除，
// 所有购买固定按 ×1 执行；bulkCostCalc 签名保留，n 固定传 1（最小化改动）。
let shopContainer = null;
let threadContainer = null;
let vehicleContainer = null;
let dmContainer = null;
let shopItemEls = new Map();   // id -> el（主商店，含未解锁 ??? 卡）
let threadItemEls = new Map();
let vehicleItemEls = new Map();
let dmItemEls = new Map();     // id -> el（深渊商店未购项）
let dmSection = null;          // { box, updateCount }
let toastFn = null; // v2.1 R4：由 main.js 注入 toast，灰态点击时提示

const VEHICLE_IDS = BALANCE.vehicles.ids;
const DM_SKIP = ['dmsight', 'dmfeed', 'dmmind', 'dmprotocol'];
// v3.4.8 反馈⑦：「消耗优化」整组（subsist1/2/3、mem、cache）已删除，线程强化只剩产出强化两项
const THREAD_IDS = ['cpu', 'gpu'];

export function setToastFn(fn) { toastFn = fn; }
function shopToast(msg) { if (toastFn) toastFn(msg); }
// v4.3.15 反馈①：属性值转义（data-distill-tip 内嵌引号安全）
function escAttrShop(s) { return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;'); }

// ========== 核心购买（口径不变；v2.3.1 ⑥ 固定 ×1） ==========
// v3.0.7 反馈②：「产出不足」禁购只针对「消耗 EP 换其他资源」的转化项——
// 基础产出升级 / 存储扩容 / 一次性设施一律放行。原实现一刀切（净产出 ≤0 全禁），
// 把能提升产出、唯一能自救的那类升级也拦了 → 越卡越死（用户：EP 上限 2K 时什么都买不了）
const CONVERSION_IDS = ['atrium', 'rp_distill']; // 灵感工坊（自动蒸馏）/ 灵感蒸馏塔（EP→RP）
export function isConversionUpgrade(u) {
  return !!u && (!!u.produces || CONVERSION_IDS.includes(u.id));
}
function drainBlocked(u) {
  if (!isConversionUpgrade(u)) return false;
  return computeCps() - totalDrainPerSec() <= 0;
}
export function buyUpgrade(u) {
  if (drainBlocked(u)) { shopToast('产出不足：总消耗 ≥ 产出，暂不可购买「EP 换资源」类升级'); return { ok: false, reason: '产出不足' }; } // v2.8.30 ③ → v3.0.7 收窄范围
  const owned = S.upgrades[u.id] || 0;
  // v2.0.2：级制封顶——满级后购买入口锁定
  const maxLv = u.maxLevel || Infinity;
  if (owned >= maxLv) return false;
  const n = 1; // v2.3.1 ⑥：倍率移除，固定单件购买
  const cost = bulkCostCalc(u, n);
  // v2.8.21 ⑥：净化节点等 DM 消耗升级（不耗 EP）
  if (u.dmCost) {
    if ((S.dm || 0) < cost) return false;
    S.dm -= cost; spendRes('dm', cost); buyRes('dm');
  } else {
    if (S.ep < cost) return false;
    S.ep -= cost; spendRes('ep', cost); buyRes('ep');
  }
  S.upgrades[u.id] = owned + n;
  S.totalBuys += n;
  S.lazySince = null; // v2.7.1：任意升级/购买解除线程懒惰
  // v3.0.3 第三批③：购买后立即刷新主商店灰态/成本（不依赖每秒快刷）
  if (typeof refreshShopAffordability === 'function') refreshShopAffordability();
  return true;
}

// v2.0.2 复验 P0 修复：线程区成本统一走 threadCost——扩容项（cache）经 unitCost
// 挂 30% 防死锁钳制（显示与实扣同口径，杜绝显示误导/实扣穿透），其余项维持裸公式
// v3.12.0 反馈⑨：售价曲线单一真源。线程区原自算 1.9^owned、载具区/其他区原自算 1.30^owned，
// 而卡面统一用 bulkCostCalc(u,1)（默认 1.30）——显示价与实付价长期不一致。
// 现将全部购买路径收敛到同一函数（含 costMult 与 30% 防死锁钳制），任何等级下都严格逐级递增。
function threadCost(u) {
  return bulkCostCalc(u, 1); // v2.8.2：成本曲线 1.15→1.30 // v3.3.3 反馈⑪：1.30→1.55 // v3.3.7 反馈②：1.55→1.90（线程/薪资强化再大幅涨价）
}

export function buyThreadUpgrade(u) {
  const owned = S.upgrades[u.id] || 0;
  const maxLv = u.maxLevel || Infinity;
  if (owned >= maxLv) return false; // v2.0.2 maxLevel：cache 20 级封顶，满级不可购
  const cost = threadCost(u);
  if (S.ep < cost) return false;
  S.ep -= cost; spendRes('ep', cost);
  S.upgrades[u.id] = owned + 1;
  S.totalBuys++;
  S.lazySince = null; // v2.7.1：线程购买解除懒惰
  return true;
}

export function buyVehicle(u) {
  // v2.4.0 反馈②：探采基础载具（外勤摩托队）= 裂隙已触发即可买；后三档 = 星图（探采高级）。
  //   两个门禁走访问层同一出口，渲染与购买同源。
  const tierIdx = VEHICLE_IDS.indexOf(u.id);
  const gate = tierIdx > 0 ? accessCheck('vehicle.advanced', S) : accessCheck('vehicle.buy', S);
  if (!gate.ok) { if (toastFn) toastFn(gate.reason); return false; }
  const owned = S.upgrades[u.id] || 0;
  const cost = bulkCostCalc(u, 1); // v3.12.0 反馈⑨：单一售价真源
  if (S.ep < cost) return false;
  S.ep -= cost; spendRes('ep', cost);
  S.upgrades[u.id] = owned + 1;
  S.totalBuys++;
  return true;
}

export function buyDmUpgrade(u) {
  // v2.4.0 反馈②：深渊商店属于「探采高级内容」，随星图解锁（裂隙仍是基础前置）。
  const gate = accessCheck('dm.shop', S);
  if (!gate.ok) { if (toastFn) toastFn(gate.reason); return false; }
  if ((S.dm || 0) < u.dmCost) return false;
  S.dm -= u.dmCost; spendRes('dm', u.dmCost); buyRes('dm');
  S.upgrades[u.id] = 1;
  dirty.shop = true; // v2.0 修复：购买后重渲染商店
  return true;
}

export function buyOfflineUpgrade(o) {
  // v2.7.5 ⑥：离线升级改为 EP + RP 双消耗（EP 门槛随级提高，RP 主消耗不变）
  // v4.3.5 反馈⑩：加 offline1（远程协作）科技门禁——此前只查链内 req，
  //   未研究「远程协作」时离线升级仍可购买（用户反馈），渲染与购买双兜底。
  //   （economy.hasTech 单参闭包读 S，勿传双参）
  const gate = accessCheck('shop.offline', S); // v2.3.0：离线升级门禁（offline1 科技）走访问层
  if (!gate.ok) return false;
  const epCost = o.epCost || 0;
  if (S.ep < epCost) return false;
  if (S.rp < o.cost) return false;
  if (o.req && !S.offUpgrades[o.req]) return false;
  S.ep -= epCost; spendRes('ep', epCost);
  S.rp -= o.cost; spendRes('rp', o.cost); buyRes('rp');
  S.offUpgrades[o.id] = true;
  save(S); // v2.7.5 ⑥：购买即落盘（与主商店 v2.7.1 同口径，消除 5s 节流保存窗口）
  return true;
}

// ========== v1.3 E：容器级事件委托（绑定一次，全列表共用） ==========
function bindDelegate(container, onBuy) {
  if (!container || container.dataset.v13Delegated) return;
  container.dataset.v13Delegated = '1';
  container.addEventListener('click', (e) => {
    const el = e.target.closest('[data-buy]');
    if (!el || !container.contains(el)) return;
    // v3.0.3 反馈⑨：灰态/锁定卡点击不触发购买（防「灰色点击后仍生效」）
    if (el.classList.contains('cant') || el.classList.contains('locked') || el.classList.contains('disabled')) return;
    onBuy(el.dataset.buy, el);
  });
}

// ========== 渲染：主商店（可叠加项：永留可购区，成本升序 + ??? 最后） ==========
// v2.8.28 修复：资源仓库建筑按对应解锁链门控——EP 首次溢出前不显示「矩阵存储库」；
// DM 解锁（首辆载具）前不显示「星尘金库」；宠物乐园购入前不显示「饵料仓库」；已购/已解锁不受影响。
const VAULT_IDS = ['rp_vault', 'dm_vault', 'pt_vault', 'faith_vault']; // v3.5.0 ②：FP 上限（誓约圣龛）同列
function vaultAnchorReady(u) {
  if (u.id === 'rp_vault') return !!(S._rpOverflowSeen || (S.resDiscovered && S.resDiscovered.rp));
  if (u.id === 'dm_vault') return !!((S.upgrades && S.upgrades.scooter) || (S.resDiscovered && S.resDiscovered.dm));
  if (u.id === 'faith_vault') return religionUnlocked(); // v3.5.0 ②：宗教解锁后才需要 FP 上限
  // v2.3.0：原 `parseInt(S.chapter,10)>=2` 的字面章号收进 CHAPTER_GATES.pets（章节真源单一）
  if (u.id === 'pt_vault') return gateOpen('pets', S) || (S.resDiscovered && S.resDiscovered.pt) || (S.upgrades && S.upgrades.petland); // v3.1.1 反馈⑦：饵料仓库 = PT 解锁入口（矩阵存储库→RP 同构）；v3.12.11 反馈①：提前到第 2 章开放（增加第 2 章 EP 消耗口）；旧档标记兼容
  return false;
}
// v3.0.7 反馈① / v3.0.8 修正：资源仓库要「EP 上限存得下全价」才摆出来——
// 原用「首价一半」（矩阵存储库 75K）会在 78K 上限时就把 150K 的仓库摆出来，玩家点半天买不起，
// 而 RP 解锁链又必须买下它 → 研究点永久锁死（用户实测：溢出后 RP 标签依然不出现）
function vaultCapacityReady(u) {
  return epStorageCap() >= unitCost(u, 0);
}
function vaultForced(u) {
  return VAULT_IDS.includes(u.id) && vaultAnchorReady(u) && vaultCapacityReady(u);
}
function shopUnlocked(u) {
  const owned = S.upgrades[u.id] || 0;
  if (owned > 0) return true;
  // v3.0.7 反馈①：EP 扩容关键件是防死锁刚需——不参与「逐项揭示」链窗，始终可见。
  // v3.4.6 反馈⑫：曲线对调后关键件 = 备用粮仓（12K 首购、门槛 3.6K EP）；存储节点（45K）走正常门槛揭示
  if (u.id === 'reserve_bin') return true;
  if (VAULT_IDS.includes(u.id)) return vaultForced(u);
  // v4.3.10 反馈：跨局指标解锁旁路封堵——allTimeEp 在 CROSS_RUN_KEYS 跨局保留，
  //   跨局玩家新局旧累计直接顶开门（CPU 门槛 9e6 远低于旧局累计），「开局没几分钟补能间就解锁，
  //   完全买不起」；主商店贵卡有链窗口（???）挡着，补能间走全可见 split 无链保护成唯一爆雷点。
  //   换 runEarned（本局累计，RUN_RESET_KEYS 晋升清零）：新档 runEarned==allTimeEp 行为不变，
  //   跨局玩家新局重新累计；文案「累计 X EP 解锁」语义仍成立（本局累计）。
  return S.ep >= u.base * 0.3 || S.runEarned >= u.base * 0.3;
}

// v3.12.8 ①：资源仓库（矩阵存储库/饵料仓库/星尘金库/誓约圣龛）不靠「累计 EP」解锁，
//   旧卡面对它们也写「累计 X EP 解锁」= 骗人（用户因此以为饵料仓库买不了是 EP 不够）。
//   这里按各自的真实门槛给一句中性说明：只说「什么时候开放」，不写怎么玩。
// v4.2.9 反馈⑧：资源仓库锁定卡统一改「???」——锚点文案（如「EP 溢出一次后开放」）
//   只说了一半：锚点达成后还要「EP 上限存得下全价」（vaultCapacityReady，矩阵存储库
//   需 150K 上限）才真正摆出可购卡。用户实测「EP 已溢出但备用粮仓还显示解锁条件文案」
//   半真半假；渐进披露链的语义本来就是「??? = 还没轮到」，仓库卡对齐此口径，不再剧透。
function lockedHint(u) {
  if (VAULT_IDS.includes(u.id)) return '？？？'; // v4.2.9 反馈⑧：锚点+容量双门槛，单独说锚点会误导；统一 ??? 不点名
  return `累计 ${fmt(u.base * 0.3)} EP 解锁`;
}

export function renderShop(container) {
  shopContainer = container;
  container.innerHTML = '';
  shopItemEls.clear();
  // v2.8.2 反馈④：RP 相关升级（组 F 加成 + 灵感蒸馏塔）移入研究点 tab，主商店不再渲染
  const RP_FAMILY_IDS = ['exp_bench', 'rp_distiller', 'deep_lab', 'theory_desk', 'legend_institute', 'rp_distill'];
  const items = UPGRADES.filter(u => !VEHICLE_IDS.includes(u.id) && !DM_SKIP.includes(u.id) && !THREAD_IDS.includes(u.id) && !RP_FAMILY_IDS.includes(u.id)
    && u.cat !== 'purifier' && u.id !== 'atrium' // v2.8.30 ⑤：灵感工坊移入研究点（自动蒸馏）（v2.8.22 移遗物后 filter 仍保留有熵减协议时渲染 → 兜底组「存储与资源建筑」重复出现）
    && (u.cat !== 'bazaar' || !!(S.bazaar && S.bazaar.unlocked))); // v3.12.3 反馈②：回响账簿只在集市开张后出现在升级商店
  // v2.3.1 缺陷⑦修复：链序改定义序（与 eternal v2.3 修复同口径）。
  // 原 v1.3 E「已解锁按成本升序」在 v2.3 渐进披露链下失效：已购项成本上浮后
  // 与未购项按成本交错，chainSplit 的已购前缀 p 判定失真 → 链提示挂错对象
  // （用户截图场景：「存储节点」显示链提示而其链前一项「并行任务」排在其后，
  // 定义序实为 parallel→storage）。链序必须稳定，定义序即链序；??? 项随链位
  // 置出现（链是线性的，??? 即链上尚未抵达的位置）。
  // v2.8.1：主商店按解锁门槛排序——解锁门槛 = 累计 EP ≥ base×0.3（shopUnlocked），base 升序即先解锁先显示；
  // 门槛是静态值（不随已购成本上浮变化），规避 v2.3.1「已购成本上浮后与未购项交错」问题，链窗口判定不受影响
  const sorted = items.slice().sort((a, b) => (a.base || Infinity) - (b.base || Infinity));
  // v2.3 渐进披露链：链序 = 定义序；窗口内渲染（K = p + 1），已购永不隐藏，链内下一项挂链提示
  // v2.8.28 修复：资源仓库（矩阵存储库/星尘金库/饵料仓库）在对应资源解锁后强制可见（跳过链窗口）——
  // 资源解锁 = 购买对应仓库（EP 溢出后矩阵存储库即解锁），避免玩家已满足前置却因链窗口看不到可购仓库
  const split = chainSplit('shop', sorted, u => (S.upgrades[u.id] || 0) > 0 || vaultForced(u), S);
  // v3.0.7 反馈①：EP 扩容关键件钉死在可购区（不占链位、不算已购前缀）——防死锁刚需必须一直可见
  // v3.4.6 反馈⑫：关键件从存储节点换为备用粮仓（曲线对调）
  const storageItem = sorted.find(u => u.id === 'reserve_bin');
  if (storageItem && !split.visible.includes(storageItem)) {
    split.visible = sorted.filter(u => split.visible.includes(u) || u === storageItem);
    split.hiddenCount = sorted.length - split.visible.length;
  }
  // v2.6.7：记录链窗口状态（供 refreshShopChain 增量揭示，避免整面板重建）
  shopContainer._chain = {
    ids: new Set(split.visible.map(u => u.id)),
    split,
    groups: [
      { title: '工位', test: u => u.cps > 0 && !u.produces && !u.cat }, // v4.3.1 反馈③：原「基础产出」→ 工位（贴合工作台核心设定）
      { title: '集市', test: u => u.cat === 'bazaar' }, // v3.12.3 反馈②
      { title: '仓储区', test: u => u.cat !== 'purifier' }, // v4.3.1 反馈③：原「存储与资源建筑」→ 仓储区
    ], // v2.8.22 ⑥
  };
  // v2.3.1 ⑤（rev18 9.3 分组表）：工位在前、仓储区在后；分组纯显示不拆链
  // v2.8.18 ③：已购终态项（满级/一次性）收各组最下侧「已升级」折叠区
  // v4.3.23 反馈③：完成「博物馆的访客」后，工位标题挂「馆藏认证」徽章
  // v4.3.25 反馈①：徽章 = 已完成任务 + **当前仍达标**（晋升清零 upgrades 后不再误挂）
  const museumDone = !!((S._specialTasksDone || {}).sp1_museum);
  const museumNow = museumStationProgress(S);
  const museumCertified = museumDone && museumNow.kinds >= 3 && museumNow.sum >= 50;
  // v2.0.0：仓储区「囤囤鼠认证」——与馆藏认证同构：已完成 + **当前仍达标**才佩戴（晋升清零 upgrades 自动隐藏）
  const hoarderDone = !!((S._specialTasksDone || {}).sp4_hoarder);
  const hoarderNow = hoarderStorageProgress(S);
  const hoarderCertified = hoarderDone && hoarderNow.kinds >= 4 && hoarderNow.sum >= 30;
  renderChainedGroups(container, split, [
    { title: '工位', test: u => u.cps > 0 && !u.produces && !u.cat, badge: museumCertified ? '馆藏认证' : '', badgeTip: `当前工位 ${museumNow.kinds} 种 / 等级和 ${museumNow.sum}，需同时拥有 3 种工位且等级之和 ≥50（达成期间佩戴）` },
    { title: '集市', test: u => u.cat === 'bazaar' }, // v3.12.3 反馈②：回响账簿单独成组
    { title: '仓储区', test: () => true, // 兜底组：存储节点/资源建筑/净化节点族
      badge: hoarderCertified ? '囤囤鼠认证' : '',
      badgeIcon: BADGE_ICON_HOARD,
      badgeClass: 'hoard',
      badgeTip: `当前仓储 ${hoarderNow.kinds} 种 / 等级和 ${hoarderNow.sum}，需同时拥有 4 种仓储建筑且等级之和 ≥30（达成期间佩戴）` },
  ], makeShopItem, (u, el) => shopItemEls.set(u.id, el), { verb: '升级' });
  // v4.2.3 反馈④：三个分类标题（工位 / 集市 / 仓储区）此前是纯文本小标题，
  //   与线程区「产出强化」的 ▸ 折叠标题风格不一致。统一接入 applyGroupFold——
  //   同款箭头 + 可收起 + 会话级折叠态，商店内所有分类块观感一致。
  applyGroupFold(container);

  bindDelegate(container, (id, el) => {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) return;
    const wasOwned = (S.upgrades[u.id] || 0) > 0; // v2.3：首次购入改变已购前缀 p → 链窗口/链提示结构性刷新
    if (buyUpgrade(u)) {
      updateShopItem(u); // v1.3 E：购后原地更新（×N / 成本 / 灰态），不重建列表
      // v2.8.20 ⑨：购买后立即刷新全部主商店卡（成本资源变化 → 灰显即时同步）
      for (const [sid, sel] of shopItemEls) { const su = UPGRADES.find(x => x.id === sid); if (su && sel) updateShopItem(su); }
      // v2.8.22 ①：购买后全相关面板置脏——线程/科技/遗物/腐化即时重算灰显（资源变化跨面板同步）
      dirty.tech = true; dirty.relics = true; dirty.corruption = true; dirty.hero = true;
      dirty.bazaar = true; // v3.12.3 反馈②：购买「回响账簿」后集市要立刻出现回响刷新按钮
      if (!wasOwned) refreshShopChain(); // v2.6.7：p 推进 → 增量揭示后续链卡（原整面板重入 → hover 闪烁根因）
      save(S); // v2.7.1：购买即持久化，消除 5s 节流保存窗口（点击后立即刷新不再丢购买）
    } else {
      /* v2.8.2 反馈⑪：EP 不足不弹框（卡片已暗色 cant 提示） */
    }
  });
}
// v2.8.2 反馈④：研究点 tab 渲染 RP 加成组（组 F + 灵感蒸馏塔），按解锁门槛（base 升序）排
// v2.8.7 修复：数据源改 BALANCE.thread.upgrades（原 UPGRADES 数组不含 cat F——列表一直为空）；
// 成本改 RP 购买（第 22 项：不做「RP 解锁后 EP 购买」）
const RP_FAMILY_SRC_IDS = ['exp_bench', 'rp_distiller', 'deep_lab', 'theory_desk', 'legend_institute']; // v2.8.30 ②：灵感蒸馏塔（非晋升）移出 RP 加成组，主商店/蒸馏按钮保留
function rpFamilyCost(u) {
  const owned = (S.upgrades[u.id] || 0);
  // v3.3.3 反馈⑪：晋升 RP 加成族大幅涨价——每级额外 ×1.35（有效曲线 1.28~1.42 → 1.73~1.92）
  // v3.3.7 反馈②：再大幅涨价 ×1.35→×1.8（有效曲线 2.30~2.56）
  // v4.6.2：几何价格统一走 core/pricing.js（qty=0 → base·growth^owned，与原式逐位一致）
  return geomCostBase({ base: u.rpCost || 8, growth: (u.growth || 1.18) * 1.8, owned, qty: 0 });
}
function makeRpFamilyItem(u) {
  const owned = (S.upgrades[u.id] || 0);
  const cost = rpFamilyCost(u);
  const maxed = !u.unlimited && owned >= (u.cap || Infinity); // v3.0.3 反馈④：满级态展示
  const afford = !maxed && S.rp >= cost;
  const div = document.createElement('div');
  div.dataset.buy = u.id;
  div.className = 'item' + (!afford ? ' cant' : '');
  if (maxed) {
    delete div.dataset.buy; // 满级移除购买入口（委托匹配 [data-buy] 不再命中）
    div.className = 'item owned-item';
    div.title = '已满级：晋升 RP 加成建筑数量受控';
  }
  div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">${maxed ? `Lv.${owned}/${u.cap} 满` : u.unlimited ? `×${owned}` : `Lv.${owned}/${u.cap}`}</span></div>
    <div class="desc">${u.desc}</div>
    <div class="cost mono">${maxed ? '已满级' : `${fmt(cost)} RP`}</div>`;
  return div;
}
function updateRpFamilyItem(u) {
  const el = rpFamilyItemEls.get(u.id);
  if (!el) return;
  const owned = (S.upgrades[u.id] || 0);
  const maxed = !u.unlimited && owned >= (u.cap || Infinity); // v3.0.3 反馈④
  const cost = rpFamilyCost(u);
  const cnt = el.querySelector('.count');
  if (cnt) cnt.textContent = maxed ? `Lv.${owned}/${u.cap} 满` : u.unlimited ? `×${owned}` : `Lv.${owned}/${u.cap}`;
  const c = el.querySelector('.cost');
  if (c) c.textContent = maxed ? '已满级' : `${fmt(cost)} RP`;
  el.classList.toggle('owned-item', maxed);
  el.classList.toggle('cant', !maxed && S.rp < cost);
}
export function renderRpFamily(container) {
  if (!container) return;
  rpFamilyContainer = container;
  const RP_IDS = RP_FAMILY_SRC_IDS;
  // v3.1.1 反馈①：晋升 RP 加成是晋升期内容——完成首次晋升（P3/ES 锚点同源）后才开放，前期不展示
  const preTitle = document.getElementById('rp-upgrade-title');
  const preShown = (S.prestige || 0) >= 1;
  if (preTitle) preTitle.style.display = preShown ? '' : 'none';
  // v4.2.5 反馈①：标题显示时按 foldState 重放容器折叠态，清掉此前「越界折叠」残留的 none
  if (preShown) container.style.display = foldDisplayFor(preTitle);
  if (!preShown) { container.innerHTML = ''; rpFamilyItemEls.clear(); return; }
  const rpItems = (BALANCE.buildingsV21 || []).filter(u => RP_IDS.includes(u.id)) // v2.8.26：数据源修复——thread.upgrades 不存在（实为裂隙配置），cat F 建筑在 buildingsV21；v2.8.7 声称修复但一直渲染为空
    .slice().sort((a, b) => (a.base || Infinity) - (b.base || Infinity));
  const split = chainSplit('rp', rpItems, u => (S.upgrades[u.id] || 0) > 0, S);
  const list = split.visible;
  container.innerHTML = '';
  rpFamilyItemEls.clear();
  const frag = document.createDocumentFragment();
  for (const u of list) {
    const el = makeRpFamilyItem(u);
    rpFamilyItemEls.set(u.id, el);
    frag.appendChild(el);
  }
  container.appendChild(frag);
  bindDelegate(container, (id, el) => {
    const u = (BALANCE.buildingsV21 || []).find(x => x.id === id);
    if (!u || !rpFamilyItemEls.has(id)) return;
    const ownedNow = (S.upgrades[u.id] || 0);
    // v3.0.3 反馈④：RP 加成升级项满级拦截——原购买路径缺失 cap 检查，可无限超出 Lv 上限
    if (!u.unlimited && ownedNow >= (u.cap || Infinity)) return;
    const wasOwned = ownedNow > 0;
    const cost = rpFamilyCost(u);
    if (S.rp < cost) return;
    S.rp -= cost;
    S.upgrades[u.id] = ownedNow + 1;
    if (!wasOwned) renderRpFamily(container);
    else updateRpFamilyItem(u);
    save(S);
  });
}
let rpFamilyContainer = null;

// v2.8.30 ⑤：灵感工坊（自动蒸馏）——研究点 tab 卡（开关按钮 + 消耗/产出实时）
// v3.2.3 反馈③：修复首购入口缺失——原实现 n<1 直接 return 且主商店排除 atrium，
// 新档永远买不到第一座灵感工坊（wiki 也查不到解锁条件）。现未购时在本区摆首购卡：
// 解锁门槛与主商店同口径（EP 或累计产出 ≥ 首价 30% = 15K），EP 直购 50K。
// v3.3.2 反馈①④：改标准升级项样式——去独立升级按钮（整卡点击购买/升级）、
// 卡面文案只写当前总计（-X EP/s → +Y RP/s）；已购卡升级后原地更新，位置不再漂移。
export function renderAtriumDistill(container) {
  if (!container) return;
  const n = (S.upgrades && S.upgrades.atrium) || 0;
  const base = BALANCE.atrium.base || 5e4;
  // v4.3.10：首购卡解锁门同源换 runEarned（本局累计）——allTimeEp 跨局保留会让跨局玩家
  //   新局灵感工坊首购卡提前摆出（15K 门槛 vs 旧局巨量累计），与补能间同病同源。
  const revealed = n >= 1 || (S.ep || 0) >= base * 0.3 || (S.runEarned || 0) >= base * 0.3;
  let el = container.querySelector('.atrium-distill');
  if (!revealed) { if (el) el.remove(); return; }
  const owned = n >= 1;
  const epRate = BALANCE.atrium.epRate || 150, rate = BALANCE.atrium.rate || 0.15;
  const cost = owned ? atriumUpgCost(n) : Math.ceil(base); // 已购：下一级升级成本；未购：首购价
  const afford = (S.ep || 0) >= cost;
  // v4.3.5 反馈⑤：卡面速率对齐真实结算——EP 侧 epRate×n²（与 atriumDrainPerSec 同式），
  //   RP 侧 rate×n×绑定(≤2)×职级（与 rpProdPerSec 同式，rpEffScale 是蒸馏换汇价不是产出折减）。
  //   未购时按 n=1 展示基准值。
  const atFullOwned = owned && (S.rp || 0) >= rpCap();
  const rpPerS = (rate * n * Math.min(converterThreadBoost('atrium'), 2) * prestigeBoost()); // v3.4.6 反馈⑤：绑定加成封顶 ×2，与 tick/rpProdPerSec 同口径（修复「+0 RP/s」文案） // v4.3.5 反馈⑤：去 rpEffScale 误除
  // v4.2.7 反馈⑤：卡面文案去掉「自动蒸馏：」前缀与「→」箭头，只留数值本体
  //   （标题行已写「灵感工坊 · 自动蒸馏」，重复前缀是噪音；箭头换空格分隔更紧凑）。
  const desc = atFullOwned
    ? `RP 已满仓：每 5s 涓流 -5万 EP  +${fmt(rpPerS)} RP/s`
    : `-${fmt(owned ? epRate * n * n : epRate)} EP/s  +${fmt(owned ? rpPerS : rate)} RP/s`;
  if (!el) {
    el = document.createElement('div');
    el.className = 'atrium-distill item';
    el.dataset.atriumUpg = '1'; // 整卡点击购买/升级（设施区共用容器委托，避开 [data-buy] 建筑口径）
    const hatchEl = container.querySelector('.hatch-upg');
    if (hatchEl) container.insertBefore(el, hatchEl); else container.appendChild(el); // 顺序稳定：灵感工坊在孵化工坊前
    if (!container._atriumDelegated) {
      container._atriumDelegated = true;
      container.addEventListener('click', (ev) => {
        const t = ev.target.closest ? ev.target.closest('[data-atrium-upg]') : null;
        if (!t) return;
        const lvl = (S.upgrades && S.upgrades.atrium) || 0;
        if (lvl < 1) {
          // v3.0.3 第六批①：首购与按钮同价（atriumUpgCost 口径），手动拦截扣费
          const c0 = Math.ceil(BALANCE.atrium.base || 5e4);
          if ((S.ep || 0) < c0) return;
          if (drainBlocked({ id: 'atrium' })) { shopToast('产出不足：总消耗 ≥ 产出，暂不可购买「EP 换资源」类升级'); return; }
          S.ep -= c0; spendRes('ep', c0);
          S.upgrades.atrium = 1;
        } else {
          const cost = atriumUpgCost(lvl);
          if (!Number.isFinite(cost) || (S.ep || 0) < cost) return;
          S.ep -= cost; spendRes('ep', cost);
          S.upgrades.atrium = lvl + 1;
        }
        S.totalBuys = (S.totalBuys || 0) + 1;
        S.lazySince = null;
        save(S);
        dirty.rp = true; // 研究点「自动蒸馏」开关行随渲染周期同步
        renderAtriumDistill(container);
      });
    }
  }
  el.innerHTML = `<div class="name"><span>灵感工坊</span>${owned ? `<span class="count mono">×${n}</span>` : ''}</div>
    <div class="desc">${desc}</div>
    <div class="cost mono">${fmt(cost)} EP</div>`;
  el.title = owned ? '点击升级灵感工坊' : '点击购入灵感工坊';
  el.classList.toggle('cant', !afford);
}
// v3.0.3 第四批③：灵感工坊升级成本——EP 指数曲线（参考研究升级项），消耗大幅增多
export function atriumUpgCost(n) {
  // v4.6.2：同 pricing 口径（owned = n-1，qty=0）。
  return geomCostBase({ base: BALANCE.atrium.base || 5e4, growth: BALANCE.atrium.growth || 2.2, owned: n - 1, qty: 0 });
}

// v3.3.1 反馈①：灵感工坊「自动蒸馏」开关移入研究点页（设施区只留购买/升级）
export function renderAtriumSwitch(host) {
  if (!host) return;
  const n = (S.upgrades && S.upgrades.atrium) || 0;
  // v4.3.13 反馈⑦：单次蒸馏按钮只写「蒸馏」二字——消耗/产出细节（-X EP +Y RP）移入
  //   悬浮 title；原按钮内长文案在窄容器里换行错位。换算口径与点击结算一致：
  //   EP 侧 = max(floor(EP×25%), 蒸馏率)，RP 侧 = 该 EP 量 / 蒸馏率。
  const distillEp = S.ep > 0 ? Math.max(Math.floor((S.ep || 0) * 0.25), rpDistillRate()) : 0;
  const distillRp = distillEp > 0 ? Math.floor(distillEp / rpDistillRate()) : 0;
  // v4.3.15 反馈①：悬浮改 data-distill-tip（DOM 气泡读取源）——原生 title 属性有浏览器默认
  //   ~1s 延迟（hoverTimeToOverride），玩家感知「过很久才展出」；气泡即时显示且样式统一。
  //   文案口径不变（v4313 R7a 断言继续命中按钮模板内的「单次蒸馏：-」）。
  const distillTip = `单次蒸馏：-${fmt(distillEp)} EP +${fmt(distillRp)} RP（蒸馏 EP 的 25%，不足 1 RP 按最低 1 RP 额消耗）`;
  const distillBtn = (extraStyle = '') => `<button class="btn rp-distill-btn" id="rp-distill-btn" style="padding:2px 8px;font-size:11px;${extraStyle}" data-distill-tip="${escAttrShop(distillTip)}" ${((S.ep || 0) < rpDistillRate() || (S.rp || 0) >= rpCap()) ? 'disabled' : ''}>蒸馏</button>`;
  if (n < 1) {
    // v4.3.7 反馈④：工坊未购时蒸馏按钮仍需可用（原独立行承载；现并入本渲染，单独成行不隐藏）
    host.style.display = '';
    // v4.3.30 反馈②：去掉内层卡面——研究点页外层 .panel 已经是卡片（边框/底色/内距），
    //   再套一层带边框的 div 就是「卡中卡」，用户看到两层套住。整行改为裸 flex 行。
    host.innerHTML = `<div class="atrium-row">
      <span style="font-size:12px;color:var(--text-3)">灵感工坊未购入</span>${distillBtn()}
    </div>`;
    return;
  }
  host.style.display = '';
  const on = converterEnabled('atrium');
  // v4.3.5 反馈⑤：总计口径对齐真实结算——
  //   EP 侧 atriumDrainPerSec 是 epRate×n²（v3.12.13 反馈⑫ 平方增长），原卡面 epRate×n 线性，
  //   3 级工坊显示 -450/s 实扣 -1350/s，即用户反馈「总计值不对」的根因；
  //   RP 侧 rpProdPerSec = rate×n×绑定加成(≤2)×职级加成，rpEffScale 是蒸馏换汇价（EP/RP 变贵）
  //   不是产出折减，原卡面误除导致产出显示偏小。已满仓时真实结算走满仓涓流（非连续速率），
  //   消耗显示 0 并标注，与顶栏连续消耗口径一致。
  const atFull = (S.rp || 0) >= rpCap();
  const epS = atFull ? 0 : (BALANCE.atrium.epRate || 150) * n * n;
  const rpS = (BALANCE.atrium.rate || 0.15) * n * Math.min(converterThreadBoost('atrium'), 2) * prestigeBoost(); // v3.4.6 反馈⑤：绑定加成封顶 ×2 // v3.12.0 反馈⑫：职级加成
  // v4.3.7 反馈④：①标题去「 · 自动蒸馏」（开关文案已自表意）②开关按钮文案固定「自动」、
  //   状态用颜色表达（绿=开 / 红=关）+ aria-pressed 供读屏与测试判定
  // v4.3.1 反馈⑤：速率文案改「总计 -X EP/s +Y RP/s」（与灵感工坊升级卡同款），去「EP 不足自动暂停，回升继续」括注
  // v4.3.7 反馈④：手动蒸馏按钮并入开关行尾（原先独占一行，研究点页显得空旷且层级混乱）；
  // 保留 id=rp-distill-btn（main.js 委托在 #rp-panel 容器级，click 冒泡可达，事件不需迁移）
  // v4.3.29 反馈②：蒸馏按钮移到自动开关左侧、与开关紧邻成组右靠（原先夹在标题后、与开关隔着一整段速率文案）；
  //   自动开关改用「异兽孵化」同款红/绿按钮（开=绿、关=红），不再是滑块。
  // v4.3.30 反馈②：去掉内层卡面（外层 .panel 已是卡片，双层边框是「卡中卡」）；
  //   反馈①：自动蒸馏开关改用全站统一滑块（原来是红绿实心按钮，与 ⚡转化弹层的文字开关、集市的胶囊滑块三套长相）。
  host.innerHTML = `<div class="atrium-row">
    <span style="font-size:12px;color:var(--text-2)">灵感工坊 ×${n}</span>
    <span style="font-size:11px;color:var(--text-3)">${atFull && on ? 'RP 已满仓：每 5s 涓流 -5万 EP' : `总计  -${fmt(epS)} EP/s  +${fmt(rpS)} RP/s`}</span>
    <span class="atrium-row-act">
      ${distillBtn()}
      ${switchHtml({ on, attrs: 'data-atrium-switch="1"', label: on ? '自动开' : '自动关', aria: '自动蒸馏' })}
    </span>
  </div>`;
  const btn = host.querySelector('[data-atrium-switch]');
  if (btn) btn.addEventListener('click', () => {
    // v4.3.19 反馈⑥：原位置开关与快捷开关同口径打日志（此前只有快捷开关记「快捷开关：灵感蒸馏…」，
    //   研究点页开关静默——日志里查不到谁关了蒸馏）
    // v4.3.21 反馈⑤：快捷开关类操作全部静默（开关/下岗均不打日志）——下岗功能本身保留
    setConverterEnabled('atrium', !converterEnabled('atrium'));
    save(S);
    dirty.shop = true;
    dirty.rp = true;
    renderAtriumSwitch(host);
  });
}

// v3.3.1 反馈②：异兽孵化「购买/升级」移入设施区（异兽页只保留开关）
// v3.3.2 反馈①④：改标准升级项样式——去独立升级按钮（整卡点击）、文案只写当前总计、
// 升级后原地更新（卡位置不漂移），与灵感工坊卡同范式
export function renderHatchUpgrade(container) {
  if (!container) return;
  const unlocked = S.ptAutoHatch === true;
  const discovered = unlocked || (S.resDiscovered && S.resDiscovered.pt) || (S.pt || 0) > 0 || (S.ptHatchLv || 1) > 1;
  let el = container.querySelector('.hatch-upg');
  if (!discovered) { if (el) el.remove(); return; }
  const lv = S.ptHatchLv || 1;
  const cost = ptHatchUpgCost(lv);
  const afford = (S.ep || 0) >= cost;
  // v4.3.20 反馈③：卡面口径对齐实扣（15000×lv EP/s → 0.1×lv×绑定 PT/s，与 pt:hatch 流同式）——
  //   旧式 5000×lv → 0.15×lv（EP/PT=33333）与实扣 EP/PT=150000 矛盾 4.5 倍
  // v2.8.0 反馈④：文案去掉「自动孵化」字样，速率与实扣同源（BALANCE.hatch）
  const hEp = BALANCE.hatch?.epPerSec || 3000;
  const hPt = (hEp / Math.max(BALANCE.hatch?.epPerPt || 120000, 1));
  const desc = unlocked
    ? `-${fmt(hEp * lv)} EP/s → +${fmt(hPt * lv)} PT/s`
    : `-${fmt(hEp)} EP/s → +${fmt(hPt)} PT/s`;
  if (!el) {
    el = document.createElement('div');
    el.className = 'hatch-upg item';
    el.dataset.hatchUpg = '1'; // 整卡点击购买/解锁（与灵感工坊卡同范式）
    container.appendChild(el); // 固定在灵感工坊卡之后（renderAtriumDistill 先渲染并 insertBefore 本卡）
    if (!container._hatchDelegated) {
      container._hatchDelegated = true;
      container.addEventListener('click', (ev) => {
        const t = ev.target.closest ? ev.target.closest('[data-hatch-upg]') : null;
        if (!t) return;
        const lvl = S.ptHatchLv || 1;
        const c = ptHatchUpgCost(lvl);
        if ((S.ep || 0) < c) return;
        S.ep -= c; spendRes('ep', c);
        S.ptHatchLv = lvl + 1;
        if (S.ptAutoHatch !== true) S.ptAutoHatch = true; // 首次购买即解锁自动孵化
        S.totalBuys = (S.totalBuys || 0) + 1;
        S.lazySince = null;
        save(S);
        log(`异兽孵化工坊 ×${S.ptHatchLv}：-${fmt(hEp * (S.ptHatchLv || 1))} EP/s → +${fmt(hPt * (S.ptHatchLv || 1))} PT/s`, 'good');
        dirty.pets = true;
        renderHatchUpgrade(container);
      });
    }
  }
  el.innerHTML = `<div class="name"><span>异兽孵化工坊</span>${unlocked ? `<span class="count mono">×${lv}</span>` : ''}</div>
    <div class="desc">${desc}</div>
    <div class="cost mono">${fmt(cost)} EP</div>`;
  el.title = unlocked ? '点击升级孵化工坊' : '点击购入并解锁孵化';
  el.classList.toggle('cant', !afford);
}
let rpFamilyItemEls = new Map();

// v2.6.7：商店链窗口增量揭示——解锁数/已购前缀变化时只插入新可见卡，不整面板重建
// （消除「allTimeEp 每秒跨阈值 → 每秒整重建 → hover 闪烁 + 点击竞争」根因）
export function refreshShopChain() {
  // v2.8.9：增量插入位置与全量渲染不一致（新解锁卡出现于左侧、切 tab 才归位）——
  // 直接全量重渲染（顺序与切 tab 完全一致；购买瞬间一次性重建无 hover 闪烁）
  if (!shopContainer) return;
  renderShop(shopContainer);
}

// v2.0.2：级制项（如存储节点）满级判定与展示辅助
function maxedLevel(u) {
  return u.maxLevel && (S.upgrades[u.id] || 0) >= u.maxLevel;
}
function levelCountHtml(u) {
  const owned = S.upgrades[u.id] || 0;
  return u.maxLevel ? `Lv.${owned}/${u.maxLevel}` : `×${owned}`;
}

function makeShopItem(u) {
  const owned = S.upgrades[u.id] || 0;
  const unlocked = shopUnlocked(u);
  const div = document.createElement('div');
  div.dataset.buy = u.id;
  // v2.8.18 ④：净化节点等卡面主句保持数值简洁，详细机制放悬浮 title
  if (u.cat === 'purifier') div.title = `净化节点：每秒清除 ${u.rate || 0}% 矩阵腐化；腐化越低，全局产出惩罚越弱（每 60 秒结算一次）。`;
  if (!unlocked) {
    div.className = 'item locked';
    div.innerHTML = `<div class="name"><span>???</span></div><div class="desc">${lockedHint(u)}</div><div class="cost">—</div>`;
    return div;
  }
  // v2.0.2：满级锁定——购买入口移除、卡片转满级态（不再参与可购排序灰态刷新）
  if (maxedLevel(u)) {
    delete div.dataset.buy;
    div.className = 'item owned-item';
    div.title = '已满级：建筑数量受控，成长靠等级';
    div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">Lv.${Math.min(owned, u.maxLevel)}/${u.maxLevel} 满</span></div>
      <div class="desc">${signedDesc(storageDesc(u))}</div>
      <div class="cost mono">已满级</div>`;
    return div;
  }
  const cost = bulkCostCalc(u, 1); // v2.3.1 ⑥：固定 ×1
  const afford = u.dmCost ? (S.dm || 0) >= cost : S.ep >= cost; // v2.8.21 ⑥：DM 消耗升级
  div.className = 'item' + (!afford ? ' cant' : '');
  const cpsStr = u.cps > 0 ? `${fmt(u.cps * globalMult())} EP/s` : storageDesc(u); // v3.0.3 后续①：storage desc 动态化
  div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">${levelCountHtml(u)}</span></div>
    <div class="desc">${cpsStr}</div>
    <div class="cost mono">${fmt(cost)}${u.dmCost ? ' DM' : ''}</div>`;
  return div;
}

// 购后原地更新单卡片（E 规范：可叠加项仅更新 ×N 计数与成本，不移动不重建）
export function refreshShopItem(u) { updateShopItem(u); } // v2.6.6 ③：AI/混沌买入后单卡原地刷新（不整面板重建）

// v3.0.9 反馈④：升级文案统一「变化量」口径——不显示购买后总量、不复读百分比，
// 统一展示「购买这一级，我的 XX 实际 +多少」。实现：临时 +1 级 → 重算 → 还原，取前后差值。
function withTempLv(bucket, id, fn) {
  if (!S[bucket]) S[bucket] = {};
  const b = S[bucket];
  const had = Object.prototype.hasOwnProperty.call(b, id);
  const cur = b[id] || 0;
  b[id] = cur + 1;
  try { return fn(); } finally { if (had) b[id] = cur; else delete b[id]; } // 原不存在的键直接删除，不往存档写 0
}
// 差值文案：'+1.2K EP/s' / '-12.5 EP/s'；无实际变化（重复购买一次性效果等）返回 null
function deltaStr(diff, unit) {
  const abs = Math.abs(diff);
  if (!(abs > 1e-9)) return null;
  return `${diff > 0 ? '+' : '-'}${fmt(abs)}${unit}`;
}
// 从静态 desc 剥离「+5%/级」「×1.04/级」「-4%/s」等百分比尾巴，只留效果名
function stripPct(desc) {
  return (desc || '').replace(/\s*[+×-][\d.]+(%|\/级|\/s)?.*$/, '').trim();
}

// v3.0.8：存储类卡面统一口径 → v3.0.9 反馈④：改为「+变化量」（当前 1.05M 买下一级 +234K 就写 +234K，不写总量）
const EP_STORAGE_IDS = ['storage', 'reserve_bin', 'deep_bin', 'cache'];
// 资源仓库（RP/DM/PT 上限）同口径：{资源} 上限 +{本级增量}——v3.0.9 修正原「+购买后总量」误读（+2900 实为总量，真实增量 +400）
const VAULT_RES = [['rp_vault', 'RP', () => rpCap()], ['dm_vault', 'DM', () => dmCap()], ['pt_vault', 'PT', () => ptCap()], ['faith_vault', 'FP', () => faithCap()]];
// v3.10.5：含「产出基座」（EP 上限 × 比例）联动的仓库，卡面补一行来源，避免玩家误以为上限全是建筑给的
const VAULT_CAP_PARTS = { rp_vault: rpCapParts, pt_vault: ptCapParts, dm_vault: dmCapParts };
function vaultDesc(u) {
  const row = VAULT_RES.find(([id]) => id === u.id);
  if (!row) return null;
  const [, label, capFn] = row;
  const before = capFn();
  const after = withTempLv('upgrades', u.id, capFn);
  // v3.5.0 反馈④：扩容已改为「叠在产出基座之上」，增量恒 >0——文案只写本级增量，
  //   不再出现「已由产出基座接管，扩容不再叠加」这种内部术语
  // v3.12.6 ⑧：去掉「（当前 5.20K）」这类括注——上限本身在顶栏/资源行就能看到，
  //   卡面只陈述「买这一级得到多少」，避免同一句里塞两个数字。
  if (after <= before) return `${label} 上限 ${fmt(before)}（本级已达上限）`;
  let s = `${label} 上限 +${fmt(after - before)}`;
  const partsFn = VAULT_CAP_PARTS[u.id];
  if (partsFn) {
    const p = partsFn();
    if (p.floor > 0) s += ` · 产出基座 ${fmt(p.floor)}（EP 上限 +${Math.round(p.ratio * 100)}%）`;
    // v3.12.3：去除「产出基座未启用（需研究「星图同调」）」后半段——未启用时不再补缀说明
  }
  return s;
}
// 线程强化变化量：cpu/gpu → 线程产出差值；subsist1-3/mem → 线程消耗差值；cache → 存储差值 + 消耗差值
function threadEffectDesc(u) {
  const isOut = u.id === 'cpu' || u.id === 'gpu';
  const isCost = ['subsist1', 'subsist2', 'subsist3', 'mem'].includes(u.id);
  if (!isOut && !isCost && u.id !== 'cache') return null;
  const label = stripPct(u.desc) || (isOut ? '线程产出' : '线程消耗');
  if (u.id === 'cache') {
    const capBefore = epStorageCap();
    const capAfter = epCapAfterBuy(u.id);
    const s = deltaStr(withTempLv('upgrades', u.id, staffSalaryPerSec) - staffSalaryPerSec(), ' EP/s');
    return `EP 存储上限 +${fmt(capAfter - capBefore)}${s ? '，线程消耗 ' + s : ''}`;
  }
  const metric = isOut ? staffOutputPerSec : staffSalaryPerSec;
  const d = deltaStr(withTempLv('upgrades', u.id, metric) - metric(), ' EP/s');
  return d ? `${label} ${d}` : null; // 一次性效果已生效 → 重复购买无变化，回落静态 desc
}
function storageDesc(u) {
  const vd = vaultDesc(u);
  if (vd) return vd;
  const th = threadEffectDesc(u);
  if (th) return th;
  if (!EP_STORAGE_IDS.includes(u.id)) return u.desc || '';
  try {
    const before = epStorageCap();
    return `EP 存储上限 +${fmt(epCapAfterBuy(u.id) - before)}`;
  } catch { return u.desc || ''; }
}

// v2.8.18 ③：购后满级/一次性已购 → 移入组最下侧「已升级」折叠区（不重建列表，无闪烁）
function moveToOwnedFold(u, el) {
  const cont = THREAD_IDS.includes(u.id) ? threadContainer : shopContainer;
  if (!cont || !cont.__ownedBoxes || !cont.__itemGroup) return false;
  const gi = cont.__itemGroup[u.id];
  const box = cont.__ownedBoxes[gi];
  if (!box || el.parentElement === box) return false;
  box.appendChild(el);
  const header = box.previousElementSibling;
  const cnt = header && header.querySelector ? header.querySelector('.owned-count') : null;
  if (cnt) cnt.textContent = '×' + box.children.length;
  if (header) header.style.display = '';
  return true;
}

function updateShopItem(u) {
  const el = shopItemEls.get(u.id);
  if (!el) return;
  // v3.12.6 ⑧：锁定卡（???）不参与原地刷新——此前会把真实成本与效果写进一张名字仍是 ??? 的卡，
  // 玩家看到「??? ｜ PT 上限 +200（当前 1.00K）｜ 240.00K」，既泄露了未解锁内容又读不懂。
  // 解锁态的变化统一走 refreshShopAffordability 的重渲染分支。
  if (el.classList.contains('locked')) return;
  const owned = S.upgrades[u.id] || 0;
  // v2.0.2：购后到达满级——原地转满级锁定态
  if (u.maxLevel && owned >= u.maxLevel) {
    delete el.dataset.buy;
    el.className = 'item owned-item';
    el.title = '已满级：建筑数量受控，成长靠等级';
    el.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">Lv.${Math.min(owned, u.maxLevel)}/${u.maxLevel} 满</span></div>
      <div class="desc">${signedDesc(storageDesc(u))}</div>
      <div class="cost mono">已满级</div>`;
    moveToOwnedFold(u, el); // v2.8.18 ③：移入折叠区
    return;
  }
  const cost = bulkCostCalc(u, 1); // v2.3.1 ⑥：固定 ×1
  const cnt = el.querySelector('.count');
  if (cnt) cnt.textContent = levelCountHtml(u);
  const c = el.querySelector('.cost');
  if (c) c.textContent = fmt(cost) + (u.dmCost ? ' DM' : ''); // v2.8.21 ⑥
  el.classList.toggle('cant', u.dmCost ? (S.dm || 0) < cost : S.ep < cost);
  const d = el.querySelector('.desc');
  if (d) d.textContent = `${u.cps > 0 ? fmt(u.cps * globalMult()) + ' EP/s' : storageDesc(u)}`; // v3.0.3 后续①：storage desc 动态化（购后原地更新同步）
  el.classList.toggle('cant', S.ep < cost);
}

// ========== 渲染：线程强化（可叠加，成本升序） ==========
export function renderThreadShop(container) {
  threadContainer = container;
  container.innerHTML = '';
  threadItemEls.clear();
  const threadMods = UPGRADES.filter(u => THREAD_IDS.includes(u.id));
  // v3.4.7 反馈⑥：线程强化 7 件全部限购（maxLevel）后整组并入「设施」区尾部；
  // 「线程强化」标题仅当区内存在可无限购买的项时显示（当前恒隐藏）
  const threadTitle = document.getElementById('thread-title');
  if (threadTitle) threadTitle.hidden = !threadMods.some(u => !u.maxLevel);
  // v2.8.23 ①：线程强化链序按解锁门槛（base 升序）——原定义序（subsist1→subsist2→subsist3→cpu…）与门槛错位：
  // CPU（门槛 6e6）排在消耗三项之后，用户「该解锁的没解锁、不该同时解锁的一串弹」；base 为静态值（不随购买上浮），按 base 排序稳定
  const sorted = threadMods.slice().sort((a, b) => a.base - b.base);
  // v3.12.0 反馈①：线程强化取消渐进披露——仅 CPU/GPU 两项且都限购，
  // 原 K=p+1 链窗口把 0 级的 GPU 藏进「???」，玩家看不到 Lv.0/3、Lv.0/2 的等级上限。
  // 构造全可见 split，复用 renderChainedGroups 的分组 / 已购折叠能力；解锁门槛仍由 makeThreadItem 承担。
  const split = { visible: sorted, hiddenCount: 0, chainNextIdx: sorted.length, K: sorted.length };
  // v3.4.8 反馈⑦：「消耗优化」组随 5 个条目一并删除（见 upgrades.js），线程强化只剩「产出强化」
  renderChainedGroups(container, split, [
    { title: '补能间', test: () => true }, // v4.2.9 反馈④：原「产出强化」——CPU 超频 / GPU 加速（设施区尾部合并分组）
  ], makeThreadItem, (u, el) => threadItemEls.set(u.id, el), { verb: '升级' }); // v2.8.18 ③：已购终态收折叠
  applyGroupFold(container); // v4.0.9 反馈⑦：产出强化组支持收起（对齐研究点/效能建筑 rp-group-title）
  bindDelegate(container, (id) => {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) return;
    const wasOwned = (S.upgrades[u.id] || 0) > 0; // v2.3：首次购入推进已购前缀 → 链窗口刷新
    if (buyThreadUpgrade(u)) {
      updateThreadItem(u);
      if (!wasOwned) dirty.shop = true;
      save(S); // v2.7.1：购买即持久化（同上）
    }
    /* v2.8.2 反馈⑪：EP 不足不弹框 */
  });
}

function makeThreadItem(u) {
  const owned = S.upgrades[u.id] || 0;
  const unlocked = shopUnlocked(u);
  const div = document.createElement('div');
  div.dataset.buy = u.id;
  if (!unlocked) {
    div.className = 'item locked';
    const lv0 = u.maxLevel ? `Lv.0/${u.maxLevel}` : 'Lv.0';
    div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">${lv0}</span></div>` +
      `<div class="desc">${signedDesc(u.desc || '')}</div><div class="cost">${lockedHint(u)}</div>`;
    return div;
  }
  // v2.0.2 maxLevel：满级锁定——购买入口移除、卡片转满级态（对齐 storage 口径）
  if (maxedLevel(u)) {
    delete div.dataset.buy;
    div.className = 'item owned-item';
    div.title = '已满级：建筑数量受控，成长靠等级';
    div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">Lv.${Math.min(owned, u.maxLevel)}/${u.maxLevel} 满</span></div>
      <div class="desc">${signedDesc(storageDesc(u))}</div>
      <div class="cost mono">已满级</div>`;
    return div;
  }
  const cost = threadCost(u);
  const afford = S.ep >= cost;
  div.className = 'item' + (!afford ? ' cant' : '');
  div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">${levelCountHtml(u)}</span></div>
    <div class="desc">${signedDesc(storageDesc(u))}</div>
    <div class="cost mono">${fmt(cost)}</div>`;
  return div;
}

function updateThreadItem(u) {
  const el = threadItemEls.get(u.id);
  if (!el) return;
  const owned = S.upgrades[u.id] || 0;
  // v2.0.2 maxLevel：购后到达满级——原地转满级锁定态
  if (u.maxLevel && owned >= u.maxLevel) {
    delete el.dataset.buy;
    el.className = 'item owned-item';
    el.title = '已满级：建筑数量受控，成长靠等级';
    el.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">Lv.${Math.min(owned, u.maxLevel)}/${u.maxLevel} 满</span></div>
      <div class="desc">${signedDesc(storageDesc(u))}</div>
      <div class="cost mono">已满级</div>`;
    moveToOwnedFold(u, el); // v2.8.18 ③：移入折叠区
    return;
  }
  const cost = threadCost(u);
  const cnt = el.querySelector('.count');
  if (cnt) cnt.textContent = levelCountHtml(u);
  const c = el.querySelector('.cost');
  if (c) c.textContent = fmt(cost);
  el.classList.toggle('cant', S.ep < cost);
}

// ========== 渲染：探采平台（可叠加 + v1.3 D 采集页头） ==========
// v2.0.2：DM 展示修复——页头追加当前持有（当前 DM: X · 采集 +Y/min）
// v2.4：确定性产出——页头速率即实际到账速率（不再掷骰，删除「（期望）」标注）
function updateVehicleCollectHeader() {
  const el = document.getElementById('vehicle-collect');
  if (!el) return;
  const rate = vehicleDmPerMin();
  const enabled = converterEnabled('vehicles'); // v3.3.4 反馈①：与快捷开关/tick 同一状态源
  // v2.5.0 反馈①：页头去掉「当前 DM」——DM 余额已在顶栏常驻，面板里再写一遍只是噪音
  const flow = probeFlowPerSec();
  let info, tip;
  if (rate > 0) {
    // v3.3.8 反馈①：连续结算口径——不再出现「EP 不足，本周期跳过」；
    // 开着就一路扣到 EP 为 0，只标「EP 已耗尽 / DM 已满」这类结果态
    const dmShown = flow.dmPerSec;
    let reason = '';
    if (flow.dmFull) reason = '（DM 已满，暂停采集）';
    else if (flow.epEmpty) reason = '（EP 已耗尽，停止采集）';
    // v2.8.0 反馈①：统一成「消耗在前、产出在后」的两段式（与已购卡两行同口径）
    info = `-${fmt(flow.epPerSec)} EP/s  +${fmtDmPerSec(dmShown)} DM/s${reason}`;
    tip = `探采消耗 EP 换取深渊物质（当前每 1 DM 消耗 ${fmt(flow.epPerDm)} EP，随总载具数逐辆 ×${BALANCE.vehicles.epPerDmGrowth} 递增）\n`
      + `每辆摩托队/车队/轨道器/潜航器 6/12/30/60 DM/min；深渊鱼缸/集市/研究点可提升采集效率（不吃班组加成）\n`
      + `理论产能 ${fmtDmPerSec(flow.nominalDmPerSec)} DM/s = 基础 ${fmtDmPerSec(vehicleDmPerMin() / 60 / Math.max(1e-9, vehicleRateMult()))} × 加成 ${vehicleRateMult().toFixed(2)}×（研究/鱼缸/集市）\n`
      + `开启后持续扣 EP 直到归零（不设周期、不跳过）；DM 剩余容量 ${flow.room.toFixed(2)}，满仓后自动暂停采集\n`
      + (flow.nominalDmPerSec * 60 > dmCap()
        ? '⚠ 当前产能已超过 DM 存储上限：加成的边际收益为 0（只会更快满仓），可考虑少买载具或扩容星尘金库'
        : '');
  } else {
    info = ''; // v2.5.0 反馈①：无载具时不显示「当前 DM」，只留开关与说明
    tip = enabled ? '购买载具后自动采集深渊物质' : '探采已暂停：点击「已暂停」恢复采集（EP 消耗同步恢复）';
  }
  const dmFull = rate > 0 && S._dmFull && (S.dm || 0) >= dmCap() - 1e-9;
  // v3.3.4 反馈①：只建一次 DOM，之后原地改文本/class——原实现每次刷新都 innerHTML 重建，
  // 每秒重建一次按钮导致 hover 过渡反复重启（鼠标移上去闪烁）
  let infoEl = el.querySelector('.probe-info');
  if (!infoEl) {
    el.innerHTML = `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <span class="probe-info"></span><b class="probe-warn" style="color:var(--warn);display:none">DM 已满，采集暂停（星尘金库扩容可提升上限）</b>
        ${switchHtml({ on: enabled, attrs: 'data-probe-toggle="1" class="probe-toggle"', label: enabled ? '探采中' : '已暂停', aria: '探采开关' })}
      </div>`;
    infoEl = el.querySelector('.probe-info');
    const btn = el.querySelector('[data-probe-toggle]');
    if (btn) btn.addEventListener('click', () => {
      // v3.3.4 反馈①：统一走 setConverterEnabled（写 converterOn + _probeEnabled 镜像），
      // 避免「页头开关只改 _probeEnabled，而采购率读 converterOn」导致开启后仍不采集
      // v4.3.21 反馈⑤：快捷开关类操作全部静默（开关/下岗均不打日志）——下岗功能本身保留
      setConverterEnabled('vehicles', !converterEnabled('vehicles'));
      save(S); // v2.8.30 ②：开关即时落盘（刷新保持状态）
      updateVehicleCollectHeader();
      dirty.top = true;
    });
  }
  // v4.3.7 反馈③：探采未解锁（尚无载具）时不显示页头开关——
  // 原先整组随裂隙触发即显示（riftShown），载具数=0 时开关毫无作用却已可见，
  // 用户感知「探采还没解锁，转化开关就出现了」。converterUnlocked('vehicles') 即载具已购；
  // DOM 先建后控显隐（display:none），购入首辆载具同帧恢复显示，不需重建。
  const probeAllowed = converterUnlocked('vehicles');
  const probeBtn = el.querySelector('[data-probe-toggle]');
  if (probeBtn) probeBtn.style.display = probeAllowed ? '' : 'none';
  // v4.3.30 反馈①：滑块同步抽成一处——原实现在「未解锁」分支直接 return，
  //   开关文案/aria 会停在建 DOM 那一刻的旧值，与真实状态（converterOn）脱节。
  const syncProbeSwitch = () => {
    const tb2 = el.querySelector('[data-probe-toggle]');
    if (!tb2) return;
    const stateText = enabled ? '探采中' : '已暂停';
    const lbl2 = tb2.querySelector('.ui-switch-label');
    if (lbl2 && lbl2.textContent !== stateText) lbl2.textContent = stateText;
    tb2.classList.toggle('on', enabled);
    tb2.setAttribute('aria-checked', enabled ? 'true' : 'false');
  };
  syncProbeSwitch();
  if (!probeAllowed) {
    if (infoEl.textContent !== info) { infoEl.textContent = info; el.title = tip; }
    const warnEl2 = el.querySelector('.probe-warn');
    if (warnEl2) warnEl2.style.display = 'none';
    return;
  }
  if (infoEl.textContent !== info) { infoEl.textContent = info; el.title = tip; }
  const warnEl = el.querySelector('.probe-warn');
  if (warnEl) warnEl.style.display = dmFull ? '' : 'none';
  const tb = el.querySelector('[data-probe-toggle]');
  if (tb) tb.classList.remove('off'); // 旧「关闭态」类，滑块用 .on 表达，留一行兜底清掉
}

export function renderVehicles(container) {
  vehicleContainer = container;
  // v2.5 ①：探采平台 ← 深渊裂隙触发门控（首次裂隙出现解锁；旧档按 DM/RP 锚点兼容，不回退）
  const vehShown = riftShown(S);
  const vehTitle = document.getElementById('vehicle-title');
  if (vehTitle) vehTitle.style.display = vehShown ? '' : 'none';
  const vcEl = document.getElementById('vehicle-collect');
  if (vcEl) vcEl.style.display = vehShown ? '' : 'none';
  if (!vehShown) { container.innerHTML = ''; vehicleItemEls.clear(); return; }
  container.innerHTML = '';
  vehicleItemEls.clear();
  const vehicles = UPGRADES.filter(u => VEHICLE_IDS.includes(u.id));
  // v2.3.1 缺陷⑦修复：链序改定义序（原 1.15^n 成本上浮使已购载具漂移，同 renderShop 口径）
  const sorted = vehicles;
  // v2.3 渐进披露链：探采平台原本无任何锁定态——未购且在窗口内的条目以 ??? 占位
  // （其余用预览文案），未购且在窗口外不渲染。
  // v2.3.1 B3 修复（rev18 9.1 / R18-B3，回传明示裁定项）：链内下一项的未购载具
  // 必须渲染为真实可购卡——原实现把窗口内全部未购载具渲染为 ??? 占位卡（无
  // data-buy），链首外勤摩托队永不可购 → DM 锚点死锁（v2.3.0 即存在的既有缺陷）。
  // 修复取「与用户诉求最贴近、不引入死锁」方向：仅链内下一项解锁为可购卡，其余
  // 未购项仍 ??? 占位；链语义（K=p+1）不变。
  const split = chainSplit('vehicles', sorted, u => (S.upgrades[u.id] || 0) > 0, S);
  // v2.4.0 反馈②：链内下一项若属于「探采高级」（后三档载具）而星图未开，渲染门禁占位卡并截断链——
  //   让玩家在探采平台里就看到「后面还有，但要星图」，而不是莫名其妙买到一半没了。
  let chainBlocked = false;
  split.visible.forEach((u, i) => {
    if (chainBlocked) return;
    const owned = (S.upgrades[u.id] || 0) > 0;
    // B3 修复补充：可购判据 = 链内下一项（index === chainNextIdx，含链首 p=0）——
    // 链首必须可购否则链永不推进（v2.3.2 §5.2 链提示废除，本判据保留不动）。
    const isNext = i === split.chainNextIdx;
    if (!owned && isNext) {
      const advanced = VEHICLE_IDS.indexOf(u.id) > 0;
      const gate = advanced ? accessCheck('vehicle.advanced', S) : accessCheck('vehicle.buy', S);
      if (!gate.ok) {
        // v2.6.0（用户口径）：本章不可能解锁（星图之前）→ 链到此为止，不摆 ??? 占位；
        //   本章可达但前置未达（星图未开）→ 摆 ??? 门禁卡，玩家知道后面还有东西。
        chainBlocked = true;
        if (!advanced || accessStage('vehicle.advanced', S) !== 'hidden') container.appendChild(makeVehicleGateCard(gate.reason));
        return;
      }
    }
    const el = (owned || isNext) ? makeVehicleItem(u) : makeVehicleLockedCard(u);
    // v2.7.3：链内下一项未购可购卡也入 vehicleItemEls——否则 refreshShopAffordability
    // 灰态刷新覆盖不到它（EP 花掉后仍显示可点 → 点击才报 EP 不足）
    if (owned || isNext) vehicleItemEls.set(u.id, el);
    container.appendChild(el);
  });
  // v2.3.1 ⑤：探采平台单组不拆分，「展开更多」交互移除（K = p + 1 窗口足够）
  bindDelegate(container, (id) => {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) return;
    const wasOwned = (S.upgrades[u.id] || 0) > 0; // v2.3：首次购入推进已购前缀 → 链窗口刷新
    if (buyVehicle(u)) {
      updateVehicleItem(u); updateVehicleCollectHeader();
      if (!wasOwned) dirty.shop = true;
    }
    else shopToast(`EP 不足：${u.name} 需要 ${fmt(bulkCostCalc(u, 1))} EP`); // v3.12.0 反馈⑨：与实付同一真源
  });
  updateVehicleCollectHeader();
}

// v2.3：探采占位卡——窗口内非链内下一项的未购载具（复用 .item.locked 样式）；
// v2.3.1 B3：仅链内下一项可购；v2.3.2 §5.2：锁定感由本 ??? 卡承担（无购买入口）
function makeVehicleLockedCard(u) {
  const div = document.createElement('div');
  div.className = 'item locked';
  div.innerHTML = `<div class="name"><span>???</span></div>
    <div class="desc">${CHAIN_PREVIEW}</div>
    <div class="cost">—</div>`;
  return div;
}

// v2.4.0：探采高级（星图）门禁占位卡——把原因写在卡上，不暴露后续载具名字（保持 ??? 的探索感）
function makeVehicleGateCard(reason) {
  const div = document.createElement('div');
  div.className = 'item locked';
  div.innerHTML = `<div class="name"><span>???</span></div>
    <div class="desc">${reason}</div>
    <div class="cost">—</div>`;
  return div;
}

// v2.8.15：DM/s 格式化——极小数保留足够精度（0.0008 而非 0）
function fmtDmPerSec(v) {
  if (v <= 0) return '0';
  if (v < 0.01) return v.toFixed(4).replace(/\.?0+$/, '');
  return Number(v.toFixed(3)).toString();
}
function makeVehicleItem(u) {
  const owned = S.upgrades[u.id] || 0;
  const cost = bulkCostCalc(u, 1); // v3.12.0 反馈⑨：单一售价真源
  const afford = S.ep >= cost;
  const div = document.createElement('div');
  div.dataset.buy = u.id;
  div.className = 'item' + (!afford ? ' cant' : '');
  // v1.3 D：载具协议加成实时体现在描述里
  const protoMult = S.upgrades.dmprotocol ? BALANCE.vehicles.protocolMult : 1;
  if (protoMult > 1) div.title = '载具协议 ×1.5（DM 采集速率提升）'; // v2.8.30：协议加成移入悬浮，卡片主文案精简
  // v3.7.3 反馈⑥：载具卡不再出现「+X EP/s」——只陈述消耗（EP）与产出（DM）两行。
  // v2.3.2 反馈②：载具命名彩蛋输入框按缺陷口径移除（用户反馈「外勤摩托队旁异常输入框」），
  // 命名 input / change 事件 / name_vehicle 彩蛋触发零残留；外勤区域不再渲染任何 input 元素。
  // v2.8.30：探采卡文案精简为两行（消耗负红 / 产出正绿），障碍信息移除
  // v4.3.5 反馈⑥：未购卡不再显示「−X EP/s」消耗行——探采未启用前这些速率都不真实发生，
  //   用户反馈「载具未解锁但消耗含载具」（卡面速率被误读为当前消耗）；已购卡维持显示。
  const dmIdx = BALANCE.vehicles.ids.indexOf(u.id);
  const dmRate = dmIdx >= 0 ? BALANCE.vehicles.dmRates[dmIdx] : 0;
  // v3.3.6 反馈①：卡片单价与页头同口径——含「载具汇率 ×1.15^总载具数」与「班组/研究/鱼缸/集市乘区」；
  // 原卡片只显示基础单价（12.5 EP/s），页头却按 6600× 乘区显示 179.58M/s，两者差 6 个数量级
  const vehMult = vehicleRateMult();
  const probeEp = dmRate > 0 ? (dmRate * vehicleEpPerDm() * vehMult / 60) : 0;
  if (probeEp > 0 && owned) {
    div.title = `基础单价 ${Number((dmRate * BALANCE.vehicles.epPerDm / 60).toFixed(2))} EP/s × 汇率 ${fmt(vehicleEpPerDm() / BALANCE.vehicles.epPerDm)} × 加成 ${vehMult.toFixed(2)}× = ${fmt(probeEp)} EP/s（单辆；DM 满仓时按剩余容量结算，可能低于名义值）`;
  }
  const lines = owned
    ? `<div class="veh-line" style="color:var(--bad)">−${fmt(probeEp)} EP/s</div><div class="veh-line" style="color:var(--good)">+${fmtDmPerSec(dmRate * vehMult / 60)} DM/s</div>`
    : `<div class="veh-line" style="color:var(--bad)">−${fmt(probeEp)} EP/s</div><div class="veh-line" style="color:var(--good)">+${fmtDmPerSec(dmRate * vehMult / 60)} DM/s</div>`;
  div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count">×${owned}</span></div>
    <div class="desc">${lines}</div>
    <div class="cost mono">${fmt(cost)}</div>`;
  return div;
}

function updateVehicleItem(u) {
  const el = vehicleItemEls.get(u.id);
  if (!el) return;
  const owned = S.upgrades[u.id] || 0;
  const cost = bulkCostCalc(u, 1); // v3.12.0 反馈⑨：单一售价真源
  const cnt = el.querySelector('.count');
  if (cnt) cnt.textContent = '×' + owned;
  const c = el.querySelector('.cost');
  if (c) c.textContent = fmt(cost);
  el.classList.toggle('cant', S.ep < cost);
}

// ========== 渲染：深渊商店（一次性项：E 分区 + 购后 1s 移入折叠区） ==========
function dmOwnedCount() {
  return UPGRADES.filter(u => u.cat === 'dm' && S.upgrades[u.id]).length;
}

// v2.4.2：深渊商店不再显示当前 DM 余额（顶栏 h-dm 已常显；#dm-balance 展示移除）
export function renderDmShop(container) {
  dmContainer = container;
  // v2.5 ①：深渊商店分区 = 深渊裂隙触发门控（首次裂隙出现解锁；旧档按 DM/RP 锚点兼容，不回退）
  const dmTitle = document.getElementById('dm-shop-title');
  const dmShown = riftShown(S);
  if (dmTitle) dmTitle.style.display = dmShown ? '' : 'none';
  // v4.2.5 反馈①：标题显示时按 foldState 重放容器折叠态，清掉此前「越界折叠」残留的 none
  if (dmShown) container.style.display = foldDisplayFor(dmTitle);
  if (!dmShown) { container.innerHTML = ''; return; }
  container.innerHTML = '';
  dmItemEls.clear();
  // v2.6.0（用户口径）：三态——本章不可能解锁（星图之前）整块不显示，连标题一起收掉；
  //   到了本章但前置未达（星图未开）才留一张 ??? 门禁卡。
  const dmStage = accessStage('dm.shop', S);
  if (dmStage === 'hidden') {
    if (dmTitle) dmTitle.style.display = 'none';
    container.style.display = 'none';
    return;
  }
  container.style.display = foldDisplayFor(dmTitle);
  // v2.4.0 反馈②：深渊商店 = 探采高级，随星图解锁；本章可达但前置未达时给一张门禁卡
  const dmGate = accessCheck('dm.shop', S);
  if (!dmGate.ok) {
    const div = document.createElement('div');
    div.className = 'item locked';
    div.innerHTML = `<div class="name"><span>???</span></div><div class="desc">${dmGate.reason}</div><div class="cost">—</div>`;
    container.appendChild(div);
    return;
  }
  dmSection = buildOwnedSection('dm-shop', container, '解锁');
  const dmMods = UPGRADES.filter(u => u.cat === 'dm');
  // v2.3 渐进披露链：链序 = DM 价升序（原 avail 排序口径）；窗口内未购渲染，已购整表走折叠区永不隐藏
  const chainList = [...dmMods].sort((a, b) => a.dmCost - b.dmCost);
  const split = chainSplit('dm', chainList, u => !!S.upgrades[u.id], S);
  const owned = chainList.filter(u => S.upgrades[u.id]);
  // 已解锁区：按购入时间倒序（E 规范 3）
  owned.sort((a, b) => boughtOrderIndex(S, b.id) - boughtOrderIndex(S, a.id));
  for (const u of owned) {
    const div = document.createElement('div');
    div.className = 'item owned-item';
    div.innerHTML = ownedItemHtml(u.name, u.desc, '已解锁');
    dmSection.box.appendChild(div);
  }
  dmSection.updateCount(owned.length);
  // 可购区：沿链序（=可见集顺序）遍历，已购项跳过（它们只出现在折叠区）
  split.visible.forEach((u, i) => {
    if (S.upgrades[u.id]) return;
    const afford = (S.dm || 0) >= u.dmCost;
    const div = document.createElement('div');
    div.dataset.buy = u.id;
    div.className = 'item' + (!afford ? ' cant' : '');
    div.innerHTML = `<div class="name"><span>${u.name}</span></div><div class="desc">${u.desc}</div>
      <div class="cost mono" style="color:var(--purple)">${u.dmCost} DM</div>`;
    dmItemEls.set(u.id, div);
    container.appendChild(div);
  });
  // v2.3.1 ⑤：深渊商店单组不拆分，「展开更多」交互移除
  bindDelegate(container, (id, el) => {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) return;
    if (buyDmUpgrade(u)) {
      pushBoughtOrder(S, u.id);
      // 立即置为「已解锁」视觉，1s 后移入折叠区（E 规范 3）
      delete el.dataset.buy;
      el.className = 'item just-bought';
      el.innerHTML = ownedItemHtml(u.name, u.desc, '已解锁');
      scheduleMoveToOwned(el, dmSection.box, () => dmSection.updateCount(dmOwnedCount()));
      save(S);
    } else {
      shopToast(`深渊物质不足：${u.name} 需要 ${u.dmCost} DM`);
    }
  });
}

// ========== 渲染：离线升级（一次性项：E 分区；v1.3 修复——补上购买入口） ==========
let offSection = null;
let offChainSplit = null; // v2.3：离线链窗口缓存（购后判定是否需要结构性重入）

export function renderOfflineUpgrades(container) {
  if (!container) return;
  container.innerHTML = '';
  offSection = buildOwnedSection('off-upg', container, '解锁');
  // v4.3.5 反馈⑩：远程协作（offline1）未研究时整链隐藏——离线收益本体都未解锁，
  //   升级项先出现是本末倒置（用户反馈「远程协作未解锁但能升级离线效率」）。
  if (!hasTech('offline1')) {
    offSection.box.insertAdjacentHTML('beforeend', `<div class="off-upg" style="opacity:.55;cursor:default"><span style="color:var(--text-3)">研究科技「远程协作」后，这里开始提供离线效率与上限升级</span></div>`);
    offSection.updateCount(0);
    return;
  }
  const owned = OFF_UPGRADES.filter(o => S.offUpgrades[o.id]);
  // v2.3 渐进披露链：链序 = 定义序（与既有 req 链同构）；仅首屏窗口（first 3 ≥ n-1，
  // hiddenCount 恒 ≤1），不提供展开按钮；既有 req 置灰语义原样保留
  const split = chainSplit('offline', OFF_UPGRADES, o => !!S.offUpgrades[o.id], S);
  offChainSplit = split;
  const avail = split.visible.filter(o => !S.offUpgrades[o.id]).filter(o => !o.req || S.offUpgrades[o.req]);
  const locked = split.visible.filter(o => !S.offUpgrades[o.id] && o.req && !S.offUpgrades[o.req]);
  owned.sort((a, b) => boughtOrderIndex(S, b.id) - boughtOrderIndex(S, a.id));
  for (const o of owned) {
    const div = document.createElement('div');
    div.className = 'off-upg owned-item';
    div.innerHTML = `<span>${o.name} ✓</span><span style="color:var(--good)">已解锁</span>`;
    offSection.box.appendChild(div);
  }
  offSection.updateCount(owned.length);
  const renderAvail = (o, reqOk) => {
    const resOk = (S.rp || 0) >= o.cost && (S.ep || 0) >= (o.epCost || 0);
    const can = reqOk && resOk;
    const hint = !reqOk ? '（需先解锁前置）' : (!resOk ? '（RP/EP 不足）' : '');
    // v2.8.10：可升级高亮（accent 边框）、不可升级灰显
    return `<div class="off-upg" data-buy="${o.id}" style="${can ? 'cursor:pointer;border-color:var(--accent,#4a9eff)' : 'opacity:.5;cursor:not-allowed'}">
    <span>${o.name}<br><span style="color:var(--text-3)">${o.desc}${hint}</span></span>
    <span class="cost">${o.cost} RP + ${fmt(o.epCost || 0)} EP</span></div>`;
  };
  for (const o of avail) container.insertAdjacentHTML('beforeend', renderAvail(o, true));
  for (const o of locked) container.insertAdjacentHTML('beforeend', renderAvail(o, false));
  // v1.3 修复：离线升级此前没有任何购买监听（不可购买的死 UI），补容器级委托
  bindDelegate(container, (id, el) => {
    const o = OFF_UPGRADES.find(x => x.id === id);
    if (!o) return;
    if (buyOfflineUpgrade(o)) {
      pushBoughtOrder(S, o.id);
      // v2.3：链头推进（购入的是链内下一项）→ 窗口可能前移，整列表重入；
      // 非链头购入保持 v1.3 原地更新路径（1s 折叠区动画不破坏）
      const wasChainNext = offChainSplit && OFF_UPGRADES.indexOf(o) === offChainSplit.chainNextIdx;
      if (wasChainNext) { renderOfflineUpgrades(container); return; }
      delete el.dataset.buy;
      el.classList.add('just-bought');
      el.innerHTML = `<span>${o.name} ✓</span><span style="color:var(--good)">已解锁</span>`;
      scheduleMoveToOwned(el, offSection.box, () => offSection.updateCount(OFF_UPGRADES.filter(x => S.offUpgrades[x.id]).length));
    }
  });
}

// ========== 渲染：设施（v1.3 模块 B：一次性多级功能建筑，套 E 分区规范） ==========
let bldContainer = null;
let bldItemEls = new Map();  // id -> el（未满级建筑）
let bldSection = null;

export function buyBuilding(b) {
  // v3.0.7 反馈②：一次性设施不是「EP 换资源」转化项，不再受「产出不足」闸门拦截
  const lv = (S.buildings?.[b.id]) || 0;
  if (lv >= b.levels) return false;
  const cost = buildingCost(b, S, costMult());
  if (S.ep < cost) return false;
  S.ep -= cost; spendRes('ep', cost);
  S.buildings[b.id] = lv + 1;
  return true;
}

export function renderBuildings(container) {
  if (!container) return;
  bldContainer = container;
  // v2.3.1 ②（rev18 9.2）：设施分区门控——组长裁定 7698654240398511409：
  // anyBuilt ∨ milesDone[1e4]。1e4 与 tech.js ai_core 出现同拍（死锁同样消除）；
  // 设施四栋无里程碑门控（解锁即 EP 可购），「首栋解锁」语义贴 rev18 字面；
  // milesDone 单向持久标记，不随 EP 波动回隐藏。
  const anyBuilt = getBuildings().some(b => buildingLevel(b, S) >= 1);
  const bldShown = anyBuilt || !!(S.milesDone && S.milesDone[1e4]);
  const bldTitle = document.getElementById('bld-title');
  if (bldTitle) bldTitle.style.display = bldShown ? '' : 'none';
  // v4.2.7 反馈⑦：折叠绑定必须在提前 return 之前——旧实现绑定在函数末尾，设施尚未解锁
  //   （!bldShown）时首次渲染直接 return，标题永远拿不到 foldable-h3/箭头，解锁后虽然
  //   会再渲染，但若此后无 shop dirty 触发则箭头一直缺失，与其它分类标题格式不一致。
  if (bldTitle && !bldTitle.dataset.foldBound) {
    bldTitle.dataset.foldBound = '1';
    bindFoldToggle(bldTitle);
  }
  if (!bldShown) { container.innerHTML = ''; return; }
  container.innerHTML = '';
  bldItemEls.clear();
  bldSection = buildOwnedSection('bld-list', container, '建成');
  const buildings = getBuildings();
  const owned = buildings.filter(b => buildingMaxed(b, S));
  const avail = buildings.filter(b => !buildingMaxed(b, S));
  owned.sort((a, b) => boughtOrderIndex(S, b.id) - boughtOrderIndex(S, a.id));
  for (const b of owned) {
    const div = document.createElement('div');
    div.className = 'item owned-item';
    div.innerHTML = ownedItemHtml(b.name, b.desc[b.levels - 1], '已建成', `Lv.${b.levels}/${b.levels} 满`); // v3.4.9 ③：当前/上限写法统一
    bldSection.box.appendChild(div);
  }
  bldSection.updateCount(owned.length);
  // 可购区按当前级成本升序
  const sorted = [...avail].sort((a, b) => buildingCost(a, S, costMult()) - buildingCost(b, S, costMult()));
  for (const b of sorted) {
    const el = makeBldItem(b);
    bldItemEls.set(b.id, el);
    container.appendChild(el);
  }
  bindDelegate(container, (id, el) => {
    const b = getBuildings().find(x => x.id === id);
    if (!b) return;
    if (buyBuilding(b)) {
      pushBoughtOrder(S, b.id);
      const lv = buildingLevel(b, S);
      save(S);
      if (buildingMaxed(b, S)) {
        // 满级：1s 后移入「已建成」折叠区
        delete el.dataset.buy;
        el.className = 'item just-bought';
        el.innerHTML = ownedItemHtml(b.name, b.desc[b.levels - 1], '已建成', `Lv.${b.levels}/${b.levels} 满`); // v3.4.9 ③
        scheduleMoveToOwned(el, bldSection.box, () => bldSection.updateCount(getBuildings().filter(x => buildingMaxed(x, S)).length));
      } else {
        // 未满级：留在可购区原地更新等级/效果/成本
        updateBldItem(b);
      }
    } else {
      const lv = buildingLevel(b, S);
      /* v2.8.2 反馈⑪：EP 不足不弹框 */
    }
  });
  // v4.2.7 反馈⑦：折叠绑定已上移到函数开头（!bldShown 提前 return 之前），此处不再重复
}

// v3.0.8：设施卡存储文案同口径 → v3.0.9 反馈④：数据中心「EP 存储上限 +{本级增量}」，其余设施原样
function bldDesc(b) {
  const lv = buildingLevel(b, S);
  const text = b.desc[lv] || '';
  if (b.id !== 'datacenter') return text;
  try { const before = epStorageCap(); return text.replace(/EP 存储上限 \+[\d,]+/, `EP 存储上限 +${fmt(epCapAfterBuy('datacenter', 'building') - before)}`); }
  catch { return text; }
}
function makeBldItem(b) {
  const lv = buildingLevel(b, S);
  const cost = buildingCost(b, S, costMult());
  const afford = S.ep >= cost;
  const div = document.createElement('div');
  div.dataset.buy = b.id;
  div.className = 'item bld' + (!afford ? ' cant' : '');
  div.title = `一次性多级建筑（${b.levels} 级）：效果经线程状态机生效，不直接加 CPS`;
  div.innerHTML = `<div class="name"><span>${b.name}</span><span class="count mono">Lv.${lv}/${b.levels}</span></div>
    <div class="desc">${bldDesc(b)}</div>
    <div class="cost mono">${fmt(cost)} EP</div>`;
  return div;
}

function updateBldItem(b) {
  const el = bldItemEls.get(b.id);
  if (!el) return;
  const lv = buildingLevel(b, S);
  const cost = buildingCost(b, S, costMult());
  el.querySelector('.count').textContent = `Lv.${lv}/${b.levels}`;
  el.querySelector('.desc').textContent = bldDesc(b);
  el.querySelector('.cost').textContent = `${fmt(cost)} EP`;
  el.classList.toggle('cant', S.ep < cost);
}

// ========== 刷新（每秒快刷，不重建 DOM；v2.1 R4 口径延续） ==========
// v4.2.X：refreshAllShop 死导出已删除（全仓零调用，各 tab 走自己的 registerPanel 渲染）。

export function refreshShopAffordability() {
  if (!shopContainer) return;
  // v2.4.2：深渊商店余额展示已移除（顶栏 h-dm 常显），不再每帧同步
  let unlockedNow = false;
  for (const [id, el] of shopItemEls) {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) continue;
    // v3.12.6 ⑧：锁定卡既不刷灰态也不刷价格（否则会把隐藏数值写进 ??? 卡）；
    //   同时检测「条件已满足但卡片还停在 ???」——补一次整表重渲染。
    //   此前这种卡会永久停在 locked（点击被拦），饵料仓库卡死 = PT 永远解锁不了。
    if (el.classList.contains('locked')) {
      if (shopUnlocked(u)) unlockedNow = true;
      continue;
    }
    if (maxedLevel(u)) continue; // v2.0.2：满级锁定项不参与灰态刷新
    const cost = bulkCostCalc(u, 1); // v2.3.1 ⑥：倍率移除，固定 ×1
    el.classList.toggle('cant', S.ep < cost);
    // v2.8.7：成本数字随 costMult 变化同步（议价坊族购买后即时生效，不再依赖切 tab 重渲染）
    const c = el.querySelector('.cost');
    if (c) c.textContent = fmt(cost);
  }
  if (unlockedNow) { refreshShopChain(); return; }
  for (const [id, el] of threadItemEls) {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) continue;
    if (maxedLevel(u)) continue; // v2.0.2 maxLevel：满级项不参与灰态与显示价刷新
    const cost = threadCost(u); // v2.0.2 复验 P0 修复：cache 走钳制口径，灰态与实扣一致
    // v2.6.5 ③：防抖——灰态不变则跳过 class 写入（消除 hover 抖动）
    const cant = S.ep < cost;
    if (el.classList.contains('cant') !== cant) el.classList.toggle('cant', cant);
    const c = el.querySelector('.cost');
    if (c && c.textContent !== fmt(cost)) c.textContent = fmt(cost); // v2.8.25：thread 成本显示同步（含钳制动态价）
  }
  // v2.8.25 ④：探采平台（遗物 tab）灰态/成本同步——此前仅购后单卡刷新，EP 变化（其他购买/收入）不刷新 → 图二「EP 不够还显示可购买」
  for (const [id, el] of vehicleItemEls) {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) continue;
    const cost = bulkCostCalc(u, 1); // v3.12.0 反馈⑨：与实付同一真源
    el.classList.toggle('cant', S.ep < cost);
    const c = el.querySelector('.cost');
    if (c) c.textContent = fmt(cost);
  }
  for (const [id, el] of dmItemEls) {
    const u = UPGRADES.find(x => x.id === id);
    if (!u) continue;
    el.classList.toggle('cant', (S.dm || 0) < u.dmCost);
  }
  // v2.8.26 ④：RP 加成组（研究点 tab）灰态/成本同步——此前 RP 变化后不刷新（「到处都出现」可购判断问题之一）
  for (const [id, el] of rpFamilyItemEls) {
    const u = (BALANCE.buildingsV21 || []).find(x => x.id === id);
    if (!u) continue;
    const cost = rpFamilyCost(u);
    el.classList.toggle('cant', (S.rp || 0) < cost);
    const c = el.querySelector('.cost');
    if (c && c.textContent !== fmt(cost) + ' RP') c.textContent = fmt(cost) + ' RP';
  }
  // v1.3 B：设施灰态快刷
  const buildings = getBuildings();
  for (const [id, el] of bldItemEls) {
    const b = buildings.find(x => x.id === id);
    if (!b) continue;
    el.classList.toggle('cant', S.ep < buildingCost(b, S, costMult()));
  }
  // v2.1：效能建筑灰态 + 价格同步（含 30% 钳制动态价，显示价=实扣价恒成立）
  for (const [id, el] of v21ItemEls) {
    const b = V21_BUILDINGS.find(x => x.id === id);
    if (!b) continue;
    if (!v21UnlockedMark(b)) { el.classList.toggle('cant', S.ep < v21BuildingCost(b)); continue; } // v2.8.8：纯 EP
    if (v21Maxed(b, S)) continue;
    const cost = v21BuildingCost(b);
    el.classList.toggle('cant', S.ep < cost);
    const c = el.querySelector('.cost');
    if (c) c.textContent = `${fmt(cost)} EP`;
  }
  // v2.2：岔路口三栋 EP 灰态 + 族升级 RP 灰态（1s 快刷，不重建 DOM）
  for (const [id, el] of crossroadItemEls) {
    if (crossroadOwned(id, S)) continue;
    el.classList.toggle('cant', S.ep < 3e5);
  }
  for (const [key, el] of familyItemEls) {
    const fam = key.split(':')[0];
    const cfg = BALANCE.familyUpgradeTiers[fam];
    if (!cfg) continue;
    const cur = (S.familyUpgrades || {})[fam] || 0;
    if (cur >= cfg.tiers.length) continue;
    const next = cfg.tiers[cur];
    el.classList.toggle('cant', S.rp < next.rp || Object.keys(S.milesDone || {}).length < next.milestone);
  }
  // v2.8.26：研究点「RP 加成」组灰态每秒刷新（此前仅渲染时判断——同 tab 内买研究升级后 RP 减少，RP 加成卡仍亮）
  for (const [id, el] of rpFamilyItemEls) {
    const u = (BALANCE.buildingsV21 || []).find(x => x.id === id);
    if (!u) continue;
    const cost = rpFamilyCost(u);
    el.classList.toggle('cant', S.rp < cost);
    const c = el.querySelector('.cost');
    if (c) c.textContent = `${fmt(cost)} RP`;
  }
  // v1.3 D：采集页头期望值随载具数变化（1s 节奏足够）
  updateVehicleCollectHeader();
}


// ========== 渲染：v2.1 效能建筑（科技=钥匙，成长靠等级，数量受控红线） ==========
let v21Container = null;
let v21ItemEls = new Map();  // id -> el（未解锁 / 已解锁未满级）
let v21Section = null;

function keyTechName(id) {
  const t = getTechs().find(x => x.id === id);
  return t ? t.name : id;
}

export function buyUnlockV21(b) {
  if (S.unlockedBuildings && S.unlockedBuildings[b.id]) return false;
  // 三重门控中的钥匙与里程碑必须先满足（RP 门控由本函数自身承担）
  if (b.unlockTech && BALANCE.v21KeyTechs.includes(b.unlockTech) && !S.tech[b.unlockTech]) {
    shopToast(`需先研究钥匙科技「${keyTechName(b.unlockTech)}」`); return false;
  }
  const m = unlockMilestoneV21(b);
  if (m && Object.keys(S.milesDone || {}).length < m) {
    shopToast(`需先达成里程碑 ${m}`); return false;
  }
  const cost = v21BuildingCost(b); // v2.8.8：纯 EP 购买（解锁+首级），去除 RP 解锁+EP 升级混合支付
  if (S.ep < cost) { shopToast(`EP 不足：${b.name} 需要 ${fmt(cost)} EP`); return false; }
  S.ep -= cost; spendRes('ep', cost);
  S.unlockedBuildings[b.id] = true;
  S.buildings[b.id] = 1;
  return true;
}

export function buyV21Building(b) {
  const lv = v21Level(b.id, S);
  if (lv >= capOf(b, S)) return false; // v2.2：动态上限（族升级扩展）
  const cost = v21BuildingCost(b);
  if (S.ep < cost) return false;
  S.ep -= cost; spendRes('ep', cost);
  S.buildings[b.id] = lv + 1;
  return true;
}

function v21UnlockedMark(b) { return !!(S.unlockedBuildings && S.unlockedBuildings[b.id]); }

// v3.0.8：效能建筑扩容项同样走「EP 存储上限 +{购买后总量}」单行口径（多效果建筑保留其他效果文字）
// v3.4.5 反馈③：原 D 组多效果建筑（深渊蓄能池/共鸣回廊/深渊凝析塔）随「存储与续航」整组删除，映射清空
const V21_CAP_EXTRA = {};
function v21HasCapAdd(b) {
  const fxs = Array.isArray(b.fx) ? b.fx : (b.fx ? [b.fx] : []);
  return fxs.some(f => f.key === 'capAdd');
}
function v21Desc(b) {
  if (!v21HasCapAdd(b)) return b.desc;
  try { const before = epStorageCap(); return `EP 存储上限 +${fmt(epCapAfterBuy(b.id, 'building') - before)}${V21_CAP_EXTRA[b.id] || ''}`; } // v3.0.9 反馈④：总量→变化量
  catch { return b.desc; }
}
function makeV21Item(b) {
  const div = document.createElement('div');
  div.dataset.v21 = b.id;
  if (!v21UnlockedMark(b)) {
    const cost = v21BuildingCost(b);
    div.className = 'item v21 lock-card';
    div.title = '效能建筑：纯 EP 购买（需对应里程碑）；等级成长，数量受控';
    let gate = '';
    if (b.unlockTech && BALANCE.v21KeyTechs.includes(b.unlockTech) && !S.tech[b.unlockTech]) gate += `需钥匙「${keyTechName(b.unlockTech)}」· `;
    const m = unlockMilestoneV21(b);
    if (m && Object.keys(S.milesDone || {}).length < m) gate += `需里程碑 ${m} · `;
    if (gate) div.classList.add('locked');
    const lockCap = capOf(b, S); // v3.4.7 反馈⑤：锁卡也亮出级制上限，杜绝「以为能无限买」
    // v3.4.9 反馈③：锁卡也在 count 位写「当前/上限」（0/5），与可购卡/满级卡同口径，
    //   原先 count 位放价格、上限靠 desc 里「限 5 级」补一句，三种状态三种写法，玩家读不出来还剩几级
    const capText = isFinite(lockCap) ? `Lv.0/${lockCap}` : 'Lv.0';
    div.innerHTML = `<div class="name"><span>${b.name}</span><span class="count mono">${capText}</span></div>
      <div class="desc">${v21Desc(b)}</div>
      <div class="cost mono">${gate}${fmt(cost)} EP</div>`;
  } else {
    const lv = v21Level(b.id, S);
    const cost = v21BuildingCost(b);
    const afford = S.ep >= cost;
    div.className = 'item v21' + (!afford ? ' cant' : '');
    const cap = capOf(b, S); // v2.2：动态上限（族升级扩展后满级数随之上升）；v2.4：unlimited 建筑返回 Infinity
    const finite = isFinite(cap);
    div.title = finite ? `族内封顶：建筑数量受控（${cap} 级满，当前 Lv.${lv}）` : `无限升级：成本递增、后期性价比递减（当前 Lv.${lv}）`;
    div.innerHTML = `<div class="name"><span>${b.name}</span><span class="count mono">${finite ? `Lv.${lv}/${cap}` : `Lv.${lv}`}</span></div>
      <div class="desc">${v21Desc(b)}</div>
      <div class="cost mono">${fmt(cost)} EP</div>`;
  }
  return div;
}

export function refreshV21Item(b) { updateV21Item(b); } // v2.6.6 ③：AI/混沌购建后单卡原地刷新（不整面板重建）

function updateV21Item(b) {
  const el = v21ItemEls.get(b.id);
  if (!el) return;
  const lv = v21Level(b.id, S);
  const cost = v21BuildingCost(b);
  const cap = capOf(b, S);
  const cnt = el.querySelector('.count');
  if (cnt) cnt.textContent = isFinite(cap) ? `Lv.${lv}/${cap}` : `Lv.${lv}`; // v2.4 无限建筑显示无上限
  const c = el.querySelector('.cost');
  if (c) c.textContent = `${fmt(cost)} EP`;
  const d = el.querySelector('.desc');
  if (d) d.textContent = v21Desc(b); // v3.0.8：扩容项购后同步「EP 存储上限 +总量」
  el.classList.toggle('cant', S.ep < cost);
}

function v21RealList() { return V21_BUILDINGS.filter(b => b.via !== 'upgrade'); } // 镜像项走升级商店；v3.1.1 反馈⑧：组 D 六座扩容建筑接回「存储与扩容」分区（v2.8.27 移除后一直无购买入口）

// v2.3.1 ⑤（rev18 9.3）：效能建筑 cat 分组显示名（研发命名，回填设计文档 9.3 表）。
// v3.4.2 反馈②「分类太细没必要」：原 A/C/D/E/F/G/H/I 八组（链序窗口内常出现一组一卡的碎标题）
// 合并为三大组 + 命运誓言 + 兜底「其他」；组序 = 大组声明序。
const V21_GROUPS = [
  // v3.12.13 反馈①：原「产出与效率」含 A/C/E/I 四轴共 23 项，严重臃肿。拆分为更聚焦的小组：
  // v4.2.9 反馈⑤：「产出与效率」→「锅炉房」（用户口径：效能建筑组名用地标化名称，与「补能间」配套）
  { title: '锅炉房', cats: ['A'] },                // 全局乘数（原 A 轴）
  { title: '成本折扣',   cats: ['C'] },            // v3.12.13 反馈①：从「产出与效率」移出（成本优化轴）
  { title: '线程与职级', cats: ['E', 'I'] },       // v3.12.13 反馈①：从「产出与效率」移出（线程与薪资 + 职级强化）
  // v3.4.5 反馈③：删除「存储与续航」组（原 D 上限扩容 + G 离线续航）——
  // EP 上限走升级商店（存储节点/备用粮仓/深井仓储）+ 三仓库，离线续航走离线升级（off_eff1~3 / off_cap1~2）。
  { title: '研究与事件', cats: ['F', 'H'] },           // RP 加成 / 事件与项目
  { title: '命运誓言', cats: ['X'] },
];

// v3.12.13 反馈②：效能建筑分组收起/展开——复刻研究点 rp-group-title 的交互与定位
// （箭头居标题左侧、整行可点、会话级折叠态），与「设施」分区折叠一致的观感。
// 仅改分组显示，不触碰底层建筑数据或购买公式。
// v4.0.9 反馈⑦：通用化为 applyGroupFold——「产出强化」（线程区）接入同一范式，
// 折叠态共用 foldState（会话级，不落盘），key = 标题文本；sibling 停止条件扩到
// h3 / rp-group-title，避免同面板混排分区标题（设施 h3）时越界隐藏。
let foldState = {};
function isFoldStop(el) {
  return el.classList.contains('group-title') || el.classList.contains('rp-group-title') || el.tagName === 'H3';
}
function applyGroupFold(container) {
  if (!container) return;
  const titles = Array.from(container.querySelectorAll('.group-title'));
  for (const t of titles) {
    if (t.dataset.v21FoldBound) continue; // 整面板重建后元素为新建，不会带此标记
    t.dataset.v21FoldBound = '1';
    const key = t.textContent.trim();
    t.classList.add('rp-group-title'); // 复用研究点分组折叠样式（箭头居左 + 整行可点）
    t.dataset.rpFold = key;
    const arrow = document.createElement('span');
    arrow.className = 'rp-fold-arrow';
    arrow.textContent = foldState[key] ? '▶' : '▼';
    t.prepend(arrow);
    t.addEventListener('click', () => {
      foldState[key] = !foldState[key];
      arrow.textContent = foldState[key] ? '▶' : '▼';
      let sib = t.nextElementSibling;
      while (sib && !isFoldStop(sib)) {
        sib.style.display = foldState[key] ? 'none' : '';
        sib = sib.nextElementSibling;
      }
    });
    if (foldState[key]) {
      let sib = t.nextElementSibling;
      while (sib && !isFoldStop(sib)) {
        sib.style.display = 'none';
        sib = sib.nextElementSibling;
      }
    }
  }
}
// v3.12.13 时期名称，v4.0.9 反馈⑦ 起由 applyGroupFold 承担
const applyV21GroupFold = applyGroupFold;

// v4.0.9 反馈⑦：静态 h3 分区标题（如「设施」）接入同一收起交互——
// 标题为 index.html 静态元素，绑定一次（dataset.foldBound 防重）；折叠目标是
// 标题的后续兄弟节点。可见的 h3 是分区边界（停止）。
// v4.2.9 反馈③：隐藏的分区标题（线程强化/效能建筑，v3.4.7 反馈⑥ 恒隐藏的
// 合并分区壳）同样作为边界停止——旧实现「跳过继续收」把 #thread-shop/
// #v21-building-list 两个容器连带收起（用户实测：收起「设施」连「产出强化
// （补能间）/产出与效率（锅炉房）」一起消失，且再点设施标题只恢复 building-list，
// 隐藏 h3 转显后残留 display:none 永不可见）。改为：任何 h3（无论可见性）都
// 构成边界，折叠只收本分区容器；隐藏 h3 自身有自己的门控（display 由
// renderThreadShop/renderV21Buildings 管理），折叠不改写它。
// v4.2.5 反馈①：导出 bindFoldToggle——研究点（晋升 RP 加成/族升级）、科技树（裂隙等级）、
// 遗物（深渊商店）的纯类目 h3 统一接入同一折叠范式；带数据行的页级标题（科技树/永恒矩阵/
// 探采平台）不接，保持页级观感。
function foldSiblings(titleEl, hide) {
  let sib = titleEl.nextElementSibling;
  while (sib) {
    if (sib.tagName === 'H3') break; // v4.2.9 反馈③：隐藏 h3 也是边界（不再跳过继续收）
    sib.style.display = hide ? 'none' : '';
    sib = sib.nextElementSibling;
  }
}
export function bindFoldToggle(titleEl) {
  const key = 'h3:' + titleEl.textContent.trim();
  titleEl.dataset.foldKey = key; // v4.2.5 反馈①：渲染器重放折叠态用（prepend 箭头后 textContent 变化，不能现算）
  const arrow = document.createElement('span');
  arrow.className = 'rp-fold-arrow';
  arrow.textContent = foldState[key] ? '▶' : '▼';
  titleEl.prepend(arrow);
  titleEl.classList.add('foldable-h3');
  titleEl.addEventListener('click', () => {
    foldState[key] = !foldState[key];
    arrow.textContent = foldState[key] ? '▶' : '▼';
    foldSiblings(titleEl, foldState[key]);
  });
  if (foldState[key]) foldSiblings(titleEl, true);
}

// v4.2.5 反馈①：分区标题由隐藏转显示时，其列表容器可能残留此前「越界折叠」写入的
// display:none（如收起「晋升 RP 加成」时「族升级」标题彼时隐藏不构成边界，其列表被连带
// 收起；族升级后来解锁、标题显示，若不清残留 none 则内容永不可见）。渲染器在标题显示时
// 按本区自身 foldState 重放：本区被折叠保持 none，未折叠恢复 ''（回到 CSS 类定义的布局）。
export function foldDisplayFor(titleEl) {
  const key = titleEl && titleEl.dataset ? titleEl.dataset.foldKey : null;
  return key && foldState[key] ? 'none' : '';
}

export function renderV21Buildings(container) {
  if (!container) return;
  v21Container = container;
  // v2.5：效能建筑分区保持 RP 锚点（EP 首次溢出解锁 RP 后开放；需求①只改探采平台/深渊商店 → 裂隙门控）
  const v21Shown = anchorShown('rp', S);
  const v21Title = document.getElementById('v21-title');
  // v3.4.7 反馈⑥：效能建筑全部族内封顶后整组并入「设施」区尾部；标题仅当存在可无限购买的项时显示（当前恒隐藏）
  if (v21Title) v21Title.style.display = (v21Shown && v21RealList().some(b => b.unlimited)) ? '' : 'none';
  if (!v21Shown) { container.innerHTML = ''; v21ItemEls.clear(); return; }
  container.innerHTML = '';
  v21ItemEls.clear();
  v21Section = buildOwnedSection('v21-bld-list', container, '满级'); // v2.8.18：verb 去重复「已」
  const real = v21RealList();
  const maxed = real.filter(b => v21Maxed(b, S));
  maxed.sort((a, b) => boughtOrderIndex(S, b.id) - boughtOrderIndex(S, a.id));
  for (const b of maxed) {
    const div = document.createElement('div');
    div.className = 'item owned-item';
    div.title = '族内封顶：建筑数量受控，成长靠等级';
    div.innerHTML = ownedItemHtml(b.name, v21Desc(b), '已满级', `Lv.${capOf(b, S)}/${capOf(b, S)} 满`); // v2.2 动态上限 // v3.4.9 ③：数量受限项统一「当前/上限」
    v21Section.box.appendChild(div);
  }
  v21Section.updateCount(maxed.length);
  // 可购区：已解锁未满级按当前级成本升序置前；未解锁按解锁 RP 价升序殿后
  const avail = real.filter(b => !v21Maxed(b, S));
  const open = avail.filter(v21UnlockedMark);
  // v4.3.31 反馈③：里程碑未达的项**不进入链序**——第一章买完 3 栋 m0 建筑后，
  //   链条原本会把「下一项」机会感知器（里程碑 5 / cps 1e6）露出来，造成「第一章就解锁了
  //   里程碑 5 的内容」。里程碑达成数按 milesDone 计（与 unlockMilestoneV21 同源）；
  //   已解锁/已拥有项走 open 分支不受影响（老档不回退），达成里程碑后该卡自然回到链条里。
  const milesAchieved = Object.keys(S.milesDone || {}).length;
  const locked = avail.filter(b => !v21UnlockedMark(b) && milesAchieved >= unlockMilestoneV21(b));
  open.sort((a, b) => v21BuildingCost(a) - v21BuildingCost(b));
  locked.sort((a, b) => v21BuildingCost(a) - v21BuildingCost(b)); // v2.8.8：纯 EP 成本排序
  // v2.3.1 ⑤（rev18 9.3）：链序 = 可购区既有序（open 前 locked 后）；窗口 K = p + 1，
  // 已解锁=已购永不隐藏；按 cat 分组渲染（分组纯显示不拆链，组内可见 0 项整组不渲染）
  const chainList = [...open, ...locked];
  const split = chainSplit('v21', chainList, b => v21UnlockedMark(b), S);
  const groups = [
    ...V21_GROUPS.map(g => ({ title: g.title, test: b => g.cats.includes(b.cat || '') })),
    { title: '其他', test: () => true }, // 兜底组：未命中 cat 谓词的条目归入，条目永不丢
  ];
  renderChainedGroups(container, split, groups, makeV21Item, (b, el) => v21ItemEls.set(b.id, el));
  bindV21Delegate(container);
  applyV21GroupFold(container); // v3.12.13 反馈②：分组收起/展开（对齐研究点 rp-group-title）
}

function bindV21Delegate(container) {
  if (!container || container.dataset.v21Delegated) return;
  container.dataset.v21Delegated = '1';
  container.addEventListener('click', (e) => {
    const el = e.target.closest('[data-v21]');
    if (!el || !container.contains(el)) return;
    const b = V21_BUILDINGS.find(x => x.id === el.dataset.v21);
    if (!b) return;
    if (!v21UnlockedMark(b)) {
      if (el.classList.contains('locked')) return; // v2.5.4 ②：前置未满足（钥匙/里程碑）卡片整体禁点
      if (buyUnlockV21(b)) {
        pushBoughtOrder(S, b.id);
        save(S);
        renderV21Buildings(container); // 解锁->升级态结构性切换（低频，整面板重入）
      }
    } else if (buyV21Building(b)) {
      pushBoughtOrder(S, b.id);
      save(S);
      if (v21Maxed(b, S)) {
        delete el.dataset.v21;
        el.className = 'item just-bought';
        el.title = '族内封顶：建筑数量受控，成长靠等级';
        el.innerHTML = ownedItemHtml(b.name, v21Desc(b), '已满级', `Lv.${capOf(b, S)}/${capOf(b, S)} 满`); // v2.2 动态上限 // v3.4.9 ③
        scheduleMoveToOwned(el, v21Section.box, () => v21Section.updateCount(v21RealList().filter(x => v21Maxed(x, S)).length));
      } else {
        updateV21Item(b);
      }
    } else {
      const lv = v21Level(b.id, S);
      /* v2.8.2 反馈⑪：EP 不足不弹框 */
    }
  });
}


// ========== v2.2 命运的岔路口（三栋互斥定向建筑；open 不买是合法中立路径） ==========
let crossroadContainer = null;
let crossroadItemEls = new Map(); // id -> el（open 态可购三栋）

// 购买钩子：loadStoryline 全库调用点之一（另一处 main.ensureStorylineRuntime；PM 定稿断言 2 新口径）。
// 落账字段集与 migrateSave v4→v5 迁移合成完全同源：buildings[id]=1 + storyline + crossroad='locked' + crossroadLockedBy。
export function buyCrossroadBuilding(id) {
  const b = crossroadById(id);
  if (!b) return false;
  if (!accessCheck('shop.crossroad', S).ok) return false; // v2.3.0：状态机门控（唯一合法入口；inactive 隐藏 / locked 已立誓）
  if (crossroadOwned(id, S)) return false;        // 1 级封顶
  const cost = 3e5;                                // 固定价（PM §2.2：不乘 costMult、不受 30% 钳制）
  if (S.ep < cost) return false; // v2.8.2 反馈⑪：EP 不足不弹框
  S.ep -= cost; spendRes('ep', cost);
  S.buildings[id] = 1;
  const line = BALANCE.crossroadToLine[id];
  if (loadStoryline(line)) {
    lockStorylineSwitch();
    S.storyline = line;
    S.crossroad = 'locked';
    S.crossroadLockedBy = id;
    S.vowPolicyBoost = true; // v2.8.6 B2a：立誓——本局政策正向幅度 +5%
    save(S);
    // v2.2 组长裁定（评论 7698335062311341299 选项③）：立誓 toast 附 5X 章名+文案一次性播报——
    // 5X 章在剧情条上被 6X 遮蔽（currentChapter 取最后满足章），其叙事由本 toast 承接，随购买路径唯一触发（只播一次）
    const pkg = getStorylinePackage(line);
    const ch5 = pkg?.data?.chapters?.append?.find((c) => /^5[ABC]$/.test(c.id));
    let msg = `已立誓：${pkg?.name || b.name}——本轮锁定该命运线，转生后岔路口将重新开放，可再次选择`;
    if (ch5) msg += `\n【${ch5.name}】${ch5.desc}`;
    shopToast(msg);
    log(msg.split('\n')[0], 'good'); // v2.8.15：命运选择内容同步写入系统日志（弹窗内容）
    dirty.shop = true; dirty.tech = true; dirty.story = true;
    return true;
  }
  // loadStoryline 失败（理论不可达）：回滚扣款，保持状态机不被污染
  S.ep += cost;
  delete S.buildings[id];
  return false;
}

export function renderCrossroadBuildings(container) {
  if (!container) return;
  crossroadContainer = container;
  crossroadItemEls.clear();
  // inactive：第五章前分区整体隐藏（标题+列表，状态机门控，不走 RP/钥匙三重门控）
  const crTitle = document.getElementById('crossroad-title');
  if (crTitle) crTitle.style.display = (S.crossroad === 'inactive') ? 'none' : '';
  if (S.crossroad === 'inactive') { container.innerHTML = ''; return; }
  container.innerHTML = '';
  const vowName = S.crossroadLockedBy ? (crossroadById(S.crossroadLockedBy)?.name || S.crossroadLockedBy) : null;
  for (const b of CROSSROAD_BUILDINGS) {
    const div = document.createElement('div');
    div.dataset.crossroad = b.id;
    if (S.crossroad === 'locked') {
      if (crossroadOwned(b.id, S)) {
        div.className = 'item v21 owned-item';
        div.title = '已立誓：本轮锁定该命运线（转生后可重新选择）';
        div.innerHTML = `<div class="name"><span>${b.name}</span><span class="count mono">已立誓</span></div>
          <div class="desc">${v21Desc(b)}</div>
          <div class="cost mono" style="color:var(--purple)">✦ 命运已定</div>`;
      } else {
        div.className = 'item v21 cant';
        div.title = `已被「${vowName}」封印：本局无法再立其他誓`;
        div.innerHTML = `<div class="name"><span>${b.name}</span><span class="count mono" style="color:var(--text-3)">封印</span></div>
          <div class="desc">${v21Desc(b)}</div>
          <div class="cost mono" style="color:var(--text-3)">已被 ${vowName} 封印</div>`;
      }
    } else {
      // open：三栋同显可购，明示互斥
      const afford = S.ep >= 3e5;
      div.className = 'item v21' + (!afford ? ' cant' : '');
      div.title = '三选一立誓：购买任意一栋后其余两栋封印；不买则保持中立（可走到终章）';
      div.innerHTML = `<div class="name"><span>${b.name}</span><span class="count mono">1 级封顶</span></div>
        <div class="desc">${v21Desc(b)}</div>
        <div class="cost mono">${fmt(3e5)} EP · 三选一</div>`;
      crossroadItemEls.set(b.id, div);
    }
    container.appendChild(div);
  }
  bindCrossroadDelegate(container);
}

function bindCrossroadDelegate(container) {
  if (!container || container.dataset.crossroadDelegated) return;
  container.dataset.crossroadDelegated = '1';
  container.addEventListener('click', (e) => {
    const el = e.target.closest('[data-crossroad]');
    if (!el || !container.contains(el)) return;
    if (buyCrossroadBuilding(el.dataset.crossroad)) {
      renderCrossroadBuildings(container); // open→locked 结构性切换（低频，整分区重入）
    }
  });
}

// ========== v2.2 族升级（扩容族/产出族动态上限；跨转生保留） ==========
let familyContainer = null;
let familyItemEls = new Map(); // familyKey -> el

// PM 终稿 7698334831112899877 白名单口径：产出族 = 组E 非锚点 3 座（coop_hall/eco_battery/eco_battery_2），组B 整组不开放
// v2.4：扩容族（组D）随 KG 模式改造移除——扩容类建筑已无限升级，族升级档位失去钳制对象
// v2.8.3：文案通俗化——说清这三座建筑是什么、买了得到什么
const FAMILY_LABELS = { output: '产出族扩容' }; // v2.8.8：长文案拆入各档位 desc，标签精简

export function buyFamilyUpgrade(familyKey) {
  const cfg = BALANCE.familyUpgradeTiers[familyKey];
  if (!cfg) return false;
  const cur = (S.familyUpgrades || {})[familyKey] || 0;
  if (cur >= cfg.tiers.length) return false; // 已满档
  const next = cfg.tiers[cur];
  const mDone = Object.keys(S.milesDone || {}).length;
  if (mDone < next.milestone) { shopToast(`需先达成里程碑 ${next.milestone}`); return false; }
  if (S.rp < next.rp) { shopToast(`RP 不足：${FAMILY_LABELS[familyKey]} T${cur + 1} 需要 ${fmt(next.rp)} RP`); return false; }
  S.rp -= next.rp;
  S.familyUpgrades = S.familyUpgrades || {};
  S.familyUpgrades[familyKey] = cur + 1;
  save(S);
  shopToast(`族升级完成：${FAMILY_LABELS[familyKey]} → T${cur + 1}（等级上限 +${next.addCap}）`);
  dirty.shop = true; // 上限变化 → v21 分区满级折叠/文案结构性刷新
  return true;
}

export function renderFamilyUpgrades(container) {
  if (!container) return;
  familyContainer = container;
  // v2.3.1 ②（rev18 9.2）：族升级分区 ← RP 锚点串联（仅整节可见性；anchorShown 双读不回隐藏）
  // v3.1.1 反馈③：族升级属后期玩法——首档需里程碑 9，未达标整节隐藏（占位行删除口径，直到可达再出现）
  const famMilestone = Math.min(...Object.values(BALANCE.familyUpgradeTiers).map(c => c.tiers[0].milestone));
  const famShown = anchorShown('rp', S) && Object.keys(S.milesDone || {}).length >= famMilestone;
  const famTitle = document.getElementById('family-upgrade-title');
  if (famTitle) famTitle.style.display = famShown ? '' : 'none';
  // v4.2.5 反馈①：标题显示时按 foldState 重放容器折叠态，清掉此前「越界折叠」残留的 none
  if (famShown) container.style.display = foldDisplayFor(famTitle);
  if (!famShown) { container.innerHTML = ''; familyItemEls.clear(); return; }
  container.innerHTML = '';
  familyItemEls.clear();
  for (const [fam, cfg] of Object.entries(BALANCE.familyUpgradeTiers)) {
    const cur = (S.familyUpgrades || {})[fam] || 0;
    const total = cfg.tiers.reduce((a, t) => a + t.addCap, 0);
    if (cur >= cfg.tiers.length) {
      const div = document.createElement('div');
      div.className = 'item v21 owned-item';
      div.title = '族扩容：三座建筑的上限扩展已全部购满（跨转生保留）';
      div.innerHTML = `<div class="name"><span>${FAMILY_LABELS[fam]}</span><span class="count mono">满档</span></div>
        <div class="desc">已购满：三座建筑上限共扩展 +${total} 级（上限硬顶 ${cfg.hardCap} 级）</div>
        <div class="cost mono" style="color:var(--purple)">✦ 已满档</div>`;
      container.appendChild(div);
      continue;
    }
    // v2.8.8：每档独立升级项（消除超长文案）
    for (let ti = cur; ti < cfg.tiers.length; ti++) {
      const t = cfg.tiers[ti];
      const mDone = Object.keys(S.milesDone || {}).length;
      const prevOk = ti === 0 || cur >= ti;
      const ok = prevOk && S.rp >= t.rp && mDone >= t.milestone;
      const div = document.createElement('div');
      div.dataset.family = fam;
      div.className = 'item v21' + (prevOk ? (!ok ? ' cant' : '') : ' locked');
      div.title = '族扩容：RP 购买，逐档线性（买满前档才能买下一档）；跨转生保留';
      const gate = !prevOk ? '需先购买前一档 · ' : (mDone < t.milestone ? `需里程碑 ${t.milestone} · ` : '');
      div.innerHTML = `<div class="name"><span>${FAMILY_LABELS[fam]}</span><span class="count mono">档位 T${ti + 1}</span></div>
        <div class="desc">三座建筑可购买等级上限 +${t.addCap} 级</div>
        <div class="cost mono">${gate}${fmt(t.rp)} RP</div>`;
      if (prevOk) familyItemEls.set(`${fam}:${ti}`, div);
      container.appendChild(div);
    }
  }
  bindFamilyDelegate(container);
}

function bindFamilyDelegate(container) {
  if (!container || container.dataset.familyDelegated) return;
  container.dataset.familyDelegated = '1';
  container.addEventListener('click', (e) => {
    const el = e.target.closest('[data-family]');
    if (!el || !container.contains(el)) return;
    if (buyFamilyUpgrade(el.dataset.family)) {
      renderFamilyUpgrades(container);
    }
  });
}


// ========== v2.8.4：研究升级（研究点 tab · RP 购买 · 长线） ==========
// v3.10.2 ③：研究项的资源门控——效果键 → 资源锚点。
//  「FP 产出 +10%」这类升级在 FP 尚未解锁时不该出现在研究面板，也不能被直接调用购买入口绕过。
//  谓词用 anchorDone（即时、本局制、转生清空），与顶栏 FP 显示严格同源；
//  不用 anchorShown——它含跨转生持久标记，会在资源实际未解锁时误放行。
//  新增同类资源只需在此加一行映射，渲染 / 购买 / 重建签名三处自动生效。
export const RESEARCH_RES_ANCHORS = Object.freeze({ faith: 'faith' });
// v4.0.9 反馈⑥：研究项的「宿主模块」门控——模块本身未解锁时对应研究项不摆出。
//   「深渊协议」组解锁（prod 累计 4 级）会一次性带出集市/远征/载具/AI 相关升级，
//   但这些玩法各自有自己的解锁链；宿主未开就摆出升级卡，玩家既买不了（或买了没处用）也看不懂。
//   谓词只读已持久化字段（与 policies unlock 同口径），模块解锁当帧由既有门控刷新链带动重建。
const RESEARCH_MODULE_GATES = {
  // v4.2.8：星尘精炼门控收紧——裂隙触发只解锁探采平台，DM 真实入账（顶栏出现）才显示该项；
  //   旧口径 _riftSeen 会在玩家尚未购入载具时提前摆出（用户实测：DM 未解锁即见「星尘精炼」）
  // v4.3.9：星尘精炼门控换源——anchorDone('dm') 有两条点亮路径（购载具 scooter ∨ 购星尘金库
  //   dm_vault，v3.0.3 反馈⑪「金库买入亦亮出」是显示锚点语义），跨局玩家 resDiscovered.dm 保留
  //   → 新局金库卡片直接可见可买 → 买金库即误亮星尘精炼，而载具为 0、采集根本没解锁（用户实测）。
  //   加成本身只作用于载具采集（economy researchMult('dm') 是 vehicles 乘区），正确同源门 =
  //   converterUnlocked('vehicles')（已有载具 > 0），与 v4.3.7 反馈③ 探采页头开关完全同源。
  rp_dm:         (s) => converterUnlocked('vehicles', s),               // 载具 DM：已购任一载具（采集真实可用）
  rp_expedition: (s) => starChartUnlocked(s),                           // 远征：星图已开启
  rp_bazaar:     (s) => !!(s.bazaar && s.bazaar.unlocked),              // 集市：职级点买断后
  rp_ai:         (s) => !!(s.tech && s.tech.ai_core),                   // AI 助手：科技树「AI 管理核心」（rp_ai_unit 已挂 requiresTech，双保险）
  // v4.2.8：星际资源类研究——星图开启只代表「能去」，星际专属资源真实入账（首支远征返航）才算「已有」；
  //   未派过远征时星际资源全为 0，+6% 产出的升级卡提前出现属于未解锁资源提前解锁
  rp_starres:    (s) => (s.expeditionsDone || 0) > 0,                   // 星蕴提纯：星际专属资源（首支远征返航）
  rp_colony2:    (s) => Object.keys(s.colonies || {}).some(k => s.colonies[k]), // 星殖民拓：已拥有殖民地
  rp_cosmos2:    (s) => Object.keys(s.colonies || {}).some(k => s.colonies[k]), // 宇宙工程：已拥有殖民地
  // v4.3.5 反馈②：未解锁资源的同源研究项补门控——离线协议挂「远程协作」（与 ⑩ 离线升级同病根：
  //   远程协作未研究时离线收益本体都未解锁，+12%/级 提前摆出）；深渊观测挂深潜解锁、
  //   裂隙数学挂裂隙已触发（深渊两轴的消费主体未出现时升级卡不提前）。
  rp_offline:    (s) => !!(s.tech && s.tech.offline1),                  // 离线协议：科技树「远程协作」
  rp_delve:      (s) => !!(s.delve && s.delve.unlocked),                // 深渊观测：深潜已解锁
  rp_rift:       (s) => riftShown(s),                                   // 裂隙数学：裂隙已触发（_riftSeen 粘性）
  // v4.3.35 反馈①：律令演绎（政策效果 +6%/级）改挂「周期政策」章节门禁——
  //   深渊协议组由「产能研究累计 4 级」解锁，第 1~2 章就够；而政策本体第 3 章才开放，
  //   此前研究项提前摆出（用户实测「政策未解锁，深渊协议就解锁了政策效果加强」）。
  //   门禁与 policies.js:policyOpenGroups() 同源（同一 gateOpen('policy')），
  //   章节推进当帧由 frameSystems 置 dirty.rp 立即重建；老玩家已买等级照常生效（不回收）。
  rp_policy:     (s) => gateOpen('policy', s),                          // 律令演绎：周期政策（第 3 章）开放后
};
export function researchResourceUnlocked(u, state = S) {
  const key = RESEARCH_RES_ANCHORS[u && u.fx ? u.fx.key : ''];
  if (key && !anchorDone(key, state)) return false;
  // v4.0.9 反馈⑥：宿主模块未解锁 → 整卡不显示也不可购
  const gate = u && RESEARCH_MODULE_GATES[u.id];
  if (gate && !gate(state)) return false;
  // v3.10.5 ③：研究项可要求前置科技（如星图同调要求「深空探测」），未解锁科技不显示也不可购
  if (u && u.requiresTech && !hasTech(u.requiresTech)) return false;
  return true;
}
export function researchUpgCost(id) {
  const u = (BALANCE.researchUpgs || []).find(x => x.id === id);
  if (!u) return 0;
  const lv = (S.rpTheories && S.rpTheories[id]) || 0;
  return geomCostBase({ base: u.base, growth: u.growth, owned: lv, qty: 0 }); // v4.6.2：pricing 收口
}
export function buyResearchUpgrade(id) {
  const u = (BALANCE.researchUpgs || []).find(x => x.id === id);
  if (!u) return { ok: false, reason: '未知研究' };
  if (!researchResourceUnlocked(u)) return { ok: false, reason: '对应资源尚未解锁' };
  const lv = (S.rpTheories && S.rpTheories[id]) || 0;
  if (lv >= u.cap) return { ok: false, reason: '已达上限' };
  const cost = researchUpgCost(id);
  if ((S.rp || 0) < cost) return { ok: false, reason: `RP 不足（需 ${fmt(cost)}）` };
  S.rp -= cost; spendRes('rp', cost); buyRes('rp');
  S.rpTheories = S.rpTheories || {};
  S.rpTheories[id] = lv + 1;
  // v3.12.12 反馈⑧：研究点「助手扩编协议」每购买一级即授予 1 名 AI 助手（与旧 EP 购买同一落点 S.ai.assistants）
  if (u.id === 'rp_ai_unit') {
    S.ai = S.ai || {};
    S.ai.assistants = (S.ai.assistants || 0) + 1;
    dirty.ai = true; // 即时刷新 AI 面板（助手数量行）
  }
  save(S);
  return { ok: true };
}
// v2.8.28：研究升级分类 + 分批次解锁（参考科技树/升级商店的类目分区与渐进揭示）
// 批次：产出强化（开局显现）→ 深渊协议（累计 4 级）→ 深渊扩展 / AI 助手 / 星际（并列，累计 4 级）
export const RP_GROUPS = [ // v3.6.0：导出供单测校验「研究项全部有归属分组」
  // v3.0.3：许愿池 wish_well 已从研究升级移入通用设施（BALANCE.buildings）——不再在研究点 tab 渲染
  // v3.4.2：研究菜单扩充——各批次新增条目（ep/thread/global/offline 等）并入对应轴
  // v3.6.0 方向①：研究菜单扩充——新增「星际」整组，
  // 其余 5 项按语义并入既有轴（产出/资源/深渊），确保新研究项全部可购买
  // v3.7.0：新增 5 项按语义归入既有 4 组（新增研究项必须同步此处，否则玩家看不到也买不到）
  // v3.11.0：新增 12 项按语义归入既有 4 组（每组 3 项），保证「数据表 + 渲染分组」两头对齐。
  { key: 'prod',  name: '产能研究',  ids: ['rp_entropy', 'rp_matrix'], unlock: null }, // v3.12.13 反馈①：奇点推演/离线协议移出至「深渊协议」，本组精简为开局两项（解锁链仍靠 2 项 cap 达标）；v4.2.9 反馈⑦：「产出强化」→「产能研究」（研究点组名不再与设施区「补能间」撞名）
  // v3.12.11 反馈②：研究菜单大削（68→21）。每根数值轴只留一个锚点升级，分组同步精简：
  //   prod = 开局显现的产出/全局/离线基础项；res = 深渊协议（资源/政策/项目/班组/远征/集市）；
  //   abyss = 深渊终局两根核心轴；ai = AI 助手（效率 + 扩编）；star = 星际（研究点已解锁 + 星图已开启 双门控）。
  // v4.0.9 反馈⑨：「存储扩容」独立成类（rp_storage 自深渊协议移出）——各类存储上限提升单独归组，玩家找扩容项不用翻混在玩法协议里。
  { key: 'store', name: '储备扩容',  ids: ['rp_storage'],                                                                                      unlock: { prev: 'prod', need: 4 } }, // v4.2.9 反馈⑦：「存储扩容」→「储备扩容」（研究点语境：扩的是资源储备上限而非 EP 存储仓）
  { key: 'res',   name: '深渊协议', ids: ['rp_wage', 'rp_dm', 'rp_faith', 'rp_policy', 'rp_project', 'rp_crew', 'rp_expedition', 'rp_bazaar', 'rp_singularity', 'rp_offline'], unlock: { prev: 'prod', need: 4 } }, // v3.12.13 反馈①：并入奇点推演/离线协议（自「产出强化」移出）；v4.0.9 反馈⑨：rp_storage 移出至「存储扩容」
  { key: 'abyss', name: '深渊扩展',  ids: ['rp_delve', 'rp_rift'],                                                                                              unlock: { prev: 'res', need: 4 } },
  // v3.12.12 反馈⑧：AI 助手单独成组——拟我协议（效率）+ 助手扩编协议（购买/扩编，需 ai_core），
  // 「自动能力」与「购买」同处一个研究点类目，解锁仍留在升级商店科技树。
  // v4.3.1 反馈②：原设计「rp_ai 不挂 ai_core 可提前买入」导致未研究核心时整组空壳（组内两项
  //   分别被 requiresTech 过滤后只剩标题、0 可购买项）。改为整组 requireTech:'ai_core'——
  //   AI 助手组与科技树 ai_core 同步出现，研究核心后 buyTech 置 dirty.rp 即时刷新。
  { key: 'ai',    name: 'AI 助手',   requireTech: 'ai_core', ids: ['rp_ai', 'rp_ai_unit'],                                                                    unlock: { prev: 'res', need: 4 } },
  // v3.12.0 反馈⑤：本组需要「研究点已解锁 + 星图已开启」双门控，过去只看前组累计 4 级，
  //   导致星图还没开，研究点里就冒出「星际」一整组。
  // v3.12.12 ⑧：拟我移入独立 AI 组后，本组更名「星际」（v3.6.0 时旧名「星际与拟我」）。
  { key: 'star',  name: '星际',      anchor: 'rp', requireStar: true, ids: ['rp_jump', 'rp_starres', 'rp_colony2', 'rp_cosmos2', 'rp_sync'],                      unlock: { prev: 'res', need: 4 } },
];
let rpFold = {}; // 类目折叠状态（会话级，不落盘）

function rpGroupLv(key) {
  const g = RP_GROUPS.find(x => x.key === key);
  if (!g) return 0;
  return g.ids.reduce((n, id) => n + ((S.rpTheories && S.rpTheories[id]) || 0), 0);
}
// v3.12.9：研究分组「星际与拟我」的玩法前置改读链层唯一判定源 starChartUnlocked(S)，
//   与星图 tab / 顶栏同源（宠物未解锁时整组不出现，不再各抄一份条件）。
function rpGroupShown(g) {
  // 资源锚点用 anchorDone（即时、本局制），不用含跨转生持久标记的 anchorShown，避免误放行。
  if (g.anchor && !anchorDone(g.anchor, S)) return false;
  if (g.requireStar && !starChartUnlocked(S)) return false;
  if (g.requireTech && !hasTech(g.requireTech)) return false; // v4.3.1 反馈②：AI 组等科技前置
  if (!g.unlock) return true;
  return rpGroupLv(g.unlock.prev) >= g.unlock.need;
}
// v3.0.9 反馈④：研究升级文案改为「计算后变化量」——临时 +1 级重算差值，
// 展示「买入这一级实际 +多少」而非复读「+5%/级 → 下一级 +5%」；
// 无实时口径的项（信仰/离线/深潜/裂隙）保留「下一级 +X%」（该百分比即本级变化量）
const RESEARCH_METRIC = {
  ep:      { fn: () => computeCps(),        unit: ' EP/s' },
  thread:  { fn: () => staffOutputPerSec(), unit: ' EP/s' },
  global:  { fn: () => computeCps(),        unit: ' EP/s' },
  wage:    { fn: () => staffSalaryPerSec(), unit: ' EP/s' },
  storage: { fn: () => epStorageCap(),      unit: '' },
  dm:      { fn: () => vehicleDmPerMin(),   unit: ' /min' },
};
function researchDeltaDesc(u, maxed) {
  if (maxed || !u.fx) return null;
  const label = stripPct(u.desc) || u.name;
  const m = RESEARCH_METRIC[u.fx.key];
  const pct = `${u.fx.v > 0 ? '+' : ''}${Math.round(u.fx.v * 100)}%`;
  if (!m) return `${label} 下一级 ${pct}`;
  const d = deltaStr(withTempLv('rpTheories', u.id, m.fn) - m.fn(), m.unit);
  return d ? `${label} ${d}` : `${label} 下一级 ${pct}`; // 差值为 0（如无线程时薪酬协商）回落百分比
}
export function renderResearchUpgrades(container) {
  if (!container) return;
  // v3.10.2 ③：门控状态纳入重建签名——FP 解锁当帧即刷新研究面板，不等 RP 变化。
  const gateSig = Object.keys(RESEARCH_RES_ANCHORS)
    .map(k => `${k}:${anchorDone(RESEARCH_RES_ANCHORS[k], S) ? 1 : 0}`).join(',');
  // v4.0.9 反馈⑥：宿主模块门控状态也纳入签名——裂隙触发/星图开启/集市买断当帧刷新研究面板
  const modSig = Object.keys(RESEARCH_MODULE_GATES).map(id => {
    const u = (BALANCE.researchUpgs || []).find(x => x.id === id);
    try { return u ? `${id}:${RESEARCH_MODULE_GATES[id](S) ? 1 : 0}` : ''; } catch { return ''; }
  }).filter(Boolean).join(',');
  // v4.0.9 反馈⑧：自动购建激活卡显隐状态纳入签名（全资源点解锁 / 激活完成当帧刷新）
  const abSig = `${allResDiscovered(S) ? 1 : 0}:${autoBuildUnlocked() ? 1 : 0}`;
  const sig = RP_GROUPS.map(g =>
    `${g.key}:${rpGroupShown(g) ? 1 : 0}:${rpFold[g.key] ? 1 : 0}:${g.ids.map(id => (S.rpTheories?.[id] || 0)).join('.')}`
  ).join('|') + `:${Math.floor(S.rp || 0)}:${gateSig}:${modSig}:${abSig}`; // v2.8.13：RP 变化即重建；v3.10.2 ③ / v4.0.9 ⑥⑧：门控与激活卡状态变化亦重建
  if (container._lastSig === sig) return; // 增量：内容未变不重建（v2.6.7 纪律）
  container._lastSig = sig;
  container.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const g of RP_GROUPS) {
    if (!rpGroupShown(g)) continue; // v3.1.1 反馈②：未达解锁条件的批次整体不渲染（占位行删除，直到解锁才出现）
    const title = document.createElement('div');
    title.className = 'rp-group-title';
    title.dataset.rpFold = g.key;
    title.innerHTML = `<span class="rp-fold-arrow">${rpFold[g.key] ? '▶' : '▼'}</span><b>${g.name}</b>`;
    title.title = g.ids.map(id => BALANCE.researchUpgs.find(u => u.id === id))
      .filter(u => u && researchResourceUnlocked(u))
      .map(u => u.name).join(' / ');
    frag.appendChild(title);
    if (rpFold[g.key]) continue; // 折叠：仅保留标题
    const grid = document.createElement('div');
    grid.className = 'shop-grid';
    for (const id of g.ids) {
      const u = (BALANCE.researchUpgs || []).find(x => x.id === id);
      if (!u) continue;
      if (!researchResourceUnlocked(u)) continue; // v3.10.2 ③：资源未解锁不显示对应研究项
      const lv = (S.rpTheories && S.rpTheories[u.id]) || 0;
      const maxed = lv >= u.cap;
      const cost = researchUpgCost(u.id);
      const afford = (S.rp || 0) >= cost;
      const div = document.createElement('div');
      div.className = 'item' + (maxed ? ' v21 owned-item' : (!afford ? ' cant' : ''));
      div.dataset.research = u.id;
      div.title = maxed ? '研究已达上限' : (afford ? `RP 购买：${u.desc}` : `RP 不足（需 ${fmt(cost)} RP）`); // v2.8.13：卡片不再重复展示当前 RP（顶部已有「当前 RP」）
      const delta = researchDeltaDesc(u, maxed); // v3.0.9 反馈④：变化量口径
      div.innerHTML = `<div class="name"><span>${u.name}</span><span class="count mono">${lv}/${u.cap}</span></div>
        <div class="desc">${delta || `${u.desc}${maxed ? '（已满级）' : ''}`}</div>
        <div class="cost mono">${maxed ? '✦ 已满级' : fmt(cost) + ' RP'}</div>`;
      grid.appendChild(div);
    }
    // v4.0.9 反馈⑧：自动购建「激活」入口迁入研究点「AI 助手」类目——
    //   购买期望（消耗 RP 解锁自动化能力）与扩编协议同处一区；激活成功后卡消失，
    //   自动购建动作卡照旧出现在 AI 助手面板（占编步进器仍是动作的执行配置，不是购买入口）。
    //   展示条件 = AI 已解锁 ∧ 全资源点已解锁 ∧ 未激活（aiUnlocked 由 aiUnlocked 前置：助手面板可见才有意义）。
    if (g.key === 'ai' && allResDiscovered(S) && !autoBuildUnlocked()) {
      const cost = autoBuildActivateCost();
      const rpOk = (S.rp || 0) >= cost;
      const div = document.createElement('div');
      div.className = 'item' + (rpOk ? '' : ' cant');
      div.dataset.autoBuildActivate = '1';
      div.title = rpOk
        ? `消耗 ${fmt(cost)} 研究点一次性激活「自动购建」——AI 将在每个决策周期自动购建建筑（消耗 EP，遵守预留线）`
        : `研究点不足（需 ${fmt(cost)} RP）；还需全部资源点解锁后才可激活`;
      div.innerHTML = `<div class="name"><span>🛠 自动购建</span><span class="count mono">未激活</span></div>
        <div class="desc">一次性激活：AI 每决策周期自动购建建筑（消耗 EP）；需全部资源点解锁</div>
        <div class="cost mono">${fmt(cost)} RP</div>`;
      grid.appendChild(div);
    }
    frag.appendChild(grid);
  }
  container.appendChild(frag);
  if (!container._bound) {
    container._bound = true;
    container.addEventListener('click', (ev) => {
      const foldEl = ev.target.closest('[data-rp-fold]');
      if (foldEl && container.contains(foldEl)) {
        rpFold[foldEl.dataset.rpFold] = !rpFold[foldEl.dataset.rpFold];
        renderResearchUpgrades(container);
        return;
      }
      // v4.0.9 反馈⑧：自动购建激活（二次确认防误触——首点置确认态，4s 未再点复原）
      const actEl = ev.target.closest('[data-auto-build-activate]');
      if (actEl && container.contains(actEl)) {
        if (!autoBuildActivable()) return; // 条件不满足走卡面灰态，不弹 toast
        if (actEl.dataset.confirm === '1') {
          const r = activateAutoBuild();
          if (r.ok) log(`自动购建已激活（-${fmt(r.cost)} 研究点）——AI 将按决策周期自动购建建筑`, 'good');
          renderResearchUpgrades(container);
        } else {
          actEl.dataset.confirm = '1';
          actEl.querySelector('.cost').textContent = '再次点击确认';
          setTimeout(() => { if (actEl.isConnected && actEl.dataset.confirm === '1') { actEl.dataset.confirm = ''; const c = actEl.querySelector('.cost'); if (c) c.textContent = fmt(autoBuildActivateCost()) + ' RP'; } }, 4000);
        }
        return;
      }
      const el = ev.target.closest('[data-research]');
      if (!el || !container.contains(el)) return;
      const r = buyResearchUpgrade(el.dataset.research);
      if (r.ok) renderResearchUpgrades(container);
      else if (r.reason) { /* RP 不足走卡面灰态，不弹 toast（v2.8.2 ⑪ 纪律） */ }
    });
  }
}
