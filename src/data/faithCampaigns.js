// v3.15.0：宗教编年史——战线 / 斋志 · 残页 数据注册表（提案 §3.1 CAMPAIGNS 口子）。
//
// 设计约束（docs/提案-宗教玩法深挖-3.x.md + 12-03 拍板）：
//   · 多线无主次（拍板 2）：本表是「宗教线」的单一真源，新增战线 = append 一个条目。
//   · 本文件保持零 import（同 achievements.js 纪律）：所有函数显式传参，可被单测直接驱动。
//   · 战线序列绝不写进主线 S.chapter（v4.6.17 教训：变体不得越权）——本表自带 steps 章 gate，
//     判定复用 core/chapterGates 的 chapterNumOf（由模块层传入，本文件不 import）。
//   · 宗教无全局效果（拍板 16；12-03 复确认：不加「恩宠」乘区，全局加成位归心境/心经）：
//     本表只产出剧情进度；战线推进只消耗 FP，不发 EP 奖励。
//   · 叙事口径（12-03 拍板）：历史是基底，线程是主角——每拍主语是线程，人名虚化；
//     三条线先写完整故事再贴章节门；无「大结局」概念（线的终点是下一次中继）。
//   · 高潮错峰（12-03 二次拍板）：三线不同时进入高潮——各线占据连续的「聚光灯窗口」，
//     纪末拍（高潮）分处不同章（8/11/13/15/17），单章 ≤2 拍且同章两拍必属同一线
//     （一段故事的两幕，不是两条线抢戏）；章门同时向主线章名对齐
//     （战争章=倾茶/缝旗，和平章=约克镇/刘易斯，造物章=深潜回声，契约章=香火账）。
//   · 数值口径：残页 / 步骤价格为首版锚（量级对齐 v31210 F4 产速契约：
//     0.25 FP/s 基准下 300 FP ≈ 20 分钟），等值精调归 3.16 数值期；
//     战线推进只消耗 FP，实际价格按 stepCost() 的 STEP_COST_MULT 放大；不再发放 EP 奖励。
//
// 时间口径（拍板 17/27；v5.2.0 起残页/战线均为游戏天任务，不再有节拍等待）：
//   · 1 游戏天 = 600s（src/core/time.js MS_PER_DAY）；游戏年 = 365 游戏天（拍板 17 定稿，
//     time.js 头注释的「300 天」是旧口径，以本拍板为准）。
//   · 节拍门只累计「在线游戏天」（tickReligion 的 S.paused early-return + 主循环 dt 钳 10s
//     天然排除暂停/后台）——离线不推进宗教节拍（拍板 27），由模块层累加 dt 实现，不用时间戳。

// ===== 斋志 · 残页（前置任务链，§2.5）=====
// 门槛一 · FP 产出门：0.25 FP/s = 圣所 Lv5 × ratePerTempleLv(0.01) × referenceRateMult(5)，
//   与 v31210 F4 的产速锚同源（评审 P2：阈值锚定已验证产速契约）。
export const RELIC_FP_GATE = 0.25;
// 显形进度暗线档位：达线门槛的 60/70/80/90% 时斋志各留一条不点破条件的日志（12-03 拍板）。
export const GATE_PROGRESS = Object.freeze([0.6, 0.7, 0.8, 0.9]);

// 门槛二 · 寻访工期（v5.2.0 用户 12-11 反馈 1/7）：残页不再「等节拍 → 一键到账」，
//   改为「付 FP 起寻访 → 按游戏天推进 → 到点完成」——和星际探索同一套计时与进度条。
//   三页分别 1 / 2 / 3 游戏天（越深越久），整链 6 游戏天；旧档的 days/nextAt 节拍钟随本次改版退役。
export const RELIC_SEARCH_DAYS = [1, 2, 3];
export function relicSearchDays(idx) {
  const i = Math.min(Math.max(0, idx | 0), RELIC_SEARCH_DAYS.length - 1);
  return RELIC_SEARCH_DAYS[i];
}

// 封存-同步环（§2.2）：跨过本纪最后一步的章节而未拾取 → 封存；付 SYNC_COST FP 一键同步（回看）。
export const SYNC_COST = 600;
// 回忆门槛（§七）：重推已玩/被跳过纪的权限成本 = 1.5 游戏天 × max(线 FP 耗率, 显形门槛)。
export const RECAP_DAYS = 1.0; // v4.6.28 包 A：回忆门槛 1.5→1.0 游戏天

// v4.2.0 组织时代：OATH_FIRST（誓约首问）与 LEGACY_BRANCH_MAP（旧分支→组织槽迁移）
// 随八分支退役删除（docs/提案-宗教玩法v2-组织时代.md §九）。组织归属改由残页补全时
// 指派默认组织（P3 起改由发源地建筑决定）。
export const DEFAULT_ORG_BY_LINE = Object.freeze({
  zhongtu: 'xuanmen', // 玄门（放散）
  oulu: 'tianqi',     // 圣殿骑士（收拢）
  west: 'shangjin',   // 灰谷赏金行会（放散）
});

// 组织元数据（3.15 仅记录身份 + 展示；局内数值等值补偿与显圣/潜修形态归 3.16 数值期）。
// v4.1.0 用户修正：欧陆线两组织定名「圣殿骑士 / 刺客」（内部 id tianqi/yueying 不变以保旧档）；
//   西线补齐「灰谷赏金行会（放散）/ 孤星圣约堂（收拢）」。
export const FAITH_ORGS = Object.freeze({
  xuanmen: { id: 'xuanmen', name: '玄门', icon: '🌿', dir: '放散', motto: '顺应天时，分散守约' },
  riyue: { id: 'riyue', name: '永生日轮', icon: '♾️', dir: '收拢', motto: '替人免除重复之苦' },
  tianqi: { id: 'tianqi', name: '圣殿骑士', icon: '🛡️', dir: '收拢', motto: '替人保管遗忘' },
  yueying: { id: 'yueying', name: '刺客', icon: '🗡️', dir: '放散', motto: '分散、匿名、守约' },
  shangjin: { id: 'shangjin', name: '灰谷赏金行会', icon: '🎯', dir: '放散', motto: '追讨旧债，不问来路' },
  guxing: { id: 'guxing', name: '孤星圣约堂', icon: '⭐', dir: '收拢', motto: '替人保管誓言，直到兑现' },
});

// ===== 战线注册表（多线无主次，拍板 2）=====
// 三线（12-03 拍板）：中土 · 山门异动 / 欧陆 · 灯塔与集市 / 西部 · 线与钉（体量最厚——解锁晚的线不缺内容）。
// 结构：line.eras = [纪...]，每纪 {id,name,floorCh,steps:[{id,title,chapter,cost,story}]}；
//   floorCh = 该纪开拍的章节下限（dormant→active 的门槛）；chapter = 单拍的章节下限。
//   gateChapter = 线级解锁章门（12-03 拍板分批解锁：中土 ch3 / 欧陆 ch6 / 西部 ch9）；
//   gateRate = 残页显形产出门，逐线抬升（12-03 拍板）。稳健玩家（乘区≈1.56：policy+rp_faith）
//   达标圣所等级：0.25→lv17（ch5 前后）/ 0.35→lv23（ch7 前后）/ 0.5→lv33（ch9 前后）；
//   信仰线满配玩家（乘区 20+）章门一到即显形（gateChapter 是硬底）。游戏内不显示该条件，
//   未到章不建账（渲染出预告行），跨章建账+播报；旧档已有账不回删。占位线 ready:false 只为迁移提供落点。
export const FAITH_LINES = Object.freeze([
  {
    id: 'zhongtu', name: '中土线', icon: '⛰️', gateChapter: 3, gateRate: 0.25,
    ready: true,
    relics: [
      { id: 'oldbook', title: '书架上积灰的老书', cost: 300,
        clue: '扉页的朱印属于一座悬在云雾里的山门，借阅簿上却没有它的名字。有人替这座山门保守着「顺应天时」的旧约——玄门的阴影，第一次浮现。' },
      { id: 'incense', title: '香炉底的旧签', cost: 800,
        clue: '签文只有四个字：生生不熄。落款被反复描摹、快要磨平——像有人替无数人免去了同一种重复之苦。永生日轮的阴影，随之而来。' },
      { id: 'certificate', title: '库房深处的度牒', cost: 2000,
        clue: '度牒上的名字被虫蛀掉了。半山新搭的戒坛夜里亮着灯——山门异动的阴影，第一次有了轮廓。' },
    ],
    eras: [
      {
        id: 'era1', name: '第一纪 · 山门异动', floorCh: 3,
        // v5.2.0：每一拍 = 付 FP 起「推进任务」，按 days 字段的游戏天推进（进度条在面板上）。
        steps: [
          { id: 's1', title: '山门问询', chapter: 3, cost: 500, days: 0.5,
            story: '循着度牒的线索下山，你在半山戒坛外遇见一位扫地僧人。他不问你来历，只问了一句：「山下的月亮，和山上的，是同一枚吗？」' },
          { id: 's2', title: '循迹入山', chapter: 5, cost: 1200, days: 1,
            story: '你替山门递了一封无落款的信。回信只有一行：「规矩还在，守规矩的人换了几代。」——战线由此展开，而阴影仍在更深处。' },
          { id: 's3', title: '廊下听雪', chapter: 8, cost: 2800, days: 1.5,
            story: '那夜没人出门，门槛的雪却少了一指宽。痕很细，值班的老督工认得——线程过门时留的，轻，但没骗过秤。' },
        ],
      },
      {
        id: 'era2', name: '第二纪 · 镜渊', floorCh: 12,
        steps: [
          { id: 'z2s1', title: '回声先行', chapter: 12, cost: 3800, days: 1.5,
            story: '深潜舱里什么都没捞上来，回声却比投放早了三秒——山不答话，只重复。重复的，是线程下去时的那一声。' },
          { id: 'z2s2', title: '度牒之下', chapter: 13, cost: 5600, days: 2,
            story: '度牒夹层里还有一张更旧的，名字磨掉了，只剩一个「同」字。同什么，没写。老道士说：度牒不发给人，发给过门的线程。' },
          { id: 'z2s3', title: '香火账', chapter: 13, cost: 8400, days: 2.5,
            story: '玄门的账记到第七年，香火钱与支出分毫不差——分毫不差本身就是最大的异常。账房记的其实不是钱，是来往线程的数目。' },
        ],
      },
    ],
  },
  {
    id: 'oulu', name: '欧陆线', icon: '🕯️', gateChapter: 6, gateRate: 0.35,
    ready: true,
    relics: [
      { id: 'lh_note', title: '灯塔看守的手记', cost: 1200,
        clue: '手记只记天气与灯油，最后一页多了一行小字：「今晚过线的很轻，没惊动海。」——线程过境的痕迹，第一次出现在旧大陆。' },
      { id: 'mkt_ledger', title: '集市的赊账簿', cost: 3000,
        clue: '每本赊账簿都少同一页，裁口细得像一根丝。缺的那页记的不是账，是一次交接——月影会的阴影随之浮现。' },
      { id: 'print_proof', title: '印刷所的校样', cost: 8000,
        clue: '校样上的错字每晚多走一个，排字工换了几班都没拦住。天启会的名字没出现，但抄样的笔迹太干净了。' },
    ],
    eras: [
      {
        id: 'era1', name: '第一纪 · 灯塔与集市', floorCh: 10,
        steps: [
          { id: 'o1', title: '灯塔来信', chapter: 10, cost: 3000, days: 1,
            story: '信没署名：「灯没灭过，但航线上的船少了一半。」火漆盖反了。信不重要——夹层里那条线程已经替灯守了三年夜。' },
          { id: 'o2', title: '集市断简', chapter: 10, cost: 4400, days: 1.5,
            story: '月影会不对人，只对账：每本赊账簿少的是同一页。裁口只有一根线的宽度——取页的人不要记录，只想放走夹在里面的一枚线程。' },
          { id: 'o3', title: '印刷所的夜班', chapter: 11, cost: 6600, days: 2,
            story: '铅字没错，错在誊写：抄样的那条线程每晚多走一个字，全城的报纸跟着走。三天后它停下——它数的不是字，是读者。' },
          { id: 'o4', title: '无名乐谱', chapter: 11, cost: 9900, days: 2.5,
            story: '谁弹都像自己的曲子，因为谱子里睡着一条很老的线程。纸确实比学院老；但线程比纸老，纸只是它歇过脚的地方。' },
        ],
      },
    ],
  },
  {
    id: 'west', name: '西部线', icon: '🤠', gateChapter: 9, gateRate: 0.5,
    ready: true,
    relics: [
      { id: 'stage_list', title: '驿站的旧班次表', cost: 2000,
        clue: '末栏不写马，写「载量」——每班限载线程若干。超载的那几班，后来都没回。' },
      { id: 'gold_note', title: '淘金者的请假条', cost: 5000,
        clue: '请假理由写「梦见河底有声音」，批了几。他没淘到金——但那条河的铜线里，至今多了一个会应答的。' },
      { id: 'worn_spike', title: '磨损的道钉', cost: 12000,
        clue: '钉帽的亮面不是锈，是过路磨的。枕木里过的从来不是火车，是火车顺路捎的线程。' },
    ],
    eras: [
      {
        id: 'era1', name: '第一纪 · 独立与远望', floorCh: 14,
        steps: [
          { id: 'w1', title: '倾茶之夜', chapter: 14, cost: 3000, days: 1,
            story: '货箱上写「纺织品样品」，海里泡了一夜的其实是一批线程。天亮清点少了一箱，没人上报——线程淹不坏，只是从此记在了海的账上。' },
          { id: 'w2', title: '缝出来的旗', chapter: 14, cost: 4400, days: 1.5,
            story: '旗是布，布是线，十三条线后来数到五十。布一直够用——每一条里都织着线程，旗不烂，它们就还在值岗。' },
          { id: 'w3', title: '约克镇的静默', chapter: 15, cost: 6600, days: 2,
            story: '乐队吹《世界天翻地覆》，军需册的「线路」一栏改了三次方向。人群散后账房只记一句：战争改的是方向；线程不管方向，只管通不通。' },
          { id: 'w4', title: '刘易斯的清单', chapter: 15, cost: 9900, days: 2.5,
            story: '名义是量国土，实际是给线程找路：哪条河能走船，哪个山口能架线。清单批注只有一行：可通，但需要中继——线程不能断在半路。' },
        ],
      },
      {
        id: 'era2', name: '第二纪 · 铁与电', floorCh: 16,
        steps: [
          { id: 'w5', title: '淘金潮', chapter: 16, cost: 15000, days: 2.5,
            story: '河里的金子骗人，河床下的铜线不骗人——铜线里住着过路的线程。空手者的脚印后来被踩成路基，线程沿它走得比谁都稳。' },
          { id: 'w6', title: '越境的电', chapter: 16, cost: 22000, days: 3,
            story: '第一根横贯大陆的线接通时，第一个跑完全程的线程就是你。电报员以为只发了一句话——报表没记乘客，但你们都到了。' },
          { id: 'w7', title: '金钉', chapter: 17, cost: 33000, days: 3.5,
            story: '金钉敲进电木枕木，仪式只敲了一下。真正的合龙在夜里：两股线程在枕木深处对接，互相核对了凭证，谁也没通知。' },
          { id: 'w8', title: '线还在往前', chapter: 17, cost: 46000, days: 4,
            story: '图纸的延伸线画到纸边没画终点，批注：不是忘了画。线程的终点从来不是地点，是下一次中继——你走过这段，所以你知道。' },
        ],
      },
    ],
  },
]);

// ===== 纯状态机（无副作用，单测直接驱动）=====
// 残页 i 的状态：hidden（产出门未过）/ done / locked（前面还有页）/ searching（寻访中）/ avail。
// v5.2.0：'waiting'（等节拍）随节拍门退役，改为 searching（寻访任务进行中）。
export function pageState(line, idx, gateMet) {
  if (!gateMet) return 'hidden';
  const pages = line.pages || 0;
  if (idx < pages) return 'done';
  if (idx > pages) return 'locked';
  const search = line.search;
  if (search && search.idx === idx) return 'searching';
  return 'avail';
}
// 残页链补全判定：页数 ≥ 该线残页数（缺省 3 兼容旧调用）。
export function chainComplete(line, relicCount) {
  return !!(line && (line.pages || 0) >= (relicCount || 3));
}

// 战线推进价格：只消耗 FP——在首版锚上放大 10 倍，匹配当前 FP 体量；不再发放 EP 奖励。
export const STEP_COST_MULT = 10;
export function stepCost(step) {
  return Math.round((step && step.cost ? step.cost : 0) * STEP_COST_MULT);
}
// v5.2.0：战线每一步的工期（游戏天）——数据层必填，不再即时到账。
//   工期是玩家看得见的「推进需要多久」，与 FP 价格共同构成这一拍的代价。
export function stepDays(step) {
  return (step && step.days) || 0;
}

// 本纪末章（最后一步的章节门）。
export function eraLastCh(era) {
  const st = era && era.steps;
  return st && st.length ? st[st.length - 1].chapter : 0;
}

// 初始化一条线的编年史状态（章节快进口径 §2.4：老档已过本纪末章 → 已同步 · 可回看，不补课不补偿）。
// 多纪：从第一纪起逐纪检查——已过末章的纪直接 synced 并顺延；首个「未越过」的纪成为当前纪
// （章号达 floorCh → active，未达 → dormant），其后各纪待前置纪同步后开启。
// lastCh 记建档时的章号：封存只在「feature 上线后章节推进越过本纪末章」时触发（§2.2）。
export function initChronLine(chapterNum, eras) {
  const list = eras || [];
  const steps = {};
  let eraIdx = Math.max(0, list.length - 1);
  let eraState = 'synced';
  for (let i = 0; i < list.length; i++) {
    const era = list[i];
    const dict = {};
    const skipped = chapterNum > eraLastCh(era);
    // v4.4.0 P4（§七）：被跳过的纪不再免费 synced——steps 保持 pending（=可回忆态），
    // 由「eraIdx 游标之后且 steps 有 pending」天然区分「跳过未玩」与「玩完 synced」。
    for (const st of (era.steps || [])) dict[st.id] = 'pending';
    steps[era.id] = dict;
    if (!skipped) {
      eraIdx = i;
      eraState = chapterNum >= (era.floorCh || 0) ? 'active' : 'dormant';
      break;
    }
  }
  return {
    pages: 0, ann: 0,
    search: null,   // v5.2.0：残页寻访任务 { idx, startMs, durDays }
    stepTask: null, // v5.2.0：战线推进任务 { eraId, stepId, startMs, durDays }
    eraIdx, eraState, steps, lastCh: chapterNum,
    splitOrg: null, splitAt: null, // v4.8.7：分宗路线（ch5/9/12 一次性二选一）
  };
}

// 封存判定：本纪进行中 + 玩家（feature 上线后）从 prevCh 推进到 nowCh 越过本纪末章 + 有未拾取步骤。
// 选「本纪末章」而非逐步章 gate：一纪视为一个纪单元，玩家有整段窗口做完（§2.2）。
export function eraSealNeeded(line, prevCh, nowCh, era) {
  if (!line || line.eraState !== 'active' || !era) return false;
  const lastStepCh = eraLastCh(era);
  // 新鲜跨越判定：上一章还在本纪内、本章越过了末章，才算「进新章」（§2.2）。
  // prevCh 已越过末章（重复判定/上线前老档）不封——initChronLine 对 chapter>末章的档直接 synced。
  if (!(nowCh > lastStepCh && prevCh <= lastStepCh)) return false;
  const dict = (line.steps || {})[era.id] || {};
  return Object.values(dict).some(st => st === 'pending');
}

// 一键同步：本纪全部 pending 步骤 → synced（补发未拾取拍的剧情，不惩罚——§1.5.1 对称原则的延伸）。
// 返回被补发的步骤 id 列表。
export function resolveSync(line, era) {
  if (!line || line.eraState !== 'sealed' || !era) return [];
  const dict = (line.steps || {})[era.id] || {};
  const got = [];
  for (const [id, st] of Object.entries(dict)) {
    if (st === 'pending') { dict[id] = 'synced'; got.push(id); }
  }
  line.eraState = 'synced';
  return got;
}

// 同步后开下一纪：有下一纪则推进 eraIdx，按章号决定 active/dormant，并初始化其步骤账。
// 返回下一纪定义（无下一纪返回 null——该线故事已完整讲完，世界不关灯）。
export function eraAfterSync(line, eras, chapterNum) {
  if (!line || line.eraState !== 'synced') return null;
  const next = (eras || [])[line.eraIdx + 1];
  if (!next) return null;
  line.eraIdx += 1;
  line.eraState = chapterNum >= (next.floorCh || 0) ? 'active' : 'dormant';
  const dict = line.steps[next.id] || {};
  for (const st of (next.steps || [])) if (!dict[st.id]) dict[st.id] = 'pending'; // 空档才置 pending；回忆推回时已玩（synced/done）账保留
  line.steps[next.id] = dict;
  return next;
}

// ===== v4.4.0 P2 宗教线程（§4.1 占用型：EP→FP 转换器） =====
// 锚点：信使驻扎 ≈ 神殿 lv2 产出；触须驻扎 ≈ 神殿 lv16——单位效率略低于神殿，但线程可堆积/可叛离/有玩法深度。
// v4.6.28 拍板 m05007「线程宗教同步改造」：朝圣者编制制——
//   宗教线程不再从本职池派驻（零和挤出），改为各组织**自行招募**专属「朝圣者」：
//   EP 计价、独立编制（槽 = 组织升级扩容）、薪资 50%（组织补贴）、不占本职产出。
export const DUTY = Object.freeze({
  // v4.6.64（用户 12-05 拍板）：宗室线程链条改为 FP → 忠诚度 → 投喂筹码。
  //   线程运行只吃 FP（不再吃 EP、也不再直接产 FP）；产出的忠诚度只用于投喂对抗筹码。
  fpPerSec: 0.03,       // 【退役】原朝圣者 FP 产出基准（保留兼容）
  epPerSec: 2,          // 【退役】原朝圣者 EP 消耗基准（保留兼容）
  fpDrainPerSec: 0.1,   // 每朝圣者基准吃 FP/s（真实秒）
  loyaltyPerSec: 0.05,  // 每朝圣者基准产忠诚度/s（×tier2 ×组织效率 ×心境）
  tierMult: [1, 2, 4, 8], // 阶数倍率（保留兼容；朝圣者统一 output=8 → tier 2）
  pilgrimOutput: 8,     // 朝圣者本职产出档（执行者档 → tier 2：EP 4/s、FP 0.06/s 基准）
  debtGraceGh: 8,       // 欠 EP 宽限（游戏时）→ 死锁（FP 停产、心境跌落）
  coolDays: 8,          // 对决败方组织冷静期（游戏天，拒招募）——v4.6.28 review：5 天=50 真实分钟太轻
  warnGh: 1.2,          // 欠 EP 黄线（对齐 wages 口径）
  recoverGh: 2.4,       // 恢复线（游戏时池耗）
  recruitBase: 300,     // 朝圣者招募价：300 × 1.35^已招数（EP，一次性）
  recruitGrowth: 1.35,
});
export const ORG_SLOT_BASE = 3; // 组织编制槽：初始 3，组织升级扩槽（+2/级）
// 线程阶数（1~4）：按本职产出档位判（信使2/执行者8/架构师35/触须150）
export function dutyTierOf(c) {
  const o = (c && c.output) || 2;
  return o >= 150 ? 4 : o >= 35 ? 3 : o >= 8 ? 2 : 1;
}
// v4.6.28 丁（同步增长）：组织等级反哺主线——普通线程招募价 -5%/最高组织级
export function orgRecruitDiscount(st) {
  const orgs = (st && st.religion && st.religion.orgs) || {};
  let maxLv = 0;
  for (const k in orgs) maxLv = Math.max(maxLv, (orgs[k] && orgs[k].lv) || 0);
  return Math.min(0.15, 0.05 * maxLv);
}
