// 分章节测试体系 · 子玩法专用玩家（v5.2.7，用户 12-12「做 ch 自动玩家的子玩家，专门测试各个子玩法」）
//
// 与主自动玩家（_player.mjs）的分工：
//   · 主玩家负责「章节能走完」——升级/科技/建筑/晋升/职守；
//   · 本子玩家负责「章内的玩法被真的玩到了」——六个玩法各配一套逐项动作，全部走产品真实 DOM 入口
//     （不直接写 S）。它只回答一个问题：这个玩法在整章里有没有被推动、推了多深、它的主资源有没有滞留/膨胀。
//
// 纪律（与主玩家一致，不可违反）：
//   · 只点产品真实按钮（data-* 属性），不调用写 S 的私有函数；
//   · 按钮的可负担/可解锁状态以产品渲染出的 .cant/.locked/.disabled/disabled 为准，不自己算价格；
//   · 面板未渲染时先走 q.sim.switchTab（产品路由，含解锁判定）+ q.sim.render（产品渲染），
//     路由拒绝（未解锁）就直接跳过该玩法并记 gated，不做任何兜底伪造。
//
// 注入方式：await page.evaluate(subPlayerInit, cfg)；随后每 tick 调 window.__subTick()。

/** 六玩法的产品入口表（选择器全部来自各模块的点击委托真源）。 */
export function subPlayerInit(cfg = {}) {
  // v5.2.10b（12-13 ch6）：会花 FP（信仰余额）或**抬高 FP 上限**的动作——赞颂要求
  //   FP ≥ 上限 80%，这些动作在 FP 过半时必须让路，否则「攒到八成赞颂」永远到不了。
  //   注意圣印（seal）**不在此表**：`seal >= 1` 是赞颂/超验整块面板的渲染前提
  //   （religions.js:893 `${seal >= 1 && transcendUnlocked() ? ...}`），
  //   实测 ch6 全程 seal=undefined → 赞颂按钮根本不存在 → 两项职守必然为 0。
  const FP_SPENDERS = new Set(['[data-core-build]', '[data-building-build]', '[data-duty-recruit]',
    '[data-org-upg]', '[data-world-buy]', '[data-religion-sanctum]',
    '[data-religion-vault]', '[data-chron-step]']);
  // v5.2.10g：可选 EP 大件（见下方 religion.guard 注释）
  const EP_HEAVY = new Set(['[data-religion-vault]', '[data-religion-sanctum]',
    '[data-core-build]', '[data-building-build]', '[data-world-buy]']);
  const DRIVERS = {
    abyss: {
      name: '深渊', tab: 'rift-tab', gate: 1, primary: 'dm',
      // v5.2.8：旧表里写的是 [data-rift-upg] —— 那是升级行的**容器** div，点它没有任何委托分支，
      //   实测 ch1 372 天 riftUpgrades 恒 0（真按钮是行内的 button[data-rift-buy]）。
      //   同时补上「P房 → 购车 → 无限下探 → 参赛」链：余烬的唯一来源是赛车胜出
      //   （racing.js stepRacing → riftEmber），没有赛车，遗物与裂隙升级树在早期章永远点不动。
      actions: [
        '[data-rift-level-buy]',        // 裂隙等级（EP + DM，不是余烬）
        '[data-buy="pit_garage"]',      // P房：深渊页 #dm-shop 里的 DM 升级卡（赛车总门禁）
        '[data-race-buy]',              // 购车（P房后渲染）
        '[data-buy="infinite_delve"]',  // 无限下探（买过任意赛车才揭示）
        '[data-race-mem-buy]',          // 内存（维护消耗品）
        '[data-race-start]',            // 参赛（racesOpen = P房 ∧ 无限下探）
        '[data-race-maint]',            // 维护
        '[data-rift-buy]',              // 裂隙升级树（余烬）
        '[data-relic-buy]',             // 遗物（DM + 余烬）
        '[data-purifier-buy]',
      ],
    },
    pets: {
      name: '异兽', tab: 'pets', gate: 1, primary: 'pt', // tab 路由另有 petsModuleUnlocked 判定
      actions: ['[data-pet-buy]', '[data-pet-food-buy]', '[data-pet-snack-buy]', '[data-pet-up]', '[data-pet-feed]'],
    },
    religion: {
      name: '宗教', tab: 'religion', gate: 3, primary: 'faith',
      // v5.2.10（12-12 ch6 实锤）：宗教面板是「总览 + 每条战线各一页」的局部子页签结构
      //   （religions.js lineTabsHtml → [data-religion-tab]），而分宗 / 发源地建筑 /
      //   编年史残页与推进 / 一键同步 **全部只在线页签里渲染**。旧实现从不翻页 → 实测
      //   ch6 跑 814 天：splitOrg null、orgs {}、58 名线程 withOrg 0、line.pages 0、
      //   4 项职守恒 0（朝圣者 / 残页成纪 / 超验一层 / 封存的回响）。
      //   轮换 4 个子页 = 真人「总览点完去中土页看看编年史、去欧陆页看看组织」。
      subtabs: ['overview', 'zhongtu', 'oulu', 'weixi'],
      tabAttr: 'data-religion-tab',
      // v5.2.10：按钮顺序 = 真人优先级。赞颂（→虔诚）与超验放在最前，因为它们是**互斥的一次性
      //   里程碑**：赞颂要求 FP ≥ 上限 80%，一旦被「见钱就买建筑」抢在前面，FP 永远到不了 80%
      //   （实测 ch6 D400 devotion=0 → 超验一层永远做不成）。能点就先点，点不了就轮到后面的项。
      //   残页寻访排在建筑之后：显形门要靠香火建筑抬产率，建筑先起来才有残页可访。
      actions: ['[data-religion-unlock]',
        // v5.2.10c（12-13 ch6 实测）：赞颂必须排在圣所之前。
        //   旧顺序把圣所放第 2 位，而圣所「永远可升」（成本 1.7M EP，EP 够就一直买），
        //   每个决策点的 2 个动作额度全被圣所吃掉 → 赞颂一次都没点过（实测 D450 faith 4725
        //   早已过 80% 门槛、devotion 仍 0）。里程碑优先是真人取舍：先把该按的按下去。
        '[data-religion-praise]', '[data-religion-transcend]',
        '[data-religion-temple]',
        '[data-split-org]', '[data-core-build]', '[data-building-build]',
        '[data-chron-relic]', '[data-duty-recruit]', '[data-org-upg]', '[data-org-feed]',
        '[data-religion-vault]', '[data-religion-sanctum]',
        '[data-world-buy]', '[data-chron-step]', '[data-chron-sync]'],
      // v5.2.10（12-13 ch6 实锤）：招朝圣者必须先看「养不养得起」。
      //   每名朝圣者吃 0.1 FP/s；潜在产率（relicGateRate）不到 2 倍就不招——真人看到
      //   「招募后供不上宗室」也不会招，否则宗室断供、线程停产、FP 全被吃掉。
      // v5.2.10b（12-13）：再加一条「为赞颂存钱」。赞颂（praiseSun）要求 FP ≥ 上限 80%，
      //   而建筑/招募/封存都在花 FP——子玩家见钱就买，FP 永远停在 20~40% 水位，
      //   实测 D500 devotion 仍 0（ch6 职守「赞颂 → 超验」两项永远做不成）。
      //   真人做法：看到「赞颂还差一点」就先不花，攒到八成按下去。这里就是那条阈值。
      // v5.2.10e：**圣印是赞颂/超验整块面板的渲染前提**（religions.js:893 `${seal >= 1 && ...}`）。
      //   ch6 实测全程 seal=undefined → 赞颂按钮不存在 → 两项职守必然为 0。
      //   但它只能在「本章真的要用赞颂」的章节被 pin（第 6 章起），早期章节一买圣印就把
      //   「信仰攒到 1500」的余额吃掉（ch3 实测 373 → 543 天）。
      pin: () => {
        const q = window.__qa, S = window.S || {};
        const chN = parseInt(String(S.chapter || '1'), 10) || 1;
        const seal = (S.religion && S.religion.seal) || 0;
        return (chN >= 6 && seal < 1 && (S.religion && (S.religion.temple || 0) > 0)) ? '[data-religion-seal]' : null;
      },
      guard: (sel) => {
        const q = window.__qa, S = window.S || {};
        const chN = parseInt(String(S.chapter || '1'), 10) || 1;
        // v5.2.10g（12-13 ch3 回归）：**可选的 EP 大件**不许在主玩家穷的时候买。
        //   宗教页的圣龛（649K EP）、隐密圣学、发源地/通用建筑都是「有闲钱才做」的装饰性成长；
        //   主玩家还要靠 EP 买产线（见钱就买、留 5% 底仓），子玩家把这些钱花掉 = 主线 cps 不涨。
        //   ch3 实测：EP 被钉在 8.4、cps 200 天不涨、整章 373 → 484 天。
        if (EP_HEAVY.has(sel) && S.ep < (q.epStorageCap() * 0.35)) return false;
        // v5.2.10h（12-13 链路实锤）：**只在宗教章练圣所**。圣所跨章保留（CROSS_RUN），
        //   而每升一级 EP 消耗 ×1.18（Lv8 时 ≈ 名义 0.08 FP/s × 8000 × 1.18⁷ ≈ 2.4K EP/s）。
        //   链路里 ch4/ch5 是星际章，子玩家照样把圣所推到了 Lv8 → ch6 开局就是「养不活的大家伙」，
        //   整章从 376 天变成 1000+ 天不推进。真人在非主线章不会去点一条自己用不上的产线。
        if (sel === '[data-religion-temple]' && (q.chapterFeatured ? q.chapterFeatured(S.chapter) !== 'religion' : false)) return false;
        // v5.2.10i（12-13 链路实锤）：圣所升一级 = FP 产出 +0.01/s，但 EP 消耗 ×1.18
        //   （templeEpPerUnit = 8000×1.18^(lv-1)）。子玩家看到「EP 够」就一路买到 Lv8，
        //   而 Lv8 实付 ≈ 4.5K EP/s（含信仰乘区）——ch6 的 cps 只有 3K，圣所从第一帧就欠供，
        //   faith 恒 200、赞颂永远攒不到八成（实测 D710 仍 4/6 不推进）。
        //   真人买圣所前会看「升完还养得起吗」：升级后 EP 消耗必须 ≤ cps 的 1/3。
        if (sel === '[data-religion-temple]') {
          const lvNext = ((S.religion && S.religion.temple) || 0) + 1;
          const cps = q.computeCps ? q.computeCps() : 0;
          // v5.2.11（12-13 ch6 实锤）：必须用「假设开着」的潜在消耗读探针（templeDrainAtLevel）。
          //   旧写法读 faithDrainPerSec()，而圣所关闭时它恒为 0（templeFaithPerSec 首行早退）
          //   → 关态下「0 ≤ cps/3」永远成立 → 子玩家一路升到 Lv8（≈5.3K EP/s），一开就欠供、
          //   关着就停滞，ch6 信仰产不出来、整章 D615 不推进。真人看的是「开起来养不养得起」。
          const next = q.templeDrainAtLevel ? q.templeDrainAtLevel(lvNext) : (q.faithDrainPerSec ? q.faithDrainPerSec() : 0);
          return next * 2.5 <= cps;   // 升级后消耗 ≤ 40% 产能（留够钱买产线）
        }
        // v5.2.10d（12-13 ch3 回归实锤）：这条「为赞颂存钱」只在**赞颂真的有意义**的章节生效
        //   （SUB_CHAPTERS.transcend = 6，之前连赞颂面板都不渲染）。无差别生效会把 ch3 的
        //   「信仰攒到 1500」拖死：圣龛（vault）在 FP 过半时被拦 → 上限卡在小值 → 存不进 1500，
        //   实测整章从 373 天涨到 543 天。
        if (chN >= 6 && FP_SPENDERS.has(sel) && q && q.faithCap && (S.faith || 0) >= q.faithCap() * 0.55) return false;
        if (sel !== '[data-duty-recruit]') return true;
        if (!q || !q.relicGateRate) return true;
        const rate = q.relicGateRate();          // 圣所+香火的潜在 FP 产率
        const drain = q.dutyFpDrainPerSec ? q.dutyFpDrainPerSec() : 0; // 现有线程每秒吃多少
        return rate >= (drain + 0.1) * 2;        // 招完这名之后仍留有 2 倍余量
      },
    },
    star: {
      name: '星际', tab: 'expedition', gate: 4, primary: 'starCps',
      // v5.2.9：子页签（总览/征召/研究/战争）——本页点不动时轮换过去（真人翻页找能做的事）；
      //   加 [data-warp]：跃迁按钮（只在有在途探索时渲染，需先掌握相对论论文链）。
      subtabs: ['overview', 'gacha', 'research', 'war'],
      // v5.2.11（12-13 ch8 实测 · 星战线从未启动）：**动作表里根本没有 [data-sector-attack]**，
      //   而 [data-faction-pick] 又排在 [data-colonize] 之后 —— 每个决策点的动作额度先被
      //   colonize/ship 这些「一直能点」的项吃光，永远轮不到选阵营。
      //   现场：ch8 跑到 D482，sectors 只有 local、faction=null、fleet={}、raidsRepelled=0
      //   → guide 的「击退反攻」永不解锁 → guideDone 恒 false → 整章判死。
      //   真人顺序：战争线一开先「选阵营」（一次性闸门），再打星区，再补船坞。
      //   所以把一次性闸门与星区进攻提到最前（它们一完成就自然不再被点）。
      // v5.2.11 二次修正：**先造船、再进攻**。上一版把 [data-sector-attack] 排在造船前，
      //   实测子玩家零战力反复冲星区，每战必败、舰船全灭（D456 fleet={}）+ 信用点被吸干，
      //   不但没推进，反而把「星区控制」也赔掉了。手动门卫：舰队 < 2 艘不打。
      // v5.2.11（12-13 ch12 二跑实锤 · 又一类「一次性动作排在可重复动作后面」）：
      //   上一步把 [data-galaxy]（派遣）插在 colonize 前面，结果 3 个动作额度每帧都被
      //   「一直能点」的派遣/造船吃光 → 火星（colonyCps 1500，starCps 已 5690）明明买得起，
      //   却 451 天一个殖民地都没建起来，职守卡在 5/6。
      //   真人的取舍顺序是**不可逆的一次性里程碑优先**：殖民 → 选阵营 → 星区 → 死星 →
      //   造船 → 征召 → 线程升级 → 派遣（队列自限 2 路）→ 其余。
      actions: ['[data-colonize]', '[data-faction-pick]', '[data-sector-attack]',
        '[data-ds-assault]', '[data-ship-build]', '[data-hero-recruit]', '[data-gacha-pull]',
        '[data-star-up]', '[data-line-up]', '[data-galaxy]', '[data-star-task]',
        '[data-rel-paper]', '[data-warp]'],
      guard: (sel) => {
        if (sel !== '[data-sector-attack]') return true;
        const S = window.S || {};
        const f = (S.galactic && S.galactic.fleet) || {};
        const n = Object.values(f).reduce((a, v) => a + (Number(v) || 0), 0);
        return n >= 2;   // 真人不拿空船坞去撞驻军
      },
    },
    mirror: {
      name: '镜像', tab: 'mirror', gate: 7, primary: 'merit',
      actions: ['[data-mirror-contract]', '[data-mirror-war]', '[data-mirror-council]'],
    },
    delve: {
      name: '深潜', tab: 'delve', gate: 11, primary: 'vs',
      // v5.2.11（12-13 ch11 预校准）：旧动作表**从不下潜**（只有解锁/买升级/注入），
      //   而 VS 只在深潜周期结算里产出 → xp/depth 恒 0、「首次注入」「深潜升级」
      //   「深度十层」三项同时判死。真人是先「下潜」再拿 VS 往上注入。
      actions: ['[data-delve-unlock]', '[data-delve-toggle]', '[data-delve-inject]', '[data-delve-upg]'],
      guard: (sel) => {
        if (sel !== '[data-delve-toggle]') return true;
        const S = window.S || {}, q = window.__qa || {};
        if (S.delve && S.delve.active) return false;   // 开着就别再点（按钮是开/关两态）
        // v5.2.11（12-13 ch11 首跑实锤）：深潜每周期吃「10 分钟产出 ×(0.12+0.03×层深)」EP，
        //   并 +0.6%×层深腐化。够钱才下潜（EP ≥ 75% 上限）且腐化不高（< 45），
        //   否则就是拿主线产能换 VS —— 实测那条路上整章 750 天不推进。
        const cap = q.epStorageCap ? q.epStorageCap() : 0;
        if (cap > 0 && (S.ep || 0) < cap * 0.6) return false;
        return (S.corruption || 0) < 60;
      },
    },
  };
  window.__subDrivers = DRIVERS;
  window.__subCfg = {
    games: Array.isArray(cfg.games) && cfg.games.length ? cfg.games : Object.keys(DRIVERS),
    maxPerTick: Number(cfg.maxPerTick) || 3,
    // v5.2.7：本章 featured 玩法（由 run-range 从 chapterRhythm.rhythmOf 传进来）。
    //   真人会优先推进本章的主角玩法，而不是按数组顺序把六个玩法平均点一遍。
    featured: cfg.featured || null,
    log: !!cfg.log,
  };
  const out = window.__subStats = {};
  for (const g of window.__subCfg.games) {
    out[g] = { acts: 0, fails: 0, gated: false, per: {}, firstActDay: null, tabMiss: 0 };
  }

  const usable = (el) => {
    if (!el) return false;
    if (el.disabled) return false;
    const cl = el.classList;
    if (!cl) return true;
    return !(cl.contains('cant') || cl.contains('locked') || cl.contains('disabled') || cl.contains('maxed'));
  };
  const visible = (el) => !!(el.offsetParent || el.getClientRects().length);

  // 点击有效性签名：产品按钮常见「点了没反应」（钱不够、条件不满足、只是展开面板），
  // 只按 .cant/.disabled 判定会给出虚高动作数（实测 ch4 深渊 3348 次点击只成功封印 10 次）。
  // 每次点击后比对签名，没变化就把该选择器本次决策内拉黑，避免刷屏式空点。
  const sigOf = () => {
    const S = window.S;
    const ups = S.upgrades || {};
    let upSum = 0;
    for (const k in ups) upSum += (ups[k] || 0);
    // v5.2.9：补星际子资源——跃迁只花星尘 + 计 jumpUses，征召只花星核/产星尘，
    //   旧签名里没有这三项，于是「跃迁」「征召」都被判成「点了没反应」而拉黑，
    //   实测 ch4 星尘恒 0、jumpUses 恒 0 → 两条职守（跃迁 / 星尘账本首数字）永远不动。
    let starResSum = 0;
    for (const k in (S.starRes || {})) starResSum += Number(S.starRes[k]) || 0;
    // v5.2.10（12-13 ch6 实锤）：宗教链的「点了确实有效」信号必须包含宗教自身进度字段。
    //   旧签名只有 faith/devotion，于是「圣龛（扩容 FP 上限）」「分宗」「寻访残页」这些
    //   **不立刻改 faith** 的动作全被判成「点了没反应」→ 拉黑 → 整章只点得动 2 次
    //   （实测 180 tick 里 religion 仅 2 次有效动作：split 一次 + vault 两次即被拉黑）。
    let pages = 0, splitN = 0, bldSum = 0;
    const lines = (S.religion && S.religion.chron && S.religion.chron.lines) || {};
    for (const k in lines) { pages += Number(lines[k] && lines[k].pages) || 0; if (lines[k] && lines[k].splitOrg) splitN++; }
    for (const k in ((S.religion && S.religion.buildings) || {})) bldSum += Number((S.religion.buildings[k] || {}).lv) || 0;
    const cultOrg = (S.cultists || []).filter(c => c.org).length;
    return [S.ep | 0, S.rp | 0, S.dm | 0, S.pt | 0, S.faith | 0, S.devotion | 0,
      S.totalBuys | 0, S.riftsSealed | 0, upSum, Object.keys(S.relics || {}).length,
      S.starCps | 0, S.starCore | 0, starResSum | 0, S.jumpUses | 0, S.expeditionsDone | 0,
      (S.religion && S.religion.temple) | 0, (S.religion && S.religion.seal) | 0,
      (window.__qa && window.__qa.faithCap ? window.__qa.faithCap() : 0) | 0,
      pages, splitN, bldSum, cultOrg, Object.keys((S.religion && S.religion.orgs) || {}).length,
      S.transcend | 0].join('|');
  };

  // 圣所停转时不给它加等级的排除表（v5.2.9：真人不会给「产不出 FP、正在喊 EP 不足」的
  //   圣所继续升阶——升一级只会把后续消耗 ×1.18，纯负收益；实测 ch4 子玩家把圣所买到 Lv4，
  //   主玩家按 Lv3 的消耗做重开判定 → 开回来两游戏天又被吸干，来回横跳、EP 归零买不了东西）。
  //   v5.2.10：把 [data-religion-praise] 移出这张表——赞颂花的是 **FP 不是 EP**，与「养不起」
  //   无关；它反而是圣所停转期间唯一能产 devotion 的动作（ch6 职守「超验一层」的硬前置
  //   transcendCost 要 devotion，实测 devotion 恒 0 → 该项 814 天不动）。圣龛（vault）花 EP，留着。
  const SKIP_WHEN_HALTED = new Set(['[data-religion-temple]', '[data-religion-vault]']);
  const templeHalted = () => {
    const S = window.S || {};
    return !!((S.religion && S.religion.templeOff) || S._templeStalled);
  };

  // 依次尝试本玩法的动作表：优先「一次能推进一步」的项，付不起就跳到下一项。
  function pickFor(d, blocked) {
    // v5.2.10e（12-13 ch3 回归）：**一次性前置**优先——某些按钮不点，整块面板就不渲染，
    //   但它们一旦被排进普通动作表，就会和「反复可买」的按钮抢额度（圣所永远可升），
    //   或者反过来在早期的章节里白白吃掉信仰余额（ch3 的职守就是「信仰攒到 1500」，
    //   圣印一买，余额就再也上不去，实测整章 373 → 543 天）。
    //   所以做成 pin：只在本章确实需要它时（ch6 起 needSeal）插到最前面，其余章节不碰。
    if (d.pin && !blocked.has('__pin')) {
      const sel = d.pin();
      if (sel) {
        for (const el of document.querySelectorAll(sel)) {
          if (usable(el) && visible(el)) return { el, sel };
        }
      }
    }
    for (const sel of d.actions) {
      if (blocked.has(sel)) continue;
      if (SKIP_WHEN_HALTED.has(sel) && templeHalted()) continue;
      // v5.2.10（12-13 ch6）：玩法级门卫——真人不是「按钮能点就点」。
      //   宗教章实锤：朝圣者每名吃 0.1 FP/s（data/faithCampaigns DUTY.fpDrainPerSec），
      //   而 ch6 开局圣所+香火的潜在产率只有 0.05~0.11 FP/s → 招一个就永久断供
      //   （duty.state='dead'），宗室把全部 FP 吃掉，faith 恒 0，香火造不起、残页永不显形
      //   （实测 D400：faith 0、gate false、pages 0、只清 3/6 项）。
      //   guard 返回 false 的选择器视为「此刻不该做」，交给后面的动作。
      if (d.guard && !d.guard(sel)) continue;
      const list = document.querySelectorAll(sel);
      // v5.2.11（12-13 ch8 实锤）：船坞一排按钮按 SHIP_IDS 顺序渲染（侦察艇→…→歼星舰），
      //   「第一个可用的」永远是侦察艇 → 实测 D406 舰队只有 scout×10（战力 100），
      //   而帝国反攻的来袭战力 = 30 + 章节×20 + 晋升×5（ch8/prestige41 = 395）→ 永远打不过，
      //   「击退反攻」职守恒 0 → 引导链断 → 整章判死。
      //   真人是有钱先造大船（战力/信用点更高的那艘），所以这里取**付得起的最后一艘**。
      // v5.2.11（12-13 ch10 预校准 · 同「建造永不禁用」类）：当前议席的按钮带 `disabled`，
      //   所以「第一个可用」会在**前两席之间来回跳**，第三席永远轮不到 →
      //   `S.mirror.allSeen` 恒 false → ch10 引导链第三环（所有席位）必死。
      //   真人要凑齐三席会**刻意去坐没坐过的那个**，这里就按 `S.mirror.seen` 挑。
      // v5.2.11（12-13 ch12 三跑实锤 · 同「议会席位置灰」一类）：殖民区的行是**已殖民也照旧渲染**
      //   （只是 opacity .55，没有 disabled/cant）→ 「第一个可用」永远是已经殖民过的月球，
      //   点它等于空转（colonize 内 isColonized 直接 return）→ 火星明明买得起（1500 CPS
      //   vs starCps 5732）却 452 天没建起来。真人只会在**还没殖民**的那一行点。
      if (sel === '[data-colonize]') {
        const SS = window.S || {};
        const cols = SS.colonies || {};
        let pick = null;
        for (const el of list) {
          if (!usable(el) || !visible(el)) continue;
          const id = el.dataset.colonize;
          if (!id || cols[id]) continue;
          pick = el; break;
        }
        if (pick) return { el: pick, sel };
        continue;
      }
      if (sel === '[data-mirror-council]') {
        const Q = window.__qa || {}, SS = window.S || {};
        const seen = (SS.mirror && SS.mirror.seen) || {};
        let pick = null;
        for (const el of list) {
          if (!usable(el) || !visible(el)) continue;
          const id = el.dataset.mirrorCouncil;
          if (!id || seen[id]) continue;
          pick = el; break;
        }
        if (pick) return { el: pick, sel };
        // 三席都坐过就保持现状（不必再切换），交给后续动作
        continue;
      }
      if (sel === '[data-ship-build]') {
        // 船坞按钮**永远没有 disabled**（产品只在 buildShip 内校验），所以「取最后一艘」
        // 等于每次都撞最贵的歼星舰 → 信用点不足 → 一艘都造不出来（ch8 实测 fleet 恒空）。
        // 正确做法：读产品真源 shipCost/credits/starCps，挑「现在付得起」里战力最高的那艘。
        const Q = window.__qa || {}, SS = window.S || {};
        const G = SS.galactic || {};
        let pick = null, bestPower = -1;
        for (const el of list) {
          if (!visible(el)) continue;
          const id = el.dataset.shipBuild;
          const c = Q.shipCost ? Q.shipCost(id) : null;
          if (!c) continue;
          if ((G.credits || 0) < c.credits) continue;
          if ((SS.starCps || 0) < c.cps) continue;
          const pw = (Q.SHIPS && Q.SHIPS[id] && Q.SHIPS[id].power) || 0;
          if (pw > bestPower) { bestPower = pw; pick = el; }
        }
        if (pick) return { el: pick, sel };
        continue;
      }
      for (const el of list) if (usable(el) && visible(el)) return { el, sel };
    }
    return null;
  }

  window.__subTick = () => {
    const S = window.S, q = window.__qa;
    if (!S || !q || !q.sim) return;
    // 节流：与主玩家同节拍（每 6 tick = 1 游戏分钟决策一次）。六个玩法都要切 tab + render，
    // 每 tick 全跑会把推演拖慢一个数量级（本模块只负责「玩到了」，不需要逐帧精度）。
    window.__subTickCount = (window.__subTickCount || 0) + 1;
    if (window.__subTickCount % 6 !== 0) return;
    const chap = parseInt(String(S.chapter || '1'), 10) || 1;
    // v5.2.7：本章 featured 玩法排最前——真人先推进本章主角玩法。
    //   但只在它「上一次真的打开了面板」时提前：ch4 的 featured 是星际，而星际要 PT 锚点+
    //   深空科技才开，未解锁时提前只会让它每 tick 白跑一次 switchTab（实测 tabMiss 400），
    //   还会把 6 个玩法的决策预算挤掉。gated 的玩法留在原位、按正常顺序重试。
    const feat = window.__subCfg.featured;
    const order = window.__subCfg.games.slice();
    if (feat && order.indexOf(feat) >= 0 && !(out[feat] && out[feat].gated)) {
      order.splice(order.indexOf(feat), 1);
      order.unshift(feat);
    }
    for (const g of order) {
      const d = DRIVERS[g];
      if (!d) continue;
      const st = out[g];
      if (chap < d.gate) { st.gated = true; continue; }
      // 面板可能从未渲染过：先走产品路由与渲染（路由会自行拒绝未解锁模块）
      try { q.sim.switchTab(d.tab); } catch (e) { st.fails++; continue; }
      try { q.sim.render(); } catch (e) { /* 渲染失败不影响下一个玩法 */ }
      const pane = document.getElementById('tab-' + d.tab);
      if (!pane || !pane.classList.contains('on')) { st.tabMiss++; st.gated = true; continue; }
      st.gated = false;
      // 单次动作：点一下 → 比对签名 → 没变化就本决策内拉黑该选择器（防刷屏空点）
      const actOnce = (blockedSet) => {
        const hit = pickFor(d, blockedSet);
        if (!hit) return false;
        try {
          const before = sigOf();
          hit.el.click();
          if (sigOf() === before) { st.noop = (st.noop || 0) + 1; blockedSet.add(hit.sel); return false; }
          st.acts++;
          st.per[hit.sel] = (st.per[hit.sel] || 0) + 1;
          if (st.firstActDay == null) st.firstActDay = (S.daysIn || 0);
          return true;
        } catch (e) { st.fails++; return false; }
      };
      const blocked = new Set();
      let acted = 0;
      // v5.2.9：星图子页签轮换——每个决策点先翻到「下一个」子页再动手。
      //   ch4 实测致命：星图「总览/征召/研究/战争」各自渲染自己的按钮，其中
      //   征召（[data-gacha-pull]，星尘唯一来源）与研究（[data-rel-paper]，跃迁前置）
      //   都在非默认子页里。旧实现只在「本页点不动」时才翻页，而总览永远有能点的东西
      //   → 另两个子页一次都进不去 → 「跃迁一次」与「星尘账本首数字」恒 0 →
      //   6 项职守只清 4 项 < ceil(6×5/7)=5 → 第 4 章永不推进
      //   （实测 D560 advancedDay=null，expeditionsDone 24 却一条星尘都没有）。
      //   轮换 = 真人「总览点完去研究页起研读、去征召页抽卡」，各子页均分决策预算。
      //   v5.2.10：同一范式扩展到宗教（[data-religion-tab]）——子页签计数器按玩法分开，
      //     否则星际与宗教共用 __subTabIdx 会互相打乱轮换节奏。
      if (d.subtabs && d.subtabs.length) {
        window.__subTabIdxMap = window.__subTabIdxMap || {};
        const i = ((window.__subTabIdxMap[g] || 0) + 1) % d.subtabs.length;
        window.__subTabIdxMap[g] = i;
        const attr = d.tabAttr || 'data-star-subtab';
        const btn = document.querySelector(`[${attr}="${d.subtabs[i]}"]`);
        if (btn) { try { btn.click(); q.sim.render(); } catch (e) { /* 页签不可用则留在当前页 */ } }
      }
      // v5.2.10（12-13 ch6）：单次失败不该结束本决策——宗教面板里排在前面的是
      //   [data-religion-vault] / [data-religion-temple] 这类「买得起就一直买」的按钮，
      //   它们在 sigOf 里不产生变化时会被判 noop，旧写法 `else break` 会把排在后面的
      //   [data-split-org] / [data-duty-recruit] / [data-chron-step] 全部饿死。
      //   改为：失败的项标记 blocked 后继续试下一项（最多连续失败 4 次）。
      let actedN = 0, missN = 0;
      while (actedN < window.__subCfg.maxPerTick && missN < 4) {
        if (actOnce(blocked)) actedN++; else missN++;
        if (blocked.size >= d.actions.length) break;
      }
      acted += actedN;
    }
  };

  // 玩法计数快照（只读 S 的真源字段，供报告判定「玩到了没有」）
  const sumObj = (o) => Object.values(o || {}).reduce((a, v) => a + (Number(v) || 0), 0);
  window.__subSummary = () => {
    const S = window.S, q = window.__qa;
    const rel = S.religion || {}, m = S.mirror || {}, dl = S.delve || {}, sc = S.starchart || {};
    const counters = {
      abyss: { relics: sumObj(S.relics), riftUpgrades: sumObj(S.riftUpgrades), purifiers: ['purifier1', 'purifier2', 'purifier3'].reduce((a, k) => a + ((S.upgrades || {})[k] || 0), 0), riftsSealed: S.riftsSealed || 0, dm: S.dm || 0, dmCap: (q.dmCap && q.dmCap()) || 0 },
      pets: { pets: Object.keys(S.pets || {}).length, fuses: S.fusesDone || 0, pt: S.pt || 0, ptCap: (q.ptCap && q.ptCap()) || 0 },
      religion: { faith: S.faith || 0, faithCap: (q.faithCap && q.faithCap()) || 0, devotion: S.devotion || 0, transcend: S.transcend || 0, temples: rel.temples || sumObj(S.faithTemples), sanctums: sumObj(S.secretSanctums), unlocked: !!rel.unlocked },
      star: { expeditionsDone: S.expeditionsDone || 0, colonies: sumObj(S.colonies), galaxies: sumObj(S.galaxyDone), starCps: S.starCps || 0, gacha: (S.starRes && S.starRes.gachaPulls) || sc.pulls || 0 },
      mirror: { merit: S.merit || 0, mirrorKeys: Object.keys(m).length, war: (m.war && m.war.round) || 0 },
      delve: { vs: S.vs || 0, depth: (dl.depth || 0), unlocks: Object.keys(dl.upgrades || {}).length },
    };
    const stats = JSON.parse(JSON.stringify(window.__subStats || {}));
    return { chapter: S.chapter, stats, counters };
  };
}
