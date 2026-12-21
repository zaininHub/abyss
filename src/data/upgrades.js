// 升级模块（v2.0：前期数值与资源建筑改由 balance.js 驱动；新增数据熔炉与净化节点）
import { BALANCE, FP_BALANCE } from './balance.js';
import { RACE } from './racing.js'; // v5.2.1：P房 / 无限下探的 DM 价单一真源

const B = BALANCE;

export const UPGRADES = [
  // === 基础产出组（前期三档由 balance.js 配置） ===
  {id:'scribble',name:'草稿记录',base:B.scribble.base,cps:B.scribble.cps,desc:`基础产出+${B.scribble.cps}/s`},
  {id:'script',name:'自动化脚本',base:B.script.base,cps:B.script.cps,desc:`基础产出+${B.script.cps}/s`},
  {id:'parallel',name:'并行任务',base:B.parallel.base,cps:B.parallel.cps,desc:`基础产出+${B.parallel.cps}/s`},
  // v2.1 R3-A：早期 EP 存储扩容项（破解「上限 1000 死锁」的关键道具）
  // v2.0.2 存储节点：20 级封顶级制（用户硬约束「建筑数量受控」）——
  // 重复购买即升级：第 i 级增量 +2000×1.12^(i-1)，满 20 级购买入口锁定
  // v2.7.4 ⑥：新增阶段仓库（via upgrade 直读并入上限；链序披露天然分阶段——前期备用粮仓、后期深井仓储）
  // v3.4.6 反馈⑫：曲线整体对调——前期备用粮仓（12K 首购 +4,000/级 ×1.18、20 级封顶、先解锁），
  //   后期存储节点（45K 首购 +12,000/级恒定、无限级）
  //   单位价口径：粮仓 L1 3.00 EP/点（×1.229/级上探）→ 存储节点 L1 3.75 EP/点（×1.20/级）
  {id:'reserve_bin',name:'备用粮仓',base:B.reserveBin.base,growth:B.reserveBin.growth,maxLevel:B.reserveBin.maxLevel,cps:0,cat:'D',desc:'EP 存储上限 +4,000/级（逐级 +18%，20 级封顶）'},
  {id:'storage',name:'存储节点',base:B.storage.base,growth:B.storage.growth,cps:0,desc:'EP 存储上限 +6,000/级（逐级 +10%，无限级）'},
  // v2.8.27 ②：全资源存储上限建筑（EP 购买，主商店「存储与资源建筑」统一入口）
  // v3.4.4 反馈①：上限改「逐级扩容」——首级 +400 起、逐级 +15%（economy.VAULT_CAP_GROWTH），买得越深单级增量越大
  {id:'rp_vault',name:'矩阵存储库',cat:'D',unlimited:true,base:1.2e5,growth:1.5,cps:0,fx:{key:'rpCapAdd',value:400},desc:'RP 上限逐级扩容（首级 +400，逐级 +15%）'},
  {id:'dm_vault',name:'星尘金库',cat:'D',unlimited:true,base:4.8e5,growth:1.5,cps:0,fx:{key:'dmCapAdd',value:100},desc:'EP 购买 · DM 上限逐级扩容（首级 +100，逐级 +15%）'},
  {id:'pt_vault',name:'饵料仓库',cat:'D',unlimited:true,base:1.6e5,growth:1.45,cps:0,fx:{key:'ptCapAdd',value:300},desc:'EP 购买 · PT 上限逐级扩容（首级 +300，逐级 +15%）'}, // v4.8.9 反馈⑤：上限门槛下调（30万→20万、成长 1.5→1.45），每级容量 200→300；v4.8.10 反馈⑥：EP 门槛再 ×0.8
  // v3.5.0 反馈②：FP 上限独立成建筑（原挂在圣所等级上，圣所既产 FP 又给上限，语义混乱）。
  //   圣所改为「只产信仰」；上限入口统一到这里，价格高于星尘金库（6e5）与饵料仓库（3e5）。
  {id:'faith_vault',name:'圣龛',cat:'D',unlimited:true,base:9.6e5,growth:1.5,cps:0,fx:{key:'faithCapAdd',value:FP_BALANCE.capPerVaultLv},desc:`EP 购买 · FP 上限逐级扩容（首级 +${FP_BALANCE.capPerVaultLv}，逐级 +${Math.round((FP_BALANCE.capVaultGrowth - 1) * 100)}%）`},
  {id:'intern',name:'实习生',base:600000.0,cps:20,growth:1.55,desc:'基础产出+20/s'}, // v2.8.3：base×4/cps 降
  {id:'team',name:'小组协作',base:6000000.0,cps:110,growth:1.55,desc:'基础产出+110/s'}, // v2.8.3：base×4/cps 降
  {id:'ai',name:'AI 助手',base:60000000.0,cps:600,growth:1.55,desc:'基础产出+600/s'}, // v2.8.3：base×4/cps 降
  // v3.10.5：移除「AI 助手编队」(ai_assist)——助手改为消耗品，编队/槽位/按类型分配整套概念删除
  {id:'cloud',name:'云集群',base:900000000.0,cps:3250,growth:1.55,desc:'基础产出+3.25K/s'}, // v2.8.3：base×4/cps 降
  {id:'global',name:'全球网络',base:3900000000.0,cps:18500,growth:1.55,desc:'基础产出+18.5K/s'}, // v2.8.3：base×4/cps 降
  {id:'quantum',name:'量子计算',base:60000000000.0,cps:105000,growth:1.55,desc:'基础产出+105K/s'}, // v2.8.3
  {id:'singularity',name:'奇点工程',base:960000000000.0,cps:630000,growth:1.55,desc:'基础产出+630K/s'}, // v2.8.3
  {id:'dyson',name:'戴森球',base:18000000000000.0,cps:4.2e+06,growth:1.55,desc:'基础产出+4.2M/s'}, // v2.8.3
  {id:'multiverse',name:'多重宇宙',base:360000000000000.0,cps:3.35e+07,growth:1.55,desc:'基础产出+33.5M/s'}, // v2.8.3
  {id:'galactic',name:'银河联邦',base:3600000000000000.0,cps:2.1e+08,growth:1.55,desc:'基础产出+210M/s'}, // v2.8.3
  {id:'supercluster',name:'超星系团',base:3.6e+16,cps:1.25e+09,growth:1.55,desc:'基础产出+1.25B/s'}, // v2.8.3
  {id:'cosmicweb',name:'宇宙网',base:3.6e+17,cps:8.5e+09,growth:1.55,desc:'基础产出+8.5B/s'}, // v2.8.3
  {id:'darkmatter',name:'暗物质网络',base:3.6e+18,cps:6.3e+10,growth:1.55,desc:'基础产出+63B/s'}, // v2.8.3
  {id:'vacuum',name:'真空能',base:3.6e+19,cps:4.2e+11,growth:1.55,desc:'基础产出+420B/s'}, // v2.8.3
  {id:'brane',name:'膜宇宙',base:3.6e+20,cps:2.95e+12,growth:1.55,desc:'基础产出+2.95T/s'}, // v2.8.3
  {id:'string',name:'弦织机',base:3.6e+21,cps:2.1e+13,growth:1.55,desc:'基础产出+21T/s'}, // v2.8.3
  {id:'holographic',name:'全息投影',base:3.6e+22,cps:1.25e+14,growth:1.55,desc:'基础产出+125T/s'}, // v2.8.3
  {id:'observer',name:'观察者效应',base:3.6e+23,cps:8.5e+14,growth:1.55,desc:'基础产出+850T/s'}, // v2.8.3
  {id:'simulation',name:'模拟舱',base:3.6000000000000004e+24,cps:6.3e+15,growth:1.55,desc:'基础产出+6.3Qa/s'}, // v2.8.3
  {id:'creator',name:'造物主',base:3.5999999999999997e+25,cps:4.2e+16,growth:1.55,desc:'基础产出+42Qa/s'}, // v2.8.3
  {id:'recursion',name:'递归',base:3.6e+26,cps:2.95e+17,growth:1.55,desc:'基础产出+295Qa/s'}, // v2.8.3
  {id:'paradox',name:'自指悖论',base:3.6e+27,cps:2.1e+18,growth:1.55,desc:'基础产出+2.1Qi/s'}, // v2.8.3
  {id:'final',name:'终极奇点',base:3.6e+28,cps:1.25e+19,growth:1.55,desc:'基础产出+12.5Qi/s'}, // v2.8.3
  {id:'omega',name:'欧米茄点',base:3.6000000000000005e+29,cps:8.5e+19,growth:1.55,desc:'基础产出+85Qi/s'}, // v2.8.3
  {id:'zero',name:'无',base:3.6e+30,cps:6.3e+20,growth:1.55,desc:'基础产出+630Qi/s'}, // v2.8.3
  {id:'origin',name:'起源',base:3.5999999999999995e+31,cps:4.2e+21,growth:1.55,desc:'基础产出+4.2Sx/s'}, // v2.8.3
  {id:'essence',name:'本质',base:3.6e+32,cps:2.95e+22,growth:1.55,desc:'基础产出+29.5Sx/s'}, // v2.8.3
  {id:'one',name:'太一',base:3.6e+33,cps:2.1e+23,growth:1.55,desc:'基础产出+210Sx/s'}, // v2.8.3
  {id:'tao',name:'道',base:3.6e+34,cps:1.25e+24,growth:1.55,desc:'基础产出+1.25Sp/s'}, // v2.8.3
  {id:'void',name:'虚空',base:3.6e+35,cps:8.5e+24,growth:1.55,desc:'基础产出+8.5Sp/s'}, // v2.8.3
  {id:'dream',name:'大梦',base:3.6e+36,cps:6.3e+25,growth:1.55,desc:'基础产出+63Sp/s'}, // v2.8.3
  {id:'thought',name:'一念',base:3.6e+37,cps:4.2e+26,growth:1.55,desc:'基础产出+420Sp/s'}, // v2.8.3
  {id:'unknown',name:'不可名状',base:3.6000000000000004e+38,cps:2.95e+27,growth:1.55,desc:'基础产出+2.95Oc/s'}, // v2.8.3
  {id:'god',name:'神之领域',base:3.6000000000000004e+39,cps:2.1e+28,growth:1.55,desc:'基础产出+21Oc/s'}, // v2.8.3
  {id:'universe',name:'宇宙之心',base:3.6e+40,cps:1.7e+29,growth:1.55,desc:'基础产出+170Oc/s'}, // v2.8.3
  {id:'creation',name:'创世',base:3.6e+41,cps:1.25e+30,growth:1.55,desc:'基础产出+1.25No/s'}, // v2.8.3
  {id:'infinity',name:'无限',base:3.6e+42,cps:8.5e+30,growth:1.55,desc:'基础产出+8.5No/s'}, // v2.8.3
  {id:'absolute',name:'绝对',base:3.6000000000000006e+43,cps:6.3e+31,growth:1.55,desc:'基础产出+63No/s'}, // v2.8.3
  {id:'beyond',name:'超越',base:3.6e+44,cps:4.2e+32,growth:1.55,desc:'基础产出+420No/s'}, // v2.8.3
  // 资源型模块（v2.0：灵感工坊/神谕所/数据熔炉由 balance.js 配置）
  {id:'atrium',name:'灵感工坊',base:B.atrium.base,growth:2.2,cps:0,desc:`自动蒸馏：每秒消耗 ${B.atrium.epRate} EP 转化 ${B.atrium.rate} RP，升级在蒸馏开关处`}, // v3.0.3 第四批③：升级入口移至开关处
  // v3.4.6 反馈⑩：删除「路边神龛」——v3.0.3 起已无任何产出（信仰解锁入口 = 宗教面板「唤醒信仰」，
  // 信仰锚点同步改判：宗教解锁 / 持有 FP / 旧档已购神龛均算完成）
  {id:'garden',name:'伊甸花园',base:30000000000.0,cps:0.0,produces:{type:'pt',rate:0.15},desc:'每秒 +0.15 PT'}, // v3.4.0 反馈③：0.5→0.15 PT/s（PT 供给过快，孵化即满仓）
  {id:'oracle',name:'神谕所',base:B.oracle.base,cps:0,produces:{type:'rp',rate:B.oracle.rate},desc:`每秒 +${B.oracle.rate} RP`},
  {id:'temple',name:'万神殿',base:300000000000000.0,cps:0.0,produces:{type:'fa_chance',rate:0.005},desc:'每秒 0.5% 概率 +1 信仰'},
  // 线程强化（v2.0：补贴比例由 balance.js 配置）
  // v3.4.8 反馈⑦：整组「消耗优化」删除（能量合剂 / 循环供氧 / 生物打印餐 / 内存扩容 / 缓存优化）——
  //   与「班组消耗 ≈ 产出的 2/3」新口径冲突（减成本项会让消耗重新掉下去），且该组 5 项全部限购后
  //   只剩一列无效按钮。旧档已购的减耗效果仍按字段生效（见 economy.staffSalaryPerSec 的兼容分支）。
  // 保留「产出强化」两项：CPU 超频 / GPU 加速（限购，加成随级乘算）
  {id:'cpu',name:'CPU 超频',base:30000000.0,growth:1.9,cps:0.0,maxLevel:3,cat:'thread',desc:'所有线程产出 +25%/级'}, // v5.0：加成减半，售价不变 // v3.4.7 ①：限购 3 级；④：6e7 → 3e7
  {id:'gpu',name:'GPU 加速',base:60000000.0,growth:1.9,cps:0.0,maxLevel:2,cat:'thread',desc:'所有线程产出 +50%/级'}, // v5.0：加成减半，售价不变 // v3.4.7 ①：限购 2 级；④：6e9 → 6e7
  // v2.7.4 ⑥：新增阶段仓库（via upgrade 直读并入上限；链序披露天然分阶段——前期备用粮仓、后期深井仓储）
  // v3.4.4 反馈②：按价格重排「前期存储节点 → 后期备用粮仓」
  //   存储节点 3.00 EP/点（L1）· 每级单价 ×1.229（增量也涨）→ L20 150 EP/点
  //   备用粮仓 3.75 EP/点（L1）· 每级单价 ×1.20（增量恒定 12K）→ L11 起反超、L20 只要 120 EP/点
  //   深井仓储 2.25 EP/点（L1）· 每级单价 ×1.22 → 后期大宗扩容（原 5e4 换 +80 万 = 0.06 EP/点，比存储节点便宜 48 倍，本次一并纠正）
  // v3.4.6 反馈⑫：备用粮仓定义上移至存储节点之前（链序：粮仓先解锁先显示）；深井仓储仍为终局大宗
  {id:'deep_bin',name:'深井仓储',base:B.deepBin.base,growth:B.deepBin.growth,cps:0,cat:'D',desc:'EP 存储上限 +500,000/级（逐级 +10%）'},
  // 探采平台：v3.7.3 反馈⑥——载具只消耗 EP 换取 DM，不再提供 EP 基础产出（cps 恒 0）。
  // v5.3.1：载具协议（dmprotocol）整组删除，载具只负责把 EP 换成 DM。
  // v5.4.0：旧四档作为平台内部档位保留；对外售价改走 economy.probePlatformCost 的设施曲线，
  //   这里的 base/growth 仅兼容旧购买入口与历史测试，不参与探采平台卡面定价。
  {id:'scooter',name:'外勤摩托队',base:1500.0,growth:1.30,cps:0,desc:'地面快速采集'},
  {id:'convoy',name:'装甲车队',base:150000.0,growth:1.30,cps:0,desc:'重装地面采集'},
  {id:'orbital',name:'轨道飞行器',base:15000000.0,growth:1.30,cps:0,desc:'近地轨道采集'},
  {id:'submersible',name:'深渊潜航器',base:1500000000.0,growth:1.30,cps:0,desc:'深海/深空潜航'},
  // v5.3.1（用户 12-13）：P房三项全局/资源加成（深渊视觉 / 深渊供能 / 载具协议）整组删除——
  //   P房只承载赛车链，不再给全局产出、事件奖励或 DM 采集加成。
  // v5.2.1：赛车门禁 + 无限下探（买过赛车后才揭示，见 shop.js 的 dmRevealed）。
  // v5.2.5（用户 12-12）：门禁项原名「P房」与所在分区标题「P房」重名（深渊页出现两个 P房），改名「地下赛事」。
  {id:'pit_garage',name:'地下赛事',base:0.0,cps:0.0,dmCost:RACE.pitDmCost,desc:'开放赛车与自动比赛',cat:'dm'},
  {id:'infinite_delve',name:'无限下探',base:0.0,cps:0.0,dmCost:RACE.delveDmCost,desc:'消耗 DM 参赛，胜出得余烬',cat:'dm',hidden:true},
  // v5.3.1：自动维护从赛车面板移到 P房购买；买下后赛车面板顶栏才出现开/关滑块。
  {id:'race_auto_maint',name:'自动维护',base:0.0,cps:0.0,dmCost:RACE.autoMaintDmCost,desc:'解锁赛车自动维护开关',cat:'dm',hidden:true},
  // v5.2.21（用户 12-15 第 5 轮反馈）：自动参赛与自动维护同构——P房升级项解锁顶栏开关，不再按挡位单独买。
  {id:'race_auto',name:'自动参赛',base:0.0,cps:0.0,dmCost:RACE.autoRaceDmCost,desc:'解锁赛车自动参赛开关',cat:'dm',hidden:true},
  // v5.4.0（用户 12-16）：P房内存库容，避免玩家/AI 无上限囤内存。
  {id:'race_mem_cap',name:'内存扩容',base:0.0,cps:0.0,dmCost:RACE.memCapDmCost,levelGrowth:RACE.memCapGrowth,maxLevel:RACE.memCapMaxLevel,desc:`内存上限 +${RACE.memCapStep}/级`,cat:'dm',hidden:true,alwaysShow:true},
  // v2.0 净化节点（矩阵腐化对策，EP 购买、可叠加，速率由 balance.js 配置）
  ...B.corruption.purifiers.map(p => ({
    id: p.id, name: p.name, base: p.base, cps: 0, cat: 'purifier', maxLevel: 3, dmCost: p.dmCost || false, desc: p.desc, // v2.8.21 ⑥：净化节点限购 3 级、DM 消耗（不耗 EP）
  })),
  // v3.12.3 反馈②：集市「回响刷新」按钮的解锁件——一次性 EP 购买，只在集市开张后出现在升级商店
];

// v5.2.0（反馈 11）：多级 DM 科技单价——一次性科技 maxLevel=1 时与旧口径逐字一致。
// 不做脏值兜底：未定义 levelGrowth 的项按 1 倍直算，缺项（u 为空）返回 Infinity 由调用方拒绝。
export function dmUpgradeCost(u, lv) {
  if (!u) return Infinity;
  const base = Number(u.dmCost);
  if (!Number.isFinite(base) || base < 0) return Infinity;
  const g = Number(u.levelGrowth);
  const grown = Number.isFinite(g) && g > 1 ? Math.pow(g, Math.max(0, lv | 0)) : 1;
  return Math.ceil(base * grown);
}

// 多级科技的等级上限（一次性解锁类默认 1 级）。
export function dmUpgradeMax(u) {
  if (!u) return 0;
  const m = Number(u.maxLevel);
  return Number.isFinite(m) && m > 0 ? Math.floor(m) : 1;
}

export function upgradeCost(u, count, costMultFn) {
  const mult = costMultFn ? costMultFn() : 1;
  return Math.ceil(u.base * Math.pow(1.15, count) * mult);
}

// 5.3：净化节点按「大玩法」处理——节点等级/进度跨晋升保留，购买用的 DM 货币清零，
//   再入场统一走 gameplay entry（记忆锚点可抵扣）。深渊科技（cat:'dm'）同样保留。
export function crossRunUpgradeSubset(owned = {}) {
  const keep = new Set(UPGRADES.filter(u => u.cat === 'dm' || u.cat === 'purifier').map(u => u.id));
  const out = {};
  for (const [id, n] of Object.entries(owned || {})) if (keep.has(id) && n > 0) out[id] = n;
  return out;
}
