// v2.0 数值配置中心：所有平衡常量集中于此（设计方案 §4.1）
import { GAME_SECONDS_PER_DAY, rhythmOf } from './chapterRhythm.js';

// ===== v3.7.4 反馈①：组 A「产出与效率」价效统一口径 =====
// 旧问题：base 与 fx.value 各自手填 → 预热节点 +2% 要 2.5e5、效能尖塔 +10% 也是 2.5e5，
//   同价不同加成（截图 455.63K / 525.63K / 552.00K 对应 +2% / +10% / ×1.12）；
//   desc 又混用「+X%」（加算）与「×N」（乘算），玩家无法横向比较性价比。
// 新口径（三项不变量，由 tests/v374-value-price-unit.test.mjs 锁定）：
//   ① 文案唯一真源 aGain()：+X% 由 fx 派生（乘算按 value-1 折算成等效每级增量），全组同句式；
//   ② 入门三座 aBase()：Lv.0 基价 = 原增量% × A_UNIT_PRICE，growth 统一 A_GROWTH
//      → 任意等级下「价格比 ≡ 加成比」（成本 growth^lv 对三者同比作用）；
//      v5.0：加成幅度整体减半、售价不变 → 单位加成价格变为 2×A_UNIT_PRICE，比例关系仍成立；
//   ③ 后期七座单价档逐档抬高、单调递增以抑制速通，base 保持 v3.4.2 标定，
//      里程碑价位映射（<6e5 / 6e5 / 1.5e6 / 4e6）不因本轮改动跨档。
const A_UNIT_PRICE = 3e4;   // 入门档：每级 +1% 全局产出 = 3 万 EP（Lv.0 基价）
const A_GROWTH = 1.40;      // 入门三座统一成本递增，保证同等级下比例不漂移
// v5.0：支持一位小数（乘算按 50% 削减后会出现 +4.5% 这类半档）。
const aPct = (key, value) => Math.round((key === 'globalMul' ? value - 1 : value) * 1000) / 10;
const aGain = (key, value) => ({ fx: { key, value }, desc: `每级全局产出 +${aPct(key, value)}%` });
const aBase = (key, value) => aPct(key, value) * A_UNIT_PRICE;

// ===== v3.12.10 ③：资源节奏基准（先落在 FP，后续资源沿用同一口径）=====
// 玩家口径：获取速度谨慎 · 购买价格要累计一段时间才够 · 上限 ≈ 同等级 1 小时产出满仓。
// 推导（同等级 = 圣所 Lv.n 与誓约圣龛 Lv.n）：
//   中盘有效乘区按 5× 估，圣所每级 0.01 FP/s → 同等级 1 小时产出 = 0.01 × 3600 × 5 = 180 FP，
//   正好是「誓约圣龛」每级新增的容量。首级 100 + 180 = 280，乘区 5~8× 时约 1.0~1.6 小时满仓；
//   旧值（0.05 FP/s、+50/级）在同样乘区下只有 6~11 分钟就满仓，FP 升级价格却要几千点，
//   于是「获取 / 上限扩容 / FP 升级」三条速度完全脱节。
// 「1 小时」是中盘（乘区 5~8×）的锚点：前期乘区低会慢于 1 小时，这符合「获取速度谨慎」；
//   终局乘区极高时仍会短于 1 小时，若要全程锁死需让上限随有效产出动态联动（会随研究/政策跳变并钳余额），
//   本轮刻意不做，保留上限只由「誓约圣龛」逐级购买决定的可预期性。
export const FP_BALANCE = Object.freeze({
  targetFillSec: 3600,        // 上限目标：约 1 小时产出
  referenceRateMult: 5,       // 中盘有效乘区参考值（研究 / 遗物 / 政策 / 班组叠加）
  ratePerTempleLv: 0.01,      // 原 0.05 → 降低获取速度
  capBase: 100,
  vowGrant: 4000,             // v3.12.18：初誓赠礼——唤醒即得（= 圣印首价），解锁期不再对着 100 上限攒 4000
  capPerVaultLv: 180,         // 原 50 → 提高购买上限所加的值 = rate × 3600 × referenceRateMult
  capVaultGrowth: 1.15,       // 与其它仓库一致：逐级 +15%
  sealCapPerLv: 20,
});

export const BALANCE = {
  // v4.2.X：职级点加速的软递减真源——前 softCap 点全额 +perPoint%，超出部分按平方根减速。
  //   旧实现 1+PP×0.1 线性无上限，终章一次晋升 PP 600→3007 令全局乘区 61×→301×（正反馈爆炸）。
  //   前 30 点完全不变（保住 v3.12.0 既定的早期手感），30 点后按 sqrt 减速，3007 点 ≈20×（仍有成长感）。
  prestigeBoost: { perPoint: 0.10, softCap: 30, tailScale: 3 },
  // 初始与前期
  initialEp: 0, // v2.8.1：EP 开局不送（新档从 0 开始，靠点击/线程产出起步）
  scribble: { base: 120, cps: 0.12 },  // v2.8.27：首轮 7-10 天节奏——基础成本 ×3、产出 ×0.5（原 v2.8.3 base 40/cps 0.25）
  script: { base: 960, cps: 0.85 },  // v2.8.27：×3 / ×0.5
  parallel: { base: 10800, cps: 3.5 }, // v2.8.27：×3 / ×0.5
  atrium: { base: 1.5e4, rate: 0.15, epRate: 450, growth: 2.2 }, // v5.0 反馈：购买价 3e4→1.5e4，持续 EP 消耗 300→450/s
  // v3.4.0 反馈③：异兽孵化（EP→PT）统一配置——此前 5000 EP/s 与 0.00003 PT/EP 硬编码在 main.js/pets.js 两处，
  // 产出与消耗口径易漂移（线程加成只乘产出、不乘消耗 → 线程越多单位 PT 越便宜）。
  // 新口径：15000 EP/s/级 ÷ 15 万 EP/PT = 0.10 PT/s/级（boost 1）；原 5000 EP/s → 0.15 PT/s（3.3 万 EP/PT）。
  // 即：PT 产出 -33%，单位 PT 的 EP 成本 ×4.5；线程加成同时乘「消耗」与「产出」，EP/PT 恒定。
  // v2.8.0 反馈④：孵化工坊更贵、但持续 EP 消耗下调 20%（产出 0.1 PT/s 不变）
  hatch: { epPerSec: 6000, epPerPt: 120000 }, // v5.0 反馈：EP 消耗 4000→6000/s；PT 产出 0.10→0.05/s（低于灵感工坊 RP 0.15/s），单价同步 120000
  //   期望「1~2 只异兽养活无压力、第三只略缺」；砍产出速率而非 epPerPt（12000 会破坏 rp<dm<pt<fp 单价阶梯）
  oracle: { base: 5e11, rate: 2 },
  thread: {
    firstCost: 360, baseOutput: 1.0, baseOutputJitter: 1.0, salaryBase: 1.12, salaryPerThreadCap: 1.8, // v2.8.27：线程成本 ×3、基础产出 ×0.5（首轮 7-10 天） // v2.8.24 ③：线程薪资大幅上调（1.04→1.12 指数增长、单线程封顶 0.9→1.8/s）——EP 一天爆仓根因是持续消耗占比过低（产出 329K/s 时消耗仅 200/s）
    crewUnlockThreads: 10, // v3.6.2 反馈①：班组面板 ≥10 条线程后解锁
    // v3.4.8 反馈⑥：薪资保底改「产出:薪资 ≈ 1.5:1」——原保底仅 10%（产出 20.97K/s 时薪资才 452/s，比例 46:1）。
    //   现在薪资下限 = 线程产出 × (1/1.5) ≈ 66.7%，班组面板恒为 1.5:1 左右（消耗成为主要 EP 去向）
    salaryOutputRatio: 1 / 1.5,
    // v1.3 模块 C：线程薪资四态状态机（设计文档 §2 数值框架）
    // v4.4.0 P2 游戏天化：全部时间阈值改「游戏时」口径（1 游戏时 = 25s 真实 = 1/24 游戏天；
    //   离线/暂停不推进，与编年史节拍钟同源）。数值换算：30s→1.2 / 60s→2.4 / 1800s→72 / 15s→0.6 / 5s→0.2 / 120s→4.8。
    wages: {
      warnGh: 1.2,          // 黄线：EP < 1.2 游戏时薪资 → 欠薪
      debtMult: 0.7,        // 欠薪产出系数
      dormantAfterGh: 2.4,  // 连续欠薪 2.4 游戏时 → 强制休眠
      keepCostMult: 0.3,    // 休眠期保命成本 = 薪资 ×0.3
      loseAfterGh: 72,      // 休眠持续 72 游戏时（3 游戏天）→ 流失预警
      loseChancePerGh: 0.1, // 流失预警期每 2.4 游戏时 10% 概率流失 1 线程
      loseEveryGh: 2.4,     // 流失判定节拍（游戏时）
      recoverGh: 2.4,       // 恢复线：2.4 游戏时薪资
      bufferGh: 0.6,        // 休眠恢复缓冲 0.6 游戏时 → 满薪
      transitionGh: 0.2,    // 状态转换过渡（欠薪→恢复需 0.2 游戏时维持，不瞬间切换）
      restBonusMult: 1.5,   // 休眠/流失 ≥2.4 游戏时恢复后补偿——产出 ×1.5 持续 4.8 游戏时（真实秒落地）
      restBonusGh: 4.8,
      restCompGh: 2.4,      // 休眠补偿门槛（持续 ≥2.4 游戏时后恢复）
    },
    // v3.3.0 线程绑定系统数值（绑定到 EP 转化类生产建筑后的产出/消耗/加成/等级）
    binding: {
      outputFactor: 0.6,        // 绑定非擅长岗位：该线程自由 EP 产出 ×0.6（产出被抽调 → ep 产出减少）
      salaryFactor: 1.5,        // 绑定非擅长岗位：该线程消耗 ×1.5（线程消耗增多）
      lazyOutputFactor: 0.4,    // 懒惰线程绑定：自由产出 ×0.4
      lazySalaryFactor: 2.25,   // 懒惰线程绑定：消耗 ×2.25
      // v3.6.3 反馈②：超线程岗位（无需解锁任何模块即可分配）
      hyperOutputMult: 1.1,     // 该线程自由 EP 产出 ×1.1
      hyperSalaryMult: 1.1,     // 该线程消耗 ×1.1
      matchLevelBonus: 0.04,    // 每级：匹配岗位转化加成 +4%/级（v3.3.1 反馈⑩：转化加成略微下调）
      mismatchLevelBonus: 0.01, // 每级：非匹配岗位转化加成 +1%/级
      matchProfBonus: 0.15,     // 匹配岗位额外转化加成 +15%（v3.3.1 反馈⑩：25%→15%，消耗增多的收益略微减少）
      mismatchProfBonus: 0.03,  // 非匹配岗位额外转化加成 +3%
      leaderBonus: 0.08,        // 领导者绑定额外 +8%（旧档残留绑定兼容兜底，正常路径不可达）
      // v4.3.23 反馈①：领导升级改革——废除独立 leaderLv/手动升级按钮/领导津贴三键
      //  （leaderLevelBonusPerLv/leaderEpPerSecPerLv/leaderLevelCap 下线）。领导等级走
      //   普通线程等级路径（c.level，在岗积 XP 自动升级）。
      // v4.3.25 反馈③：全局加成改为线性——Lv1 = +1.00%，每级 +0.01 个百分点
      //  （Lv2 = +1.01%，Lv10 = +1.09%）；不再乘 levelMultPerLevel（+8%/级 只放大
      //   普通线程个人产出与薪资，不能顺带把全局加成放大到 1.72%）。
      leaderGlobalPerLeader: 0.01,   // Lv1 基础全局产出 +1%（固定，不吃研究点放大）
      leaderGlobalPerLevel: 0.0001,  // 每级额外 +0.01 个百分点（0.0001 = 0.01%）
      xpPerSec: 1,              // 在岗每秒 XP 基础
      xpSuitableMult: 2.5,      // 匹配/领导岗位 XP ×2.5（合适岗位等级涨得多）
      xpCap: 6000,              // XP 上限（封顶等级用）
      levelMultPerLevel: 0.08,  // 每级个人产出 +8%（高等级加成高）
      levelCap: 10,             // 等级上限
      lazySpawnChance: 0.12,    // 懒惰职业出现概率（负面线程少）
      autoAssignShare: 0.7,     // 招募时按需求建议职业的概率（AI/手动招募与职业联动）
    },
  },
  // v2.7.1：线程懒惰态（EP 满上限惩罚）——持续满上限后线程怠工：产出降、消耗升，
  // 使消耗 > 产出（鼓励玩家持续投入 EP 而非囤满挂机）；EP 跌到 0 或任意升级/购买解除
  lazy: { afterSec: 60, prodMult: 0.25, costMult: 2.5 }, // v2.7.1：怠工幅度保证任意阶段消耗>产出（单线程 3/s×0.25 < 薪资 0.5/s×2.5）
  // v1.3 模块 D：探采平台联动数值
  vehicles: {
    ids: ['scooter', 'convoy', 'orbital', 'submersible'],
    // v3.3.8 反馈①：整体重标定——探采不再吃班组乘区，改为「低兑换率 + 按秒连续结算」
    // v3.4.0 反馈④：DM 产出再降（27 辆 ≈ 15 DM/s → ≈1 DM/s），单位 DM 的 EP 成本 ×5（汇率随辆数递增照旧）
    // v5.2.5（用户 12-12）：「探采数值参考灵感工坊和孵化——少量建筑、高 EP 消耗、少 DM 获取」。
    //   口径与两张转化卡同构：每座建筑有明确的「−X EP/天 → +Y DM/天」，EP 侧明显大于 DM 侧。
    //   EP→DM 单价 4500 → 7500（+67%，贴着 EP 单价阶梯上限 fp=8000 取；再高就必须连圣所单价一起抬），
    //   DM 产出 0.1/0.2/0.5/1.0 每分钟 = 1/2/5/10 DM/游戏天（1 天 = 600 秒 = 10 分钟）。
    //   满配 4 座（各 1 辆）= −225 EP/s（≈ −135K EP/天）→ +1.8 DM/min（= 18 DM/天）。
    epPerDm: 7500,
    epPerDmGrowth: 1.06,                // v3.3.8：逐辆递增保留（防纯堆量摊薄），27 辆 ≈ ×4.8
    // v5.2.7 反馈：按解锁顺序探采平台消耗需高于灵感工坊（450 EP/s）、产出需低于灵感工坊（0.15 DM/s）
    //   且高于孵化工坊（0.05 PT/s）。首档 4.8 DM/min = 0.08 DM/s → EP/s = 7500×0.08 = 600。
    dmRates: [4.8, 9.6, 24, 48],       // 每分钟 DM：4.8/9.6/24/48 DM 每游戏天
    collectInterval: 60,                     // 采集 roll 周期（秒）
    tierDmBonus: [0, 0, 1, 1, 2],           // 封印裂隙 DM 加成（按最高档 0~4）
    embraceBonusSec: 5,                     // 拥抱裂隙爆发时长加成（秒 × 档位）
    // v5.4.0（用户 12-16）：探采平台是「设施」而非载具展示；对外统一按设施等级定价，
    //   参考灵感工坊 base 1.5e4 / growth 2.2，购买次数随成长快速下降。
    platformBase: 15000,
    platformGrowth: 2.2,
    // v5.3.1：载具协议（protocolMult / protocolDmCost）随 P房加成一起删除。
  },
  // v1.3 模块 B：功能建筑（一次性多级，效果经读侧修饰 wages 生效值）
  // v2.1：数据中心随 RESCALE 重标定——原 base 1e6 growth 10 在终局上限（≈3.7e11）下远期失衡，
  // 重标为 base 8e4 growth 4（三档 8e4 / 3.2e5 / 1.28e6），并纳入 30% 防死锁钳制（组长硬性要求：DC 三档成本随 cap 曲线重标定）
  buildings: {
    canteen:    { id: 'canteen', name: '能量食堂', levels: 3, base: 2e5, growth: 8,  desc: ['欠薪时产出 70% → 80%', '欠薪时产出 80% → 90%', '欠薪时产出 90% → 95%'] },
    dorm:       { id: 'dorm', name: '休眠舱', levels: 1, base: 5e4, growth: 1,  desc: ['休眠期保命成本 -50%'] },
    dock:       { id: 'dock', name: '维修坞', levels: 1, base: 2e6, growth: 1,  desc: ['线程维护：流失概率 -50%'] }, // v2.8.19：效果实装、描述明确
    datacenter: { id: 'datacenter', name: '数据中心', levels: 3, base: 8e5, growth: 4, desc: ['每 10 线程全局产出 +5%，EP 存储上限 +10,000', '每 10 线程全局产出 +10%，EP 存储上限 +25,000', '每 10 线程全局产出 +15%，EP 存储上限 +50,000'] },
    abyss_fishbowl: { id: 'abyss_fishbowl', name: '深渊鱼缸', levels: 3, base: 5e5, growth: 1, desc: ['DM 采集效率 +20%', 'DM 采集效率 +40%', 'DM 采集效率 +60%；裂隙封印奖励 +5 DM'] },
    wish_well: { id: 'wish_well', name: '许愿池', levels: 1, base: 1e5, growth: 1, desc: ['万一呢？'] }, // v3.2.3 反馈②：文案回归「万一呢？」（原长说明过详）；v3.0.3：从研究升级移入通用设施
  },
  // ===== v2.1 建筑驱动转向（PM 设计文档 §2.2 + 终章 RESCALE 价梯，唯一数值基准）=====
  // 级制红线：重复购买即升级（KG 工坊模式），effect = value × level；效果类 ≤9 级、乘算锚点 ≤3 级、扩容类 ≤20 级，禁止无限堆叠
  // 价格 = base × growth^当前级 × costMult()（沿用 v1.3 模块 B 公式）
  // unlockTech = 原 52 科技 ID（作 RP 解锁定价基准：原 RP × buildingUnlockRatio）；保留钥匙（click_up 等 6 项）另作族门控
  buildingsV21: [
    // ---- 组 A · 全局乘数（10 座）----
    // v3.4.2 反馈①「效能建筑还是太便宜了，提升多消耗又少」：全组重标价（满级总投入与收益同阶）。
    // v3.7.4 反馈①「加成和价格不成比例、显示文案不同」：入门三座按 aBase 重排，全组 desc 走 aGain。
    //   价效阶梯（Lv.0 每 +1% 的单价）：入门三座 3e4 → 调度中枢 6e4 → 锚链 1e5~2.16e5，单调递增。
    // v5.0 反馈：基础玩法增产过快——全组加成幅度减半，售价不变（aBase 仍用原百分比定价）。
    { id: 'warmup_node',    name: '预热节点',   cat: 'A', cap: 5, base: aBase('globalAdd', 0.02), growth: A_GROWTH, unlockTech: 'warmup',    ...aGain('globalAdd', 0.01) },
    { id: 'eff_tower',      name: '效能尖塔',   cat: 'A', cap: 9, base: aBase('globalAdd', 0.06), growth: A_GROWTH, unlockTech: 'eff2',      ...aGain('globalAdd', 0.03) },
    { id: 'double_workshop',name: '双倍工坊',   cat: 'A', cap: 9, base: aBase('globalMul', 1.09), growth: A_GROWTH, unlockTech: 'speed2',    ...aGain('globalMul', 1.045) },
    { id: 'dispatch_hub',   name: '调度中枢',   cat: 'A', cap: 9, base: 2.4e6, growth: 1.40, unlockTech: 'auto2', minMile: 5,     ...aGain('globalAdd', 0.06) },
    { id: 'quantum_stacker',name: '量子叠加器', cat: 'A', cap: 3, base: 2e9,   growth: 1.45, unlockTech: 'quantum2', minMile: 6,  ...aGain('globalMul', 1.07) },
    { id: 'singularity_core',name: '奇点反应堆',cat: 'A', cap: 3, base: 2.6e6, growth: 1.48, unlockTech: 'singular',  ...aGain('globalMul', 1.09) },
    { id: 'transcend_temple',name: '超越圣殿', cat: 'A', cap: 3, base: 3.2e6, growth: 1.48, unlockTech: 'transcend', ...aGain('globalMul', 1.07) },
    { id: 'ascend_spire',   name: '飞升尖塔',   cat: 'A', cap: 3, base: 3.8e6, growth: 1.50, unlockTech: 'ascend',    ...aGain('globalMul', 1.07) },
    { id: 'eternity_hall',  name: '永恒回廊',   cat: 'A', cap: 3, base: 4.6e6, growth: 1.50, unlockTech: 'eternity',  ...aGain('globalMul', 1.08) },
    { id: 'end_shrine',     name: '终焉圣殿',   cat: 'A', cap: 3, base: 5.4e6, growth: 1.50, unlockTech: 'true_end',  ...aGain('globalMul', 1.09) },
    // ---- 组 B · 点击乘数（7 座）----
    // v2.6.3 反馈①：移除「点击与暴击」B 分区（弱化主动点击宗旨；field_1~4 / crit_furnace / crit_reactor / crit_reactor_2 全删；已购旧档乘区随 fx 表缺失自然失效）
    // v5.6 反馈②：线程与职级 / 成本折扣 / 调度中枢 / 研究与事件整组基础价 ×5（保留原解锁里程碑）。
    // ---- 组 C · 成本折扣（6 座）----
    // v3.4.2 反馈①：折价类同样重标价（成本 ×0.98/级 的复利极强，原 3 万起、5 万即可买到永久降本）
    // v3.4.5 反馈①：降本类再大幅涨价 + 加成削弱——折价是「对所有后续消费永久生效」的复利，
    //   旧口径满档累计 ×0.511（全部成本几乎对半砍）而总投入不到 5,000 万，明显过强。
    //   新口径：单价 ×5~12、每级折价幅度收窄一档 → 满档累计 ×0.742（约 26% 折扣），总投入 ≈6.3 亿 EP。
    //   minMile：按原档位显式锁定，避免涨价后一律被 unlockMilestoneV21 顶到 m7。
    // v5.0 反馈：基础玩法降本幅度减半，售价不变。
    { id: 'bargain_shop',   name: '议价坊',     cat: 'C', cap: 5, base: 5e9, growth: 1.45, unlockTech: 'cheap_start',fx: { key: 'costMul', value: 0.995 },  minMile: 5, desc: '每级所有成本 -0.5%' },
    { id: 'negotiate_seat', name: '谈判席',     cat: 'C', cap: 3, base: 2.4e7, growth: 1.48, unlockTech: 'cost_opt',   fx: { key: 'costMul', value: 0.99 },  minMile: 6, desc: '每级所有成本 -1%' },
    { id: 'purchase_office',name: '采购总署',   cat: 'C', cap: 3, base: 1e8,   growth: 1.50, unlockTech: 'cheap2',     fx: { key: 'costMul', value: 0.9875 }, minMile: 7, desc: '每级所有成本 -1.25%' },
    { id: 'purchase_office_2',name: '采购总署·聚',cat:'C',cap: 2, base: 1.6e8,   growth: 1.50, unlockTech: 'cost3',      fx: { key: 'costMul', value: 0.985 },  minMile: 7, desc: '每级所有成本 -1.5%' },
    { id: 'purchase_office_3',name: '采购总署·极',cat:'C',cap: 1, base: 4e8,   growth: 1.30, unlockTech: 'grand_cost', fx: { key: 'costMul', value: 0.975 },  minMile: 7, desc: '所有成本 -2.5%' },
    { id: 'focus_core',     name: '专注心核',   cat: 'C', cap: 1, base: 6e6,   growth: 1.25, unlockTech: 'focus_opt',  fx: { key: 'focusCost', value: 0.94 }, minMile: 5, desc: '专注成本 -6%' },
    // ---- 组 D · 上限扩容 / 组 G · 离线效率（v3.4.5 反馈③：整组从效能建筑删除）----
    // 删除原因：EP 上限已由升级商店的「存储节点 / 备用粮仓 / 深井仓储」+ 三仓库（矩阵存储库/饵料仓库/星尘金库）
    // 承担，离线效率/上限改由「远程协作」科技基线 + 天赋/遗物/研究/镜像提供（v5.1.8：离线升级已下线），
    // 效能建筑里这一组长期只剩「一组一卡」的碎标题与重复入口。旧档已购等级保留在存档中（不再产生效果）。
    // ---- 组 E · 线程产出（3 座）----
    // v5.0 反馈：删除节能电池 I/II（线程薪资 -10%/-15%）——薪资不再有任何减免来源。
    // 红线保留：产出族（coop_hall）满档扩展级 ≤ m=9 期上限 4.0e7。
    // v5.0 反馈：线程产出加成减半，售价不变。
    // v5.5（用户 12-16）：线程与职级组解锁后必须有可购升级项——三座建筑不再被旧里程碑档位卡住。
    { id: 'coop_hall',      name: '协作大厅',   cat: 'E', cap: 5, base: 1.6e6,  growth: 1.38, unlockTech: 'teamwork',   minMile: 0, fx: { key: 'threadAdd', value: 0.04 }, desc: '每级线程产出 +4%' },
    { id: 'team_temple',    name: '团队圣堂',   cat: 'E', cap: 3, base: 1e7,  growth: 1.42, unlockTech: 'team2',      minMile: 0, fx: { key: 'threadMul', value: 1.15 }, desc: '每级线程产出 +15%' },
    { id: 'super_team',     name: '超级团队殿', cat: 'E', cap: 2, base: 2.3e7,growth: 1.45, unlockTech: 'team3',      minMile: 0, fx: { key: 'threadMul', value: 1.4 },  desc: '每级线程产出 +40%' },
    // ---- 组 F · RP 加成 ----
    // v5.0 反馈：删除全部「提升晋升奖励」的升级项（初探实验台 / RP 蒸馏塔 / 深度实验室 /
    //   理论突破台 / 传奇研究所）——晋升 RP 不再受建筑倍率影响（rpMult 恒为 1）。
    // v2.7.4 ⑦：灵感蒸馏塔——主动消耗 EP 转化 RP（cat F via upgrade，主商店显示；RP 解锁后可用）
    { id: 'rp_distill',     name: '灵感蒸馏塔', cat: 'F', unlimited: true, cap: 20, base: 1e4, rpCost: 20, growth: 1.25, unlockTech: null, via: 'upgrade', fx: { key: 'rpDistill', value: 0.06 }, desc: 'RP 蒸馏效率每级 +6%' }, // v5.0：减耗幅度减半
    // ---- 组 H · 事件/项目（6 座；v3.4.2 反馈①：base ×3、growth 陡化）----
    { id: 'chance_sensor',  name: '机会感知器', cat: 'H', cap: 3, base: 1.2e6,  growth: 1.45, unlockTech: 'patience', minMile: 5,   fx: { key: 'eventFreqAdd', value: 0.15 }, desc: '每级随机事件触发频率 +15%' },
    { id: 'chance_sensor_2',name: '机会感知器·锐',cat:'H',cap: 2, base: 3.6e6, growth: 1.45, unlockTech: 'event_boost', minMile: 6,fx: { key: 'eventRewardAdd', value: 0.50 }, desc: '每级随机事件奖励 +50%' },
    { id: 'lucky_nebula',   name: '幸运星云',   cat: 'H', cap: 2, base: 7.2e6,  growth: 1.45, unlockTech: 'luck', minMile: 7,       fx: { key: 'eventFreqAdd', value: 0.50 }, desc: '每级事件触发频率 +50%' },
    { id: 'event_tide_lab', name: '事件潮汐所', cat: 'H', cap: 1, base: 9.6e6,  growth: 1.30, unlockTech: 'event3', minMile: 7,     fx: { key: 'eventFreqMul', value: 2 },  desc: '事件触发频率 +100%' },
    { id: 'proj_supervisor',name: '项目督导室', cat: 'H', cap: 2, base: 2.8e6, growth: 1.45, unlockTech: 'morale2', minMile: 6,    fx: { key: 'projRewardAdd', value: 0.50 }, desc: '每级项目奖励 +50%' },
    { id: 'proj_parallel',  name: '项目平行台', cat: 'H', cap: 1, base: 9.6e6,  growth: 1.30, unlockTech: 'project2', minMile: 7,   fx: { key: 'maxProjects', value: 2 },   desc: '可并行任务 +2（同时进行 2 个）' },
    // ---- 组 I · 晋升/职级 ----
    // v5.0 反馈：删除全部「提升晋升奖励」的升级项（轮回圣殿 / 传奇职级殿）——
    //   晋升职级点不再受建筑倍率影响（ppMult 恒为 1）。
    // v3.4.5 反馈③：原「既有升级体系镜像」四条（存储节点/缓存优化/备用粮仓/深井仓储，cat D via upgrade）
    // 一并移除——它们本就在升级商店售卖，在效能建筑里是重复入口，也是「存储与续航」整组删掉后残留的空组来源。
  ],
  // v2.1：删除科技的解锁 RP 定价（原 RP × 比例），供 buildingsV21 解锁定价与存档迁移使用
  buildingUnlockRatio: 1.5,
  legacyTechRp: {
    warmup: 5, cheap_start: 4, lean: 5, cost_opt: 5, click_up: 5, offline1: 8, offline_s: 6,
    focus_opt: 8, eff2: 10, crit_click: 10, patience: 10, extra_click: 6,
    speed2: 15, remote: 15, rp_boost: 15, click10: 20, cheap2: 20, offline16: 20, cps_crit: 25,
    morale2: 25, teamwork: 12, fuel_eff: 14, rp_first: 18, event_boost: 22,
    quantum2: 40, offline24: 40, prestige2: 50, singular: 80, mega_click: 60, cost3: 60, rp2: 70,
    luck: 50, auto2: 35, team2: 45, fuel2: 55, rp3: 65,
    transcend: 100, ascend: 150, eternity: 200, grand_cost: 150, grand_off: 120, deep_space: 180,
    grand_pp: 180, grand_rp: 180, project2: 100, crit2: 150, grand_click: 200, true_end: 500,
    event3: 110, team3: 160, entropy_reduce: 75, ai_core: 50,
  },
  // v2.1：保留科技（解锁钥匙）——仅 6 项，其余 46 项效果全部迁移到建筑
  v21KeyTechs: ['click_up', 'offline1', 'focus_opt', 'entropy_reduce', 'deep_space', 'ai_core'],
  // v2.1：组 D 扩容建筑防死锁钳制（与 storageAntiDeadlockRatio 同口径）
  // v2.4：新增多效果上限建筑（abyss_reservoir/resonance_chamber/dm_condenser）同步纳入 30% 钳制
  // v3.4.5 反馈③：原组 D 扩容建筑（量子缓存池/维度压缩仓/超限储存器/深渊蓄能池/共鸣回廊/深渊凝析塔）随
  // 「存储与续航」整组删除，30% 防死锁钳制名单随之清空——现仅升级商店的 storage/cache 仍走 CAP_EXPANSION_IDS 钳制。
  v21CapClampIds: [],
  // v2.2 岔路口重设计：三栋互斥定向建筑（PM §2——资产持有即走向；纯走向声明，无数值效果，
  // 不混入 buildingsV21 表以便族升级断言圈定范围；先例 abyss_fishbowl / compiler_temple 风味建筑）
  crossroadBuildings: [
    { id: 'order_pillar', name: '秩序奠基塔', cat: 'X', cap: 1, base: 3e5, growth: 1, unlockTech: null, fx: null, desc: '立誓秩序：本局与转生均走向秩序重构者线' },
    { id: 'abyss_anchor', name: '裂隙共鸣锚', cat: 'X', cap: 1, base: 3e5, growth: 1, unlockTech: null, fx: null, desc: '立誓深渊：本局与转生均走向深渊行者线' },
    { id: 'faith_shrine', name: '信仰圣龛',   cat: 'X', cap: 1, base: 3e5, growth: 1, unlockTech: null, fx: null, desc: '立誓信仰：本局与转生均走向信仰传播者线' },
  ],
  // v2.2：定向建筑 ↔ 故事线 双射
  // v2.7.3 ⑤：轮回（终极重置）——回响获取克制：8×√(本局成就评分)，单次上限 100；
  // 升级克制：基准 50 × 1.6^级，cap 3~5，回响池有限 → 自然克制增长
  reincarn: {
    // v4.2.X：轮回已移除，回响结算并入晋升。晋升频率 3~5 天/轮（远高于旧轮回），
    //   故单次增益从 8×√score 降为 2×√score、上限 100→60，避免与 PP 软递减的克制目标冲突。
    echoBase: 2, echoCap: 60,
    echoPerPoint: 0.05, // v4.2.X：每点回响全局 +5% 的单一真源（原 economy.js 内联 0.05，文案/测试各写一份）
    // 5.3：回响评分改用「进度」而非货币余额——封印数/深渊等级、深潜深度、宗教残页/圣所，
    //   避免玩家囤余烬/信仰换元层收益。
    scoreWeights: { prestige: 2, delve: 0.5, rift: 0.1, religion: 0.05 },
    needEp: 1e9, // v4.2.X：轮回已移除，此项保留供历史存档兼容（不再作为任何门槛判定）
    // v2.8.4：深渊遗存——每次轮回按本局最强维度自动携带 1 座（跨轮回保留，cap 3，克制）
    // 参考 KG：跨周期资源通过「建筑」承载而非直接继承数值
    legacy: [
      { id: 'relic_core',   name: '湮灭核心', fx: 0.25, needKey: 'delve', need: 5,   desc: '全局产出 +25%/座' },
      { id: 'relic_vault',  name: '记忆库',   fx: 2.0,  needKey: 'colony', need: 5,  desc: 'EP 存储上限 +100%/座' },
      { id: 'relic_anchor', name: '虚空锚',   fx: 0.25, needKey: 'rift', need: 10,  desc: '余烬产出 +25%/座' },
    ],
    legacyCap: 3,
    upgBase: 50, upgGrowth: 1.6,
    upgs: [
      { id: 'echo_global', name: '回响增幅', cap: 5, desc: '回响全局倍率 +30%/级' },
      { id: 'echo_rift', name: '裂隙共鸣', cap: 3, desc: '余烬获取 +100%/级' },
      { id: 'echo_delve', name: '深潜共振', cap: 3, desc: '深潜产出 +50%/级' },
      { id: 'echo_faith', name: '信仰共鸣', cap: 3, desc: 'FP 产出 +50%/级' },
      { id: 'echo_pet', name: '异兽共鸣', cap: 3, desc: '宠物经验获取 +100%/级' },
      // v2.9.0 大项②（参考 KG 长线克制）：扩充回响升级——存储维度
      // v5.0 反馈：删除「薪酬共鸣」（线程消耗 -6%/级）——薪资不再有任何减免来源。
      { id: 'echo_storage', name: '仓储共鸣', cap: 3, desc: 'EP 存储上限 +25%/级（跨晋升）' },
    ],
  },
  crossroadToLine: { order_pillar: 'line_order', abyss_anchor: 'line_abyss', faith_shrine: 'line_faith' },
  lineToCrossroad: { line_order: 'order_pillar', line_abyss: 'abyss_anchor', line_faith: 'faith_shrine' },
  // v2.4：族升级仅保留产出族（组E 非锚点 3 座）。扩容族（组D）随 KG 模式改造整体移除——
  // 扩容类建筑已无限升级（unlimited），族升级的「等级上限扩展」失去钳制对象，档位删除（历史 v2.2 规划 20→25→30→35 废止）。
  familyUpgradeTiers: {
    output: {      // 产出族（PM 终稿 7698334831112899877 白名单口径：组E 非锚点 3 座，组B 整组不开放）
      cats: ['B', 'E'],
      tiers: [
        { rp: 350000,  milestone: 9, addCap: 3 },   // 9→12；反解见 artifacts/v22-rp-recalb.py（12.5h 可达，两档合计 1.25M ≤ 60%×终态结余 2.13M）
        { rp: 900000,  milestone: 9, addCap: 4 },   // 12→16（硬顶 16 钳制）；17.8h 可达
      ],
      hardCap: 16,
    },
  },

  // v1.3 模块 A：AI 助手
  ai: {
    // 基础节拍 = 一个潮汐相位（150 秒）→ 游戏的一天（4 个相位）触发 4 次。
    // 注意：此处与 tide.phaseDuration 保持一致，供拟态矩阵 / 混沌触须 / 永恒拟我按比例缩减。
    interval: 150,
    // v3.11.2：AI 助手由「一次性消耗品（每次动作烧 1 名 + 自动补给流）」反转为「常驻班组」——
    // 助手是自动化工人池，自动分配到开启的动作岗位，每动作每周期执行次数 = 分配工人数（越多越强）。
    // 因此删除自动补给流，购买价仍温和递增（天然限购），购买 = 扩编。
    assistants: {
      baseCost: 8e6,          // v3.12.0 反馈⑥：首名 2e6 → 8e6（×4）。30 天实测 5e7 会把首购推到 D20、前 19 天 AI 全线停摆，故回调到中期可负担
      costGrowth: 1.28,       // v3.12.0 反馈⑥：1.12 → 1.28；第 10 名价由 6.2e6 抬到 9.4e7（×15），长期稀缺化才是涨价主体
      researchDiscountCap: 3, // v3.12.0：拟我系研究最多摊薄 ×3，避免满级把涨价整段抹平
      cap: 30,                // v5.6：AI 助手总上限固定 30（研究扩编与旧 EP 入口共用）
    },
    reserveOptions: [0.1, 0.3, 0.5], // 预留线三档（EP 上限比例）
    defaultReserve: 0.3,
    // v2.5.5：AI 自动购建（全部资源点解锁后可激活）
    // v4.0.3 反馈①：取消独立购买间隔档位（5/10/30/60s）与「下次购建 Xs」倒计时——
    //   自动购建与自动升级同一节拍（每个 AI 决策周期结算一次，间隔由 BALANCE.ai.interval 及缩减项统一决定）。
    aiAutoBuild: {
      activateCost: 6000,           // 激活消耗（研究点 RP，一次性；v3.12.13 ⑥ 自动购建能力迁研究点，由 EP 改为 RP）——v4.8.9：4000→6000（中期 RP 需求继续抬高）
    },
    // v4.6.33 反馈：自动买粮与自动购建同款——研究点一次性购买激活（需 AI 助手已解锁 ∧ 已养异兽），
    //   未购买前动作卡不出现、AI 不会自动补粮。
    feedIntervalDays: 1,         // v4.6.44 用户反馈：自动买粮每游戏天检查一次（原跟随 5 游戏秒决策周期，频率过高）
    aiAutoFeed: {
      activateCost: 6000,          // 激活消耗（研究点 RP，一次性）——v4.6.34：400→1000，与自动购建同档（都是改变 AI 能力的一次性解锁）；v4.8.9：4000→6000
    },
    // v5.2.22（第 6 轮反馈）：自动买内存——与自动购建/自动买粮同款研究点一次性激活（需 AI 已解锁 ∧ P房已开放）。
    aiAutoMem: {
      activateCost: 6000,
    },
  },
  // v3.6.0 星际探索：按星系分组的专属资源 + 跃迁（相对论）配置
  starRes: {
    // 5.3：星尘合并为 3 种（原 voidmite/dmite/plasma 1:1 合并为 voidcrystal）
    labels: { stardust: '星尘', exo: '异星遗物', voidcrystal: '虚空结晶' },
    groups: [
      { id: 'g1', name: '猎户臂',       res: ['stardust', 'voidcrystal'] },
      { id: 'g2', name: '英仙臂',       res: ['voidcrystal', 'exo'] },
      { id: 'g3', name: '矩尺臂',       res: ['exo', 'stardust'] },
      { id: 'g4', name: '盾牌-半人马臂', res: ['voidcrystal', 'stardust'] },
      { id: 'g5', name: '船底-外缘臂',   res: ['voidcrystal', 'exo'] },
      { id: 'g6', name: '本地泡',       res: ['stardust', 'exo'] },
    ],
  },
  jump: {
    c: 299792.458,          // 真空光速（km/s）——相对论跃迁硬约束
    // v5.4.6：跃迁加速从「只压缩 20%」调整为 γ=2（剩余时间减半），让一次跃迁有明显体感。
    baseSpeed: 0.8660254037844386, // √3/2 c：γ = 2，剩余航行时间 ×50%
    speedPerLevel: 0.05,    // 每级「跃迁理论」+0.05c（β 硬顶 0.99c）
    colonizeDiscount: 0.1,   // 殖民后探索成本 ×0.1（降一数量级）
    colonizeTimeDiv: 24,     // 殖民后时间从「天」转「小时」：÷24
  },
  subsist1: 0.25,
  subsist2: 0.35,
  // v2.1 专注成本（评审 D5 拍板：30 × 1.6^n，进 balance 统一管理）
  focus: { base: 30, growth: 1.6 },
  // v2.0.2 数值重设计（有限级制，用户硬约束「建筑数量受控」）：
  // 存储节点级价 150×1.25^级（温和上涨），级增量 +2,000 起步、逐级 ×1.12 递增；
  // v2.4 KG 模式改造：maxLevel 封顶解除（无限升级），级价与级增量公式不变，成本递增自然形成后期性价比递减；
  // 20 级参考值总上限 ≈146K；maxLevel 字段保留仅供存档兼容截断与历史断言参考，不再作购买上限
  // v3.4.6 反馈⑫：存储节点与备用粮仓曲线对调——「按照目前的数值，解锁应该先备用粮仓」：
  //   备用粮仓 = 前期防死锁关键件（12K 首购、+4,000/级 ×1.18 递增、20 级封顶、门槛 3.6K EP 先解锁）
  //   存储节点 = 粮仓打基础后的大宗扩容（45K 首购、+12,000/级恒定 ×1.20、无限级、后期单位价更优）
  // v3.4.7 反馈②：存储与资源建筑的「加成」也必须随等级递增（成本一直递增、加成恒定会让后期性价比崩坏）
  //   存储节点：+12,000/级起、逐级 ×1.15 累计（无限级）
  //   深井仓储：+800,000/级起、逐级 ×1.15 累计（终局大宗）
  //   缓存优化：+8,000/级起、逐级 ×1.15 累计（v3.4.7 反馈①：限购 5 级）
  // v5.5（用户 12-16）：存储节点/深井仓储过于便宜且加值过多 —— 大幅提价、压低级增量与递增倍率。
  storage: { base: 120000, growth: 1.30, capPer: 6000, capGrowth: 1.10 },
  // v3.4.6：备用粮仓升级曲线（原存储节点曲线整体平移过来）
  reserveBin: { base: 9600, growth: 1.45, capPer: 4000, capGrowth: 1.18, maxLevel: 20 },
  // v3.4.7：深井仓储 / 缓存优化的逐级递增加成配置（economy.epStorageCap 同源读）
  deepBin: { base: 8e6, growth: 1.30, capPer: 5e5, capGrowth: 1.10 },
  cacheUpg: { capPer: 8000, capGrowth: 1.15, maxLevel: 5 },
  storageMileBonus: 0.15,                                // 每个已达成里程碑：上限 +15%（乘算基座；v3.10.5 ④ 由 25% 放缓，抑制早期上限过快增长）
  // v3.6.4 反馈②：恢复「首次溢出后 ≈ 1~3 小时存满」的节奏，同时保留 v3.6.3 ① 的
  //   「上限不随线程数量/状态抖动」。做法是时间基座不读「实时 cps」，改读
  //   「结构性投入快照产能」：只在玩家买了升级/建筑（签名变化）时刷新一次产能，
  //   且单调不回落；线程招募、心情、薪资四态、懒惰、吞噬都不触发刷新。
  capHoursFloor: 3,   // 时间基座 = 快照产能 × 3 小时（v5.2.7：由 1 恢复 3，回到 v3.6.4 注释的「1~3 小时存满」设计带；
                      //   实测 ch4 仓储只有 2340s≈40 分钟产量 → 整章溢出 3.99e6=5.47% 产量被截断，
                      //   玩家一天挂机都会顶满并触发怠工。注意：该基座只在 _rpOverflowSeen（首次溢出）后生效，
                      //   所以「首次溢出解锁矩阵存储库」的早期节奏不受影响）
  capOverflowMult: 1.5, // 基座下限 = 结构性上限 ×1.5（v3.10.5 ④ 由 3 放缓）
  // v3.12.0 反馈③：时间基座的「相对硬顶」——过去 cap = cps×3600h + 结构性值，
  //   而 cps 快照单调不回落，后期产能 1e17 时上限被撑到 1e20 量级，备用粮仓 +4,000/级
  //   完全无感（玩家永不购买）。现在基座最多把结构性上限放大 capOverflowHardRatio 倍，
  //   且改用 max() 而非相加：买扩容会等比抬高最终上限，扩容件重新成为唯一成长来源。
  capOverflowHardRatio: 20, // v5.2.7：由 6 放宽到 20——3 小时基座在中期会被 6× 结构性上限卡住
                            //   （ch4 结构性约 3.2e5，6×=1.9e6 只够 40 分钟），时间基座等于没生效。
                            //   仍保留硬顶，防止 v3.12.0 那类「上限被一次高 cps 永久钉到 1e20」。
  // v5.2.7（用户 12-12 ch4/5 产量校准）：结构性快照的「强制刷新周期」（游戏秒）。
  //   旧实现只在结构性签名变化（买升级/建筑/科技）时刷新 basis —— 产能靠线程/全局乘区
  //   增长、或玩家几十天不买东西时，basis 会长期停在早期低值，时间基座随之失效，
  //   上限退回「结构性 ×1.5」= 只够 2~3 游戏天产量，于是满仓→怠工→溢出被截断。
  //   现在每 capBasisRefreshSec 游戏秒重算一次，且只允许上调（下滑仍只由签名变化触发，
  //   避免怠工 ×0.25 的瞬时低产能把上限压低）。
  capBasisRefreshSec: 60,
  // v2.0.2：数据中心每级额外增加 EP 存储上限（映射现有建筑，不造新概念）
  datacenterCapBonus: [0, 10000, 25000, 50000],
  // v2.0.2：防死锁硬约束——扩容项价格 ≤ 当前 EP 上限 ×30%（KG 谷仓模式：扩容永远只是存量的一小部分）
  storageAntiDeadlockRatio: 0.3,
  // v2.1 R3-D 裂隙封印成本改为当前上限的 30%~50%（脱离 log10(cps) 曲线）
  rift: {
    sealRatioMin: 0.3, sealRatioMax: 0.5,
    // v3.6.2 反馈②：裂隙改「N 条线程解锁 + 1 小时一遇 + 在场 10 分钟」——
    //   旧口径 10 分钟一遇 + 首次 90 秒必出，前期裂隙太密；现按用户口径重定节奏（哨站仍逐级 -25%，下限不变）
    // v4.3.0 深渊提前：threadUnlock 15→8（约 700 EP 累计，第一章末~第二章初可达），
    //   首现不再等 1 小时——firstSpawnSec 600s 必出，让「深渊是核心玩法」在第 1 章就给出第一口。
    //   后续节奏不变（1 小时一遇），只压首次等待；首现判定读 !S._riftSeen（首封/首抱后即回常规间隔）。
    // 5.3：一切耗时只用游戏天（1 游戏天 = 600 游戏秒）；这里的秒数即游戏秒。
    spawnSec: 6 * 600,              // 6 游戏天一次（哨站升级逐级 -25%，下限 1 游戏天）
    firstSpawnSec: 1 * 600,         // 首次裂隙 1 游戏天必出（_riftSeen 前生效，此后回 spawnSec）
    staySec: 1 * 600,               // 裂隙在场停留 1 游戏天（未操作自行闭合）
    threadUnlock: 8,                // v4.3.0：解锁门槛降为 ≥8 条线程（原 15——深渊提前开放第一波）
    levelNames: ['浅层裂隙', '中层裂隙', '深层裂隙', '深渊裂隙', '虚空之隙'],
    rpPerLevel: 0.5,                // 封印 RP 奖励（/级；RP 锚点解锁后生效）
    vsChance: 0.25,                 // 封印/拥抱 VS 概率（深潜解锁后）
    faithChance: 0.20,              // 封印/拥抱信仰概率（宗教解锁后）
    // 深入裂隙（第三选项）：持续 0.1 游戏天探索，产出递增、腐化累积。
    // v5.0：腐化满额（100%）的后果统一由深渊吞噬倒计时/命运抉择处理，深入不再额外结算失败扣款。
    delveDurSec: 0.1 * 600, delveDmPerLevel: 0.5, delveVsPerLevel: 0.2,

    // v3.4.9 反馈④：裂隙等级升级「主要提升净化消耗的 EP，速度只略微提升」——
    //   奖励改 +15%/级（原 ×lv，Lv10 是 Lv1 的 10 倍 → 产出过快）；腐化增速维持 ×lv（等级越高越依赖净化）；
    //   主动净化 EP 消耗改 ∫ 1+0.30×(Lv-1)（Lv10 ×3.7），让高裂隙等级的代价落在净化成本上
    delveRewardGrowth: 0.15, purgeCostPerLevel: 0.30,
    delveEpPerSec: 3.0,         // v2.8.14：深入探索期间消耗 EP（/秒/级，1 级 60s ≈ 180 EP）——EP 耗尽则停止获取奖励并失败
    // v3.4.8 反馈①：深入消耗改指数陡增（原线性 ×lv，高裂隙等级几乎免费）——
    //   消耗 = delveEpPerSec × delveEpGrowth^(Lv-1)：Lv1 3/s、Lv5 28/s、Lv10 232/s、Lv15 1.9K/s
    delveEpGrowth: 1.75,
    // v3.5.0 反馈①：腐化改「按次」定义——旧口径 0.83%/s ×Lv 在 Lv10 一次深入就爆到 100%，
    //   玩家完全没有操作空间。现在：Lv1 每次 33%（3 次填满 0→100%），裂隙等级每 +1 级多 10%，
    //   单次封顶 50%（升到高等级后 2 次填满）——节奏与「升级后 2 次」的口径一致。
    delveCorruptPerRun: 33.3,       // 单次深入（60s）累计腐化 %（Lv1）
    delveCorruptGrowth: 0.10,       // 裂隙每级 +10%（相对 Lv1）
    delveCorruptRunCap: 50,         // 单次深入腐化上限 %（2 次填满）
    delveBonusDm: 3,                // 完成额外 DM ×级
    // v5.2.2 反馈③：裂隙只产 DM，不再产余烬——余烬唯一来源是赛车胜出（约 1.2 / 游戏年）。
    //   旧 emberSeal/emberEmbrace/emberDelve 三键随裂隙余烬奖励一并下线；余烬价同步降到 1~5 量级，
    //   否则「首级 20 余烬」要等 16 游戏年，前期直接死锁。
    upgBase: 1, upgGrowth: 1.6,
    // v3.3.9 反馈⑤：裂隙等级改「科技树 · EP+DM 无限升级」——移除余烬探测井的等级上限职能，
    // 裂隙等级 = cps 潜力级（1~5）+ 科技等级（无限），每级提升奖励（DM/RP/余烬）
    levelTech: { baseEp: 2e5, epGrowth: 1.9, baseDm: 10, dmGrowth: 1.7 },
    upgrades: {
      sentinel: { name: '裂隙哨站', cap: 5, desc: '裂隙出现间隔逐级缩短（最短 1 天）' }, // v5.1.13：文案「下限 10 分钟」既残留分钟口径、也与实际下限（1 天）不符
      lens:     { name: '裂隙透镜', cap: 5, desc: '封印/拥抱的 DM·RP 奖励 +20%/级' }, // v4.3.21 反馈①：深入裂隙不产 RP 也不吃透镜，原「裂隙 DM/RP」文案误导
      charm:    { name: '裂隙护符', cap: 5, desc: '封印成本 -10%/级' },
      echo:     { name: '余烬共振', cap: 3, desc: '虚空碎片奖励 +50%/级' },
      // v2.8.30：裂隙自动动作（消耗大量余烬，单级；开关互斥最多开一个）
      auto_seal:    { name: '自动封印仪',   cap: 1, emberBase: 2, desc: '裂隙出现时自动封印' },
      // v4.3.3 反馈⑧：去「（-20% EP 换爆发）」「（消耗 EP/DM）· 开关在左侧自动转化」文案——
      //   三项统一在裂隙树内做互斥开关，细节只留 wiki。
      auto_embrace: { name: '自动拥抱协议', cap: 1, emberBase: 2, desc: '裂隙出现时自动拥抱' },
      auto_descent: { name: '无限深入',     cap: 1, emberBase: 2, desc: '裂隙出现时自动深入探索' },
      // v3.4.9 反馈②：昂贵的余烬升级——腐化每涨 5% 自动净化 5%（EP 充足时），需先买「无限深入」
      auto_purify:  { name: '自动净化仪',   cap: 1, emberBase: 5, desc: '腐化每涨 +5% 自动净化 -5%（内置 CD 20 秒）' },
      // v3.4.5 反馈②：语音文案改为「???」，动画改为屏幕底部中央一只左右打量你的眼睛（见 modules/abyssGaze.js）
      gaze: { name: '深渊凝视', cap: 1, desc: '???', egg: true },
      // v3.6.0 方向④：裂隙余烬升级树扩充
      wellspring: { name: '余烬井喷', cap: 8, desc: '余烬产出 +12%/级' },
      voidheart:  { name: '虚空之心', cap: 5, desc: '虚空碎片(VS)奖励 +30%/级' },
    },
  },
  // 里程碑（v2.3 奖励校准，PM §5.1 两锚点）：
  // 前 3 档（cps 5/10/100→RP 1/2/4）合并为 1 档（cps 100→RP 8）——低档零散供给无感，合并提升单次获得感；
  // 中段 3 档维持；后 3 档锚定「钥匙科技 326 RP 达成曲线 / 族升级首档 260k 达成时点」大幅上调（25/40/60→1000/5000/20000），
  // 使里程碑成为中后期 RP 供给主力。锚点核验：ΣRP=26039 ≥ 326×60%≈196（钥匙总需求 60% 下限）；
  // 单档最大 20000 ≤ 终局结余 2.1M×5%=105k。milesDone 以 cps 值为键：旧档已领 {5,10} 保留不重发，已领 100 不补发 8。
  miles: [
    { cps: 100, rp: 8 }, { cps: 1e3, rp: 6 },
    { cps: 1e4, rp: 10 }, { cps: 1e5, rp: 15 }, { cps: 1e6, rp: 1000 }, { cps: 1e7, rp: 5000 },
    { cps: 1e8, rp: 20000 },
    // v3.8.0 里程碑扩充（7→9）：只追加更高门槛，既有门槛与 milesDone 键（以 cps 为键）完全不变
    { cps: 1e9, rp: 60000 }, { cps: 1e10, rp: 200000 },
    // v3.9.0 里程碑扩充（9→11，+22.2%）：只追加更高门槛，既有 cps 键与奖励完全不变
    { cps: 1e11, rp: 600000 }, { cps: 1e12, rp: 2000000 },
    // v3.10.0 里程碑扩充（11→13，+18.18%）：只追加更高门槛，既有 cps 键与奖励完全不变
    { cps: 1e13, rp: 6e6 }, { cps: 1e14, rp: 2e7 },
    // v3.11.0 里程碑扩充（13→16，+23.08%）：继续只追加更高门槛，milesDone 的 cps 键不变
    { cps: 1e15, rp: 6e7 }, { cps: 1e16, rp: 2e8 }, { cps: 1e17, rp: 6e8 },
  ],
  // 科技乘数压缩（v2.0 §1.3）
  techMult: {
    speed2: 2, quantum2: 2.5, singular: 6, transcend: 12,
    ascend: 20, eternity: 40, true_end: 100,
  },
  // 全局乘数软上限（v2.0 §1.3：m > 5000 → 5000 + sqrt(m-5000)*70）
  softCapThreshold: 5e3,
  softCapFactor: 70,
  // 项目奖励（v3.12.0 反馈⑧：原 10 分钟满额产出、且可一次灌满整仓 → 奖励过高；
  //   v3.12.13 反馈②：整体再下调——EP 比例 0.35→0.18、上限占比 0.25→0.12、RP 3~8→1~3）
  // v4.2.9 反馈⑥：RP 奖励改「随进度缩放」固定基准——2~5 RP 在 RP 刚解锁（rp_vault 首购
  //   时上限 2,900）阶段合适，但研究升级最低 50 RP、科技 8~180 RP，中后期任务奖励 2~5 RP
  //   形同虚设（用户实测「消耗 3 返 5」与升级价位差两个数量级）。新口径：基准 2~5 RP
  //   ×(上限/2500)^0.6 次方缩放（次方 <1 防后期爆炸），下限保持 2——早期量级不变。
  projRpMin: 2, projRpMax: 5,
  projRpScaleBase: 2500, // RP 奖励缩放基准（= 基础 RP 上限）
  projRpScalePow: 0.6,   // 缩放指数（cap 10,000 时 ×2.3 → 奖励 5~12；cap 100K 时 ×20 → 40~100）
  projEpRatio: 0.18,      // 任务 EP 奖励 = 10 分钟基线产出 ×0.18
  projEpCapRatio: 0.12,   // 且不超过当前 EP 上限 ×12%（不再一次灌满整仓）
  // 事件奖励
  brainstormRp: 35, epiphanyRp: 80,
  // 线程补贴科技
  fuelEff: 0.2, fuel2: 0.25,
  // 深渊潮汐（v2.0 §2：4 相位 × 150s 循环）
  tide: {
    phaseDuration: 150,
    phases: [
      { id: 0, name: '涨潮', icon: '🌊', epMult: 1.3, salaryMult: 1.5, techCostMult: 1, eventBadWeight: 1, eventGoodDur: 1.5, expeditionTimeMult: 0.85, cssClass: 'tide-flood' },
      { id: 1, name: '平潮', icon: '🌀', epMult: 1, salaryMult: 1, techCostMult: 1, eventBadWeight: 1, eventGoodDur: 1, expeditionTimeMult: 1, cssClass: 'tide-calm' },
      { id: 2, name: '退潮', icon: '⛰️', epMult: 0.7, salaryMult: 0.8, techCostMult: 0.8, eventBadWeight: 1, eventGoodDur: 1, expeditionTimeMult: 1.15, cssClass: 'tide-ebb' }, // techCostMult：科技树价格 ×0.8（退潮期科技树研究价 -20%；v4.3.19 反馈④文案统一「科技树价格」——仅科技树 RP 项吃乘数，升级/建筑不打折）
      { id: 3, name: '乱流', icon: '⚡', epMult: 1, salaryMult: 1.3, techCostMult: 1, eventBadWeight: 2, eventGoodDur: 1, expeditionTimeMult: 1.25, cssClass: 'tide-chaos' },
    ],
  },
  // 矩阵腐化（v2.0 §3）
  // v2.8.3 星际探索补模块：深空殖民（deep_space 解锁后，expedition tab 内单独渲染）
  starColonies: [
    { id: 'colony1', name: '近地殖民站', base: 2e6,  growth: 1.5, cap: 10, rpRate: 0.05, desc: '每级 +0.05 RP/s' },
    { id: 'colony2', name: '星港定居点', base: 2e8,  growth: 1.6, cap: 5,  rpRate: 0.3,  desc: '每级 +0.3 RP/s' },
    { id: 'colony3', name: '环恒星城',   base: 2e10, growth: 1.7, cap: 3,  rpRate: 2,    desc: '每级 +2 RP/s' },
  ],
  colonyExploreBonus: 0.10, // 每殖民等级 深空探索收益 +10%
  // v3.12.7 ⑧：星际里程碑整表移除——三个门槛改为成就（colony1/colony3/colony6），
  //   不再有独立「可领取」卡片与一次性 EP/RP 结算；殖民本身仍给 RP/s 与探索收益加成。

  // v2.8.4：研究点专属升级（RP 购买，研究点 tab 渲染；长线消耗 RP，克制——cap 8-10 + 成本指数涨）
  researchUpgs: [
    // v3.12.11 反馈②：同质化升级大削减（68→21）。旧版每根数值轴堆叠多个「同轴 +X%/级」编号项
    // （rp_ep2~7 / rp_thread2~6 / rp_rift2~7 / rp_ai2~7 / rp_global2~4 / rp_dm2~3 /
    // rp_delve2~4 / rp_cosmos2~4 / rp_policy2~3 / rp_storage2 等），玩家体验重复、同质。
    // 设计回归「升级商店解锁基础玩法、研究点扩展功能」：每根数值轴只保留一个锚点升级，
    // 其余效果键由对应玩法模块消费；删除项不留死键（researchMult 按 fx.key 动态消费）。
    // 分组沿用既有 4 组（prod/res/abyss/star），RP_GROUPS 已同步。
    // —— 产出强化（开局显现）——
    // v5.0 反馈：研究点产出/减耗幅度减半（价格不变），避免基础玩法过度增产。
    { id: 'rp_entropy',     name: '熵减研究',   cap: 10, base: 75,  growth: 1.6,  fx: { key: 'ep',      v: 0.015 }, desc: '基础 EP 产出 +1.5%/级' },
    { id: 'rp_matrix',      name: '矩阵意识',   cap: 10, base: 90,  growth: 1.6,  fx: { key: 'thread',  v: 0.025 }, desc: '线程产出 +2.5%/级' },
    { id: 'rp_singularity', name: '奇点推演',   cap: 10, base: 120, growth: 1.65, fx: { key: 'global',  v: 0.0125 }, desc: '全局产出 +1.25%/级' },
    // —— 协议（累计 4 级后显现）——
    // v5.0 反馈：删除「薪酬协商」（线程消耗 -4%/级）——薪资不再有任何减免来源。
    { id: 'rp_storage',     name: '存储协议',   cap: 8,  base: 135,  growth: 1.65, fx: { key: 'storage', v: 0.06 }, desc: 'EP 存储上限 +6%/级' }, // v5.0：减半（原 v4.3.7 提到 0.12）
    { id: 'rp_dm',          name: '星尘精炼',   cap: 8,  base: 150,  growth: 1.65, fx: { key: 'dm',     v: 0.04 }, desc: '探采平台 DM 采集 +4%/级' },
    { id: 'rp_faith',       name: '圣颂研究',   cap: 5,  base: 600,  growth: 1.8,  fx: { key: 'faith',   v: 0.05 }, desc: 'FP 产出 +5%/级' },
    { id: 'rp_policy',      name: '律令演绎',   cap: 8,  base: 1560, growth: 1.70, fx: { key: 'policy',  v: 0.06 }, desc: '政策效果 +6%/级' },
    { id: 'rp_crew',        name: '班组扩编',   cap: 8,  base: 9600, growth: 1.88, fx: { key: 'crew',    v: 0.03 }, desc: '全局产出 +3%/级' }, // v5.0：减半 // v4.3.14 反馈②：乘区改挂 economy.globalMult
    // —— 扩展坞（累计 4 级后显现）——反馈⑤：本组定位为「扩展玩法」而非单纯 +X%/级，
    //   desc 改写为解锁/推进深渊玩法机制，但仍保留 delve/rift 乘区供既有消费点读取（不破 v342/v360 断言）。
    { id: 'rp_delve',       name: '深渊观测',   cap: 8,  base: 1950, growth: 1.8,  fx: { key: 'delve',   v: 0.10 }, desc: '深潜观测协议：+10% 深潜产出，并拓展一层可观测深潜区' },
    // —— 星际 ——
    // 5.3：删除所有「全局研究直接放大星际玩法资源」的研究项（rp_expedition/rp_jump/rp_starres/
    //   rp_colony2/rp_fleet）——跃迁/航程/产出加成已迁入星际科技线（starLines.js）。
    { id: 'rp_ai',          name: '拟我协议',   cap: 8,  base: 5400, growth: 1.80, fx: { key: 'ai',      v: 0.08 }, desc: 'AI 助手效率 +8%/级' },
    // v3.12.12 反馈⑧：AI 助手「购买（扩编）」从 EP 直接购买按钮迁至研究点单独类目——
    // 每级 +1 名助手（绑定动作后自动执行），需先研究科技树「AI 管理核心」（解锁仍留在升级商店）。
    { id: 'rp_ai_unit',     name: '助手扩编协议', cap: 30, base: 1200, growth: 1.20, fx: null, requiresTech: 'ai_core', desc: '每级 +1 名 AI 助手' },
    { id: 'rp_sync',        name: '星际同调',   cap: 1,  base: 3000, growth: 1.5,  fx: { key: 'sync', v: 1 }, requiresTech: 'deep_space', desc: 'RP / PT 上限跟随 EP 上限提高（RP +5%、PT +3%）' },
    { id: 'rp_troop',       name: '兵力转化',   cap: 10, base: 2400, growth: 1.65, fx: { key: 'troop',  v: 0.10 }, requiresTech: 'deep_space', desc: '线程产兵效率 +10%/级（线程 → 兵员）' },
    { id: 'rp_fleet_cap',   name: '船坞扩容',   cap: 4,  base: 4200, growth: 1.80, fx: { key: 'fleetCap', v: 1 },  requiresTech: 'deep_space', desc: '船坞舰队容量 +1/级' },
    { id: 'rp_hero_cap',    name: '英雄统御',   cap: 3,  base: 4800, growth: 1.80, fx: { key: 'heroCap',  v: 1 },  requiresTech: 'deep_space', desc: '英雄席位上限 +1/级（基础 1 席）' },
    { id: 'rp_auto_moon',      name: '自动探索·月球',   cap: 1, base: 3000,  growth: 1.5, fx: null, requiresTech: 'deep_space', desc: '解锁月球基地的自动探索滑块：开启后资源足够且空闲时自动派遣' },
    { id: 'rp_auto_mars',      name: '自动探索·火星',   cap: 1, base: 5000,  growth: 1.5, fx: null, requiresTech: 'deep_space', desc: '解锁火星前哨的自动探索滑块：开启后资源足够且空闲时自动派遣' },
    { id: 'rp_auto_jupiter',   name: '自动探索·木星',   cap: 1, base: 8000,  growth: 1.5, fx: null, requiresTech: 'deep_space', desc: '解锁木星轨道的自动探索滑块：开启后资源足够且空闲时自动派遣' },
    { id: 'rp_auto_centauri',  name: '自动探索·半人马', cap: 1, base: 12000, growth: 1.5, fx: null, requiresTech: 'deep_space', desc: '解锁半人马座的自动探索滑块：开启后资源足够且空闲时自动派遣' },
    { id: 'rp_auto_edge',      name: '自动探索·银河边缘', cap: 1, base: 18000, growth: 1.5, fx: null, requiresTech: 'deep_space', desc: '解锁银河边缘的自动探索滑块：开启后资源足够且空闲时自动派遣' },
    { id: 'rp_auto_andromeda', name: '自动探索·仙女座', cap: 1, base: 28000, growth: 1.5, fx: null, requiresTech: 'deep_space', desc: '解锁仙女座的自动探索滑块：开启后资源足够且空闲时自动派遣' },
  ],
  corruption: {
    accumulateRate: 0.1,       // 每秒按溢出比例累积
    penaltyPerPercent: 0.003,  // 每 1% 腐化 -0.3% 产出
    penaltyFloor: 0.7,         // 惩罚下限 30%
    max: 100,
    // v2.9.0 优化①：主动净化——消耗 EP 换净化，腐化越严重析出 DM 越多（平方曲线）
    // 净化 50% ≈ 消耗 30% 存储上限 EP、析出 50 DM；净化 10% ≈ 6% 上限 EP、2 DM
    purge: { maxCut: 50, epCostPerPct: 0.006, dmPerPctSq: 0.02 },
    autoPurifyCdSec: 20,       // v3.13.2 用户反馈：自动净化仪内置 CD——两次自动净化之间至少间隔 20s（与涨幅门槛并行）
    purifiers: [
      { id: 'purifier1', name: '净化节点 I', base: 50, dmCost: true, rate: 0.5, desc: '每秒 -0.5% 腐化' },
      { id: 'purifier2', name: '净化节点 II', base: 500, dmCost: true, rate: 2, desc: '每秒 -2% 腐化' },
      { id: 'purifier3', name: '净化节点 III', base: 5000, dmCost: true, rate: 5, desc: '每秒 -5% 腐化' },
    ],
  },
};

// v4.6.24：EP 换高级资源的单价阶梯（单位：EP / 1 单位资源）。
//   设计约束：rp < dm < pt < fp < 后续新资源，且每一档随自家进度轴增长
//   （工坊级数 n²、车队 ×1.06/辆、孵化速率、圣所 ×1.35/级），使任何章节
//   的首购负担都落在「几秒~几分钟收入」带内。新增转换资源时必须插入
//   大于上一档的值（守卫：tests/v483-ep-cost-ladder.test.mjs）。
// v4.8.10：PT 作为 RP 之后的资源，单价必须高于 RP（且高于 FP）——阶梯顺序调整为 rp < dm < fp < pt。
// v4.8.14：圣所 EP 单价基准 7200→8000（购买降价、持续消耗提价），阶梯仍保持 rp < dm < fp < pt。
// v5.2.5：DM 4500→7500（探采「高 EP 消耗」）——上限被 fp 8000 卡住，再抬必须连圣所单价一起动。
export const EP_UNIT_COST_LADDER = { rp: 3000, dm: 7500, fp: 8000, pt: 120000 };

/**
 * 异兽孵化换汇（v5.2.0：按本章节奏自适应，替代裸读 BALANCE.hatch）。
 *
 * 问题：BALANCE.hatch 是按中后期标定的（6000 EP/s → 0.05 PT/s，隐含单价 120000 EP/PT），
 *   而第 2 章的 featured 玩法就是「异兽孵化」，该章预算 cps 只有 ~222/s（实测峰值 382）。
 *   6000 EP/s 等于收入的 20 余倍 → pt:hatch 流恒欠供（v4.6.52 的「pay affordable, produce 0」）
 *   → 第一只异兽永远孵不出 → ch2 引导链断在第一步。
 *
 * 规则（等比折算，PT 速率恒定）：
 *   scale = min(1, 本章预算 cps / (base.epPerSec × 2))
 *   · 预算 cps = epTarget / (budgetDays × 600)，与四闸同源，不引入新常量；
 *   · EP/s 与 epPerPt 同乘 scale → PT 产出保持 0.05/s，只是「1 PT 更便宜」；
 *   · 等比折算的妙处在 PT 有上限（ptCap 1000）：整箱 PT 的总 EP 成本 = 1000 × epPerPt × scale
 *     被钳在「本章 EP 目标的一小部分」，不会因为便宜而抽干经济；
 *   · ch6 起预算 cps ≥ 2.4e4 → scale = 1，数值与旧版完全一致（中后期零漂移）。
 * 单价阶梯 EP_UNIT_COST_LADDER.pt 保持不变（它是静态比价守卫的真源，锁定在单测里）。
 */
/** 实测 CPS / 预算 CPS 的经验比（ch1~ch5 实测 0.23~0.82，取保守下界防早期章开不起孵化）。 */
export const HATCH_CPS_REAL_RATIO = 0.25;

export function hatchCfgFor(chapter, cpsRef) {
  const base = BALANCE.hatch || { epPerSec: 6000, epPerPt: 120000 };
  const r = rhythmOf(chapter);
  if (!r || !r.epTarget || !r.budgetDays) return { ...base };
  const budgetCps = r.epTarget / (r.budgetDays * GAME_SECONDS_PER_DAY);
  // v5.2.8 修正（用户 12-12「按实测 CPS 标定」）：budgetCps 是「预算平均 CPS」，
  //   不是玩家真实 CPS —— 实测 ch1~ch5 的实测/预算比只有 0.23~0.82（ch2 实测 130~160 vs
  //   预算 648）。直接按 budgetCps 标定会让孵化成本高于总产出：ch2 算出 324 EP/s，
  //   而 cps 只有 ~150 → 孵化开一秒亏一秒，EP 余额永远到不了开工门槛，
  //   PT 全年只产出 586（一只干粮袋要 30 PT）→ 宠物断粮饿死 → 异兽章职守不可达。
  //   这里按「实测 ≈ 预算 × 0.25」标定（取最低实测比，保证早期章一定开得起）；
  //   调用方可传第二参 cpsRef（真实 computeCps）覆盖该默认比例。
  const realCps = Number(cpsRef) > 0 ? Number(cpsRef) : budgetCps * HATCH_CPS_REAL_RATIO;
  const scale = Math.min(1, realCps / Math.max(1, base.epPerSec * 2));
  if (!(scale > 0) || scale >= 0.999) return { ...base };
  return {
    epPerSec: Math.max(1, base.epPerSec * scale),
    epPerPt: Math.max(1, base.epPerPt * scale),
  };
}
