// v3.15.0：宗教编年史——战线 / 斋志 · 残页 数据注册表（提案 §3.1 CAMPAIGNS 口子）。
//
// 设计约束（docs/提案-宗教玩法深挖-3.x.md）：
//   · 多线无主次（拍板 2）：本表是「宗教线」的单一真源，新增战线 = append 一个条目。
//   · 本文件保持零 import（同 achievements.js 纪律）：所有函数显式传参，可被单测直接驱动。
//   · 战线序列绝不写进主线 S.chapter（v4.6.17 教训：变体不得越权）——本表自带 steps 章 gate，
//     判定复用 core/chapterGates 的 chapterNumOf（由模块层传入，本文件不 import）。
//   · 宗教无全局效果（拍板 16）：本表所有奖励只发局内资源（EP），不改任何全局乘区。
//   · 数值口径：残页 / 步骤价格与奖励为 3.15 首版拍脑袋锚（量级对齐 v31210 F4 产速契约：
//     0.25 FP/s 基准下 300 FP ≈ 20 分钟），等值精调归 3.16 数值期。
//
// 时间口径（拍板 17/27）：
//   · 1 游戏天 = 600s（src/core/time.js MS_PER_DAY）；游戏年 = 365 游戏天（拍板 17 定稿，
//     time.js 头注释的「300 天」是旧口径，以本拍板为准）。
//   · 节拍门只累计「在线游戏天」（tickReligion 的 S.paused early-return + 主循环 dt 钳 10s
//     天然排除暂停/后台）——离线不推进宗教节拍（拍板 27），由模块层累加 dt 实现，不用时间戳。

// ===== 斋志 · 残页（前置任务链，§2.5）=====
// 门槛一 · FP 产出门：0.25 FP/s = 圣所 Lv5 × ratePerTempleLv(0.01) × referenceRateMult(5)，
//   与 v31210 F4 的产速锚同源（评审 P2：阈值锚定已验证产速契约）。
export const RELIC_FP_GATE = 0.25;

// 门槛二 · 节拍门（拍板 26：购买后计时 · 前密后疏）：完成第 i 页后，下一页需再过
//   beatGapAt(i) 个在线游戏天才现世。首拍 5 天（≈50min 在线，一个会话内见到爽点），
//   逐拍爬坡，封顶趋近游戏年（365）。超出表长按末位 ×1.6 外推（为 3.16+ 更多页留口）。
export const BEAT_GAPS = [5, 15];
export const BEAT_GAP_CAP = 365; // 拍板 17：游戏年 = 365 游戏天
export function beatGapAt(i) {
  const last = BEAT_GAPS.length - 1;
  const base = BEAT_GAPS[Math.min(i, last)];
  if (i <= last) return base;
  return Math.min(BEAT_GAP_CAP, Math.round(base * Math.pow(1.6, i - last)));
}

// 封存-同步环（§2.2）：跨过本纪最后一步的章节而未拾取 → 封存；付 SYNC_COST FP 一键同步（回看）。
export const SYNC_COST = 600;

// ===== 誓约首问（§1.5：老档四全局分支 → 首问纯叙事迁移；拍板 16 纯叙事零效果）=====
export const OATH_FIRST = Object.freeze({
  sun: '光值得被计算',
  genesis: '造物即是答案',
  omnipot: '记住即抵抗',
  abyss: '遗忘也是记忆',
});

// ===== 旧分支 → 组织槽迁移映射（§1.5；誓约四分支不进组织槽）=====
// 立场标注遵守双向对称原则（§1.5.1）：只用「收拢 / 放散」方向词，不用正反派字样。
export const LEGACY_BRANCH_MAP = Object.freeze({
  nature: { line: 'zhongtu', org: 'xuanmen' },  // 自然亲和 → 中土线 · 玄门（顺应 · 放散）
  immortal: { line: 'zhongtu', org: 'riyue' },  // 永生日轮 → 中土线 · 永生日轮（夺舍 · 收拢）
  reveal: { line: 'oulu', org: 'tianqi' },      // 天启密会 → 欧陆线 · 天启密会（控制 · 收拢）
  moon: { line: 'oulu', org: 'yueying' },       // 月影修道会 → 欧陆线 · 月影修道会（分散 · 放散）
});

// 组织元数据（3.15 仅记录身份 + 展示；局内数值等值补偿与显圣/潜修形态归 3.16 数值期）。
export const FAITH_ORGS = Object.freeze({
  xuanmen: { id: 'xuanmen', name: '玄门', icon: '🌿', dir: '放散', motto: '顺应天时，分散守约' },
  riyue: { id: 'riyue', name: '永生日轮', icon: '♾️', dir: '收拢', motto: '替人免除重复之苦' },
  tianqi: { id: 'tianqi', name: '天启密会', icon: '📜', dir: '收拢', motto: '替人保管遗忘' },
  yueying: { id: 'yueying', name: '月影修道会', icon: '🌙', dir: '放散', motto: '分散、匿名、守约' },
});

// ===== 战线注册表（多线无主次，拍板 2）：欧陆线 3.16 填内容，先占位保证迁移目标存在 =====
export const FAITH_LINES = Object.freeze([
  {
    id: 'oulu', name: '欧陆线', icon: '🕯️', gateChapter: 3,
    // 残页三页（§2.5 示例文案，3.16 随线内容一起上）：借阅簿上的无名书 → 唱诗席下的蜡痕 → 告解窗后的名单
    relics: [],
    steps: [],
    ready: false, // false = 注册占位（面板显示「待开」，可回看已迁移组织）
  },
  {
    id: 'zhongtu', name: '中土线', icon: '⛰️', gateChapter: 3,
    ready: true,
    relics: [
      { id: 'oldbook', title: '书架上积灰的老书', cost: 300,
        clue: '扉页的朱印属于一座悬在云雾里的山门，借阅簿上却没有它的名字。有人替这座山门保守着「顺应天时」的旧约——玄门的阴影，第一次浮现。' },
      { id: 'incense', title: '香炉底的旧签', cost: 800,
        clue: '签文只有四个字：生生不熄。落款被反复描摹、快要磨平——像有人替无数人免去了同一种重复之苦。永生日轮的阴影，随之而来。' },
      { id: 'certificate', title: '库房深处的度牒', cost: 2000,
        clue: '度牒上的名字被虫蛀掉了。半山新搭的戒坛夜里亮着灯——山门异动的阴影，第一次有了轮廓。' },
    ],
    era: {
      id: 'era1', name: '第一纪 · 山门异动',
      // 玩法动作暂用「远征简化版」（提案 §七 3.15）：花费 FP 即时推进，不挂时长；
      // 军饷 / 时长远征归 3.16 战线系统。奖励只发局内 EP（宗教无全局效果，拍板 16）。
      steps: [
        { id: 's1', title: '山门问询', chapter: 3, cost: 500, epReward: 2000,
          story: '循着度牒的线索下山，你在半山戒坛外遇见一位扫地僧人。他不问你来历，只问了一句：「山下的月亮，和山上的，是同一枚吗？」' },
        { id: 's2', title: '循迹入山', chapter: 5, cost: 1200, epReward: 5000,
          story: '你替山门递了一封无落款的信。回信只有一行：「规矩还在，守规矩的人换了几代。」——战线由此展开，而阴影仍在更深处。' },
      ],
    },
  },
]);

// ===== 纯状态机（无副作用，单测直接驱动）=====
// 残页 i 的显形状态：hidden（产出门未过，gateMet 由调用方传入）/ done / locked（前面还有页）/ avail / waiting（节拍未到）。
export function pageState(line, idx, gateMet) {
  if (!gateMet) return 'hidden';
  const pages = line.pages || 0;
  if (idx < pages) return 'done';
  if (idx > pages) return 'locked';
  if (idx === 0 || (line.days || 0) >= (line.nextAt || 0)) return 'avail';
  return 'waiting';
}
export function chainComplete(line) { return !!(line && (line.pages || 0) >= 3); }

// 初始化一条线的编年史状态（章节快进口径 §2.4：老档已过本纪末章 → 已同步 · 可回看，不补课不补偿）。
// lastCh 记住建档时的章号：封存只在「 feature 上线后章节推进越过本纪末章 」时触发（§2.2）。
export function initChronLine(chapterNum, eraSteps) {
  const lastStepCh = eraSteps && eraSteps.length ? eraSteps[eraSteps.length - 1].chapter : 0;
  const skipped = chapterNum > lastStepCh;
  const steps = {};
  for (const st of (eraSteps || [])) steps[st.id] = skipped ? 'synced' : 'pending';
  return {
    days: 0, pages: 0, nextAt: beatGapAt(0),
    era: skipped ? 'synced' : 'active',
    steps, lastCh: chapterNum,
  };
}

// 封存判定：本纪进行中 + 玩家（feature 上线后）从 prevCh 推进到 nowCh 越过本纪末章 + 有未拾取步骤。
// 选「本纪末章」而非逐步章 gate：S1~S2 视为一个纪单元，玩家有第 3~5 章的窗口做完（3.16 多纪再细化）。
export function eraSealNeeded(line, prevCh, nowCh, eraSteps) {
  if (!line || line.era !== 'active') return false;
  const lastStepCh = eraSteps && eraSteps.length ? eraSteps[eraSteps.length - 1].chapter : 0;
  // 新鲜跨越判定：上一章还在本纪内、本章越过了末章，才算「进新章」（§2.2）。
  // prevCh 已越过末章（重复判定/上线前老档）不封——initChronLine 对 chapter>末章的档直接 synced。
  if (!(nowCh > lastStepCh && prevCh <= lastStepCh)) return false;
  return Object.values(line.steps || {}).some(st => st === 'pending');
}

// 一键同步：全部 pending 步骤 → synced（补发全额剧情与奖励，不惩罚——§1.5.1 对称原则的延伸）。
// 返回被补发的步骤 id 列表。
export function resolveSync(line) {
  if (!line || line.era !== 'sealed') return [];
  const got = [];
  for (const [id, st] of Object.entries(line.steps || {})) {
    if (st === 'pending') { line.steps[id] = 'synced'; got.push(id); }
  }
  line.era = 'synced';
  return got;
}

// 老档分支迁移计划（纯映射；不写状态）：誓约四分支 → 首问；局内四分支 → 组织槽。
export function migratePlan(branchId) {
  if (OATH_FIRST[branchId]) return { line: null, org: null, oath: OATH_FIRST[branchId] };
  const m = LEGACY_BRANCH_MAP[branchId];
  if (m) return { line: m.line, org: m.org, oath: null };
  return null;
}
