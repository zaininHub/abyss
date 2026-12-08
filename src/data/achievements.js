// v3.10.0 核心玩法抽象（成就层）：成就定义表从 main.js 闭包下沉为纯数据模块。
//
// 此前 100 条成就 + checkAch() + renderAchievementPanel() 全写在 main.js 内，
// 判定函数只能通过 D.checkAch 注入，无法在纯 Node 下单测（v390 只能用 MAIN.includes 做字符串断言），
// 且已出现 es1000 / es1k 与 crossroad / vow 两组语义重复项未被拦截。
//
// 纪律：test(s, ctx) 只读已持久化字段；外部查询函数一律从 ctx 注入，本文件零 import、零 DOM、零副作用。
//       id 唯一、判定语义去重、统一消费点均由 src/core/achievementRegistry.js 与 v3100 单测锁死。
//       v3.14.0：每条成就必须带 cat 字段（面板分类筛选 chips 用）——键集锁死在 ACH_CATS，
//       「每条都有合法 cat / 每类非空」由 v3140 单测看门，新增成就忘标 cat 会直接红。

// v3.14.0：成就分类表——面板 chips 顺序即此数组顺序；key 稳定不入存档（筛选态是会话级）。
export const ACH_CATS = Object.freeze([
  { key: 'base',     name: '基础成长', icon: '🌊' },
  { key: 'loop',     name: '晋升永恒', icon: '♻️' },
  { key: 'tech',     name: '科技研究', icon: '🔬' },
  { key: 'pet',      name: '异兽',     icon: '🐈' },
  { key: 'abyss',    name: '深渊',     icon: '🌑' },
  { key: 'religion', name: '宗教',     icon: '🙏' },
  { key: 'star',     name: '星际',     icon: '🛰️' },
  { key: 'policy',   name: '制度',     icon: '⚖️' },
  { key: 'ai',       name: 'AI 自动化', icon: '🤖' },
  { key: 'story',    name: '剧情',     icon: '📖' },
  { key: 'ledger',   name: '台账',     icon: '📋' },
  { key: 'egg',      name: '彩蛋互动', icon: '🥚' },
]);

export const ACHIEVEMENTS = [
  { id: 'click1',    name: '初次接触', icon: '👆', desc: '第一次点击工作台，深渊回应了你的触碰', test: (s, ctx) => s.totalClicks >= 1, cat: 'base' },
  { id: 'ep1k',      name: '一丝涟漪', icon: '🌊', desc: '累计获得 1K EP', test: (s, ctx) => s.allTimeEp >= 1e3, cat: 'base' },
  { id: 'ep100k',    name: '涌动',     icon: '🌊', desc: '累计获得 100K EP', test: (s, ctx) => s.allTimeEp >= 1e5, cat: 'base' },
  { id: 'ep1m',      name: '深流',     icon: '🌊', desc: '累计获得 1M EP', test: (s, ctx) => s.allTimeEp >= 1e6, cat: 'base' },
  { id: 'ep1b',      name: '渊海',     icon: '🌊', desc: '累计获得 1B EP', test: (s, ctx) => s.allTimeEp >= 1e9, cat: 'base' },
  { id: 'ep1t',      name: '滔天',     icon: '🌊', desc: '累计获得 1T EP', test: (s, ctx) => s.allTimeEp >= 1e12, cat: 'base' },
  { id: 'ep1qa',     name: '湮灭临界', icon: '🌊', desc: '累计获得 1Qa EP', test: (s, ctx) => s.allTimeEp >= 1e15, cat: 'base' },
  { id: 'ep1sx',     name: '奇点之外', icon: '🌊', desc: '累计获得 1Sx EP', test: (s, ctx) => s.allTimeEp >= 1e18, cat: 'base' },
  { id: 'own10',     name: '十件造物', icon: '🏗️', desc: '同时拥有 10 个升级/建筑', test: (s, ctx) => ctx.totalOwned() >= 10, cat: 'base' },
  { id: 'own25',     name: '造物者',   icon: '🏗️', desc: '同时拥有 25 个升级/建筑', test: (s, ctx) => ctx.totalOwned() >= 25, cat: 'base' },
  { id: 'own100',    name: '百工',     icon: '🏗️', desc: '同时拥有 100 个升级/建筑', test: (s, ctx) => ctx.totalOwned() >= 100, cat: 'base' },
  { id: 'thread3',   name: '三人成众', icon: '🧵', desc: '同时拥有 3 条产出线程', test: (s, ctx) => (s.cultists || []).length >= 3, cat: 'base' },
  { id: 'thread10',  name: '军团',     icon: '🧵', desc: '拥有 10 条产出线程', test: (s, ctx) => (s.cultists || []).length >= 10, cat: 'base' },
  { id: 'thread50',  name: '文明',     icon: '🧵', desc: '拥有 50 条产出线程', test: (s, ctx) => (s.cultists || []).length >= 50, cat: 'base' },
  { id: 'pre1',      name: '初次超脱', icon: '⬆️', desc: '完成首次晋升', test: (s, ctx) => s.prestige >= 1, cat: 'loop' },
  { id: 'pre5',      name: '五度超脱', icon: '⬆️', desc: '完成 5 次晋升', test: (s, ctx) => s.prestige >= 5, cat: 'loop' },
  { id: 'pre50',     name: '五十度晋升', icon: '⬆️', desc: '完成 50 次晋升', test: (s, ctx) => s.prestige >= 50, cat: 'loop' },
  { id: 'pre150',    name: '百五十度', icon: '⬆️', desc: '完成 150 次晋升', test: (s, ctx) => s.prestige >= 150, cat: 'loop' },
  // v4.2.X：轮回移除——原轮回次数成就改为晋升次数（唯一循环），id 保留兼容旧档已点亮态。
  { id: 'reincarn1', name: '循环之始', icon: '♻️', desc: '完成首次晋升', test: (s, ctx) => (s.prestige || 0) >= 1, cat: 'loop' },
  { id: 'reincarn5', name: '五重循环', icon: '♻️', desc: '完成 5 次晋升', test: (s, ctx) => (s.prestige || 0) >= 5, cat: 'loop' },
  { id: 'es1',       name: '永恒碎片', icon: '💎', desc: '首次获得 ES（晋升结算）', test: (s, ctx) => (s.es || 0) >= 1, cat: 'loop' },
  { id: 'es100',     name: '永恒印记', icon: '💎', desc: '持有 100 ES', test: (s, ctx) => (s.es || 0) >= 100, cat: 'loop' },
  { id: 'es1000',    name: '永恒之主', icon: '💎', desc: '持有 1000 ES', test: (s, ctx) => (s.es || 0) >= 1000, cat: 'loop' },
  { id: 'tech1',     name: '认知扩展', icon: '🔬', desc: '解锁首个科技', test: (s, ctx) => ctx.techCount() >= 1, cat: 'tech' },
  { id: 'offline',   name: '短暂告别', icon: '🌙', desc: '离开一段时间后回归，领取离线收益', test: (s, ctx) => s.gotOffline, cat: 'base' },
  { id: 'pet1',      name: '深渊伙伴', icon: '🐈', desc: '拥有一位深渊宠物伙伴', test: (s, ctx) => ctx.petCount() >= 1, cat: 'pet' },
  { id: 'pet5',      name: '群兽之主', icon: '🐈', desc: '拥有 5 只异兽', test: (s, ctx) => ctx.petCount() >= 5, cat: 'pet' },
  { id: 'rift1',     name: '裂缝缝合', icon: '🌀', desc: '首次封印深渊裂隙', test: (s, ctx) => (s.riftsSealed || 0) >= 1, cat: 'abyss' },
  { id: 'delve1',    name: '深渊之下', icon: '🌑', desc: '深潜达到 10 层', test: (s, ctx) => (s.delve && s.delve.depth) >= 10, cat: 'abyss' },
  { id: 'delve50',   name: '深潜者',   icon: '🌑', desc: '深潜达到 50 层', test: (s, ctx) => (s.delve && s.delve.depth) >= 50, cat: 'abyss' },
  { id: 'faith1',    name: '信仰觉醒', icon: '🙏', desc: '信奉一个宗教分支', test: (s, ctx) => !!(s.religion && s.religion.unlocked), cat: 'religion' },
  { id: 'faith500',  name: '万世朝拜', icon: '🙏', desc: '持有 500 信仰', test: (s, ctx) => (s.faith || 0) >= 500, cat: 'religion' },
  { id: 'dm100',     name: '深渊物质', icon: '🜏', desc: '持有 100 DM', test: (s, ctx) => (s.dm || 0) >= 100, cat: 'abyss' },
  { id: 'dm1k',      name: '深渊富翁', icon: '🜏', desc: '持有 1000 DM', test: (s, ctx) => (s.dm || 0) >= 1000, cat: 'abyss' },
  { id: 'dm100k',    name: '深渊之渊', icon: '🜏', desc: '持有 100K DM', test: (s, ctx) => (s.dm || 0) >= 100000, cat: 'abyss' },
  { id: 'fishbowl1', name: '缸中之渊', icon: '🐙', desc: '建造深渊鱼缸（触手苏醒）', test: (s, ctx) => (s.upgrades && s.upgrades.abyss_fishbowl) >= 1, cat: 'base' },
  { id: 'collapsed', name: '被深渊吞噬', icon: '🌊', desc: '腐化满额且 EP 触顶，线程出逃殆尽——本局被深渊吞噬（晋升失败）', test: (s, ctx) => !!s.collapsed, cat: 'abyss' },
  { id: 'idle60', name: '静默一分钟', icon: '⏳', desc: '开局后 1 分钟不做任何操作（静置彩蛋）', test: (s, ctx) => !!(s._easterEggsFound && s._easterEggsFound.idle_start), cat: 'egg' },
  { id: 'crossroad', name: '三岔抉择', icon: '🛤️', desc: '在岔路口立誓，选择一条故事线', test: (s, ctx) => !!(s.storyline && s.storyline !== 'default'), cat: 'story' },
  { id: 'abyss_gaze_egg', name: '凝视深渊', icon: '👁️', desc: '在裂隙余烬中购得「深渊凝视」——屏幕底部中央浮起一只眼睛，正左右打量着你', test: (s, ctx) => !!s.abyssGazeUnlocked, cat: 'egg' },
  { id: 'wish1',    name: '掷币入井', icon: '🪙', desc: '首次向许愿池投币（100 EP）', test: (s, ctx) => (s.wishCoins || 0) >= 1, cat: 'egg' },
  { id: 'wishwin',  name: '奇迹发生', icon: '✨', desc: '许愿池中奖（0.01% 概率 +100K EP）', test: (s, ctx) => !!s.wishWon, cat: 'egg' },
  // v4.3.11 反馈③：首购离职礼盒成就——由 checkSpecialTasks 完成 sp3_farewell 时点亮
  //   （S.achievements.farewell_gift 直写，checkAch 注册表轮询读到即播报）
  { id: 'farewell_gift', name: '临别赠礼', icon: '🎁', desc: '首次购得「离职礼盒」（1 EP）送给流失预警中的线程', test: (s, ctx) => !!(s.achievements && s.achievements.farewell_gift) || !!(s._specialTasksDone && s._specialTasksDone.sp3_farewell), cat: 'egg' },
  { id: 'demon_friend', name: '恶魔的朋友', icon: '🤝', desc: '深渊吞噬倒计时终结时选择贿赂深渊——上缴 90% EP，成为深渊的朋友', cat: 'egg' },
  { id: 'gaze_abyss', name: '同归于尽', icon: '🌑', desc: '深渊吞噬倒计时终结时选择同归于尽——崩溃吞没了你，也杀死了深渊', cat: 'egg' },
  { id: 'tentacle_combo', name: '深渊连击', icon: '🐙', desc: '深渊之中 5 秒内连点触手 5 次——深渊收走了 1% EP', cat: 'egg' },
  { id: 'gaze_stare', name: '五目相对', icon: '👁️', desc: '5 秒内凝视深渊 5 次——它收走了 20% EP，并记住了你', cat: 'egg' },
  // v3.6.0 成就扩充（方向②）：覆盖星际/宗教/政策/裂隙/AI/剧情/长线
  { id: 'exped1',    name: '初次远征',   icon: '🛰️', desc: '完成首次星际探索，星际版图在眼前展开', test: (s, ctx) => (s.expeditionsDone || 0) >= 1, cat: 'star' },
  { id: 'exped10',   name: '星海旅人',   icon: '🛰️', desc: '累计完成 10 次星际探索', test: (s, ctx) => (s.expeditionsDone || 0) >= 10, cat: 'star' },
  { id: 'exped50',   name: '深空常客',   icon: '🛰️', desc: '累计完成 50 次星际探索', test: (s, ctx) => (s.expeditionsDone || 0) >= 50, cat: 'star' },
  // v3.12.7 ⑧：原「星际里程碑」三个门槛（1/3/6 个星系）并入成就，不再有独立领取卡片
  { id: 'colony1',   name: '星系立足',   icon: '🏴', desc: '在第一个星系建立殖民地', test: (s) => Object.values(s.colonies || {}).filter(Boolean).length >= 1, cat: 'star' },
  { id: 'colony3',   name: '星海殖民',   icon: '🏴', desc: '在 3 个星系建立殖民地', test: (s) => Object.values(s.colonies || {}).filter(Boolean).length >= 3, cat: 'star' },
  { id: 'colony6',   name: '星际联邦',   icon: '🏴', desc: '在全部 6 个星系建立殖民地', test: (s) => Object.values(s.colonies || {}).filter(Boolean).length >= 6, cat: 'star' },
  { id: 'cps1k',     name: '燃料点火',   icon: '🔥', desc: '星际燃料 CPS 达到 1K', test: (s, ctx) => (s.starCps || 0) >= 1e3, cat: 'star' },
  { id: 'cps100k',   name: '星炬燎原',   icon: '🔥', desc: '星际燃料 CPS 达到 100K', test: (s, ctx) => (s.starCps || 0) >= 1e5, cat: 'star' },
  { id: 'star1',     name: '星际征召',   icon: '🧩', desc: '完成首次星际征召', test: (s) => ((s.starchart && s.starchart.gacha && s.starchart.gacha.total) || 0) >= 1, cat: 'star' },
  { id: 'star5',     name: '星区总督',   icon: '⚔️', desc: '控制至少 3 个星区', test: (s) => Object.values((s.galactic && s.galactic.sectors) || {}).filter(x => x && x.controlled).length >= 3, cat: 'star' },
  { id: 'faith5k',   name: '信徒如云',   icon: '🙏', desc: '持有 5K 信仰', test: (s, ctx) => (s.faith || 0) >= 5000, cat: 'religion' },
  { id: 'faith100k', name: '神国降临',   icon: '🙏', desc: '持有 100K 信仰', test: (s, ctx) => (s.faith || 0) >= 1e5, cat: 'religion' },
  // v3.15.0：宗教编年史成就（提案 §2.6：不动 ACH_CATS，条目带 line × domain 二维标注——
  //   line: 'zhongtu'=中土线 / 'any'=任意战线；domain: 'relic'=残页寻访 / 'campaign'=战线推进 / 'seal'=封存同步 / 'org'=组织）
  { id: 'chron_relic1', name: '残页初现', icon: '📖', desc: '寻访第一枚斋志残页', test: (s, ctx) => Object.values(s.religion?.chron?.lines || {}).some(l => (l?.pages || 0) >= 1), cat: 'religion', line: 'any', domain: 'relic' },
  { id: 'chron_chain',  name: '残页补全', icon: '📖', desc: '补全一条战线的残页链（3/3）', test: (s, ctx) => Object.values(s.religion?.chron?.lines || {}).some(l => (l?.pages || 0) >= 3), cat: 'religion', line: 'any', domain: 'relic' },
  { id: 'chron_s1',     name: '山门问询', icon: '⚔️', desc: '第一纪第 1 拍「山门问询」完成', test: (s, ctx) => s.religion?.chron?.lines?.zhongtu?.steps?.era1?.s1 === 'done', cat: 'religion', line: 'zhongtu', domain: 'campaign' },
  { id: 'chron_sync',   name: '封存回响', icon: '🔄', desc: '付 FP 同步一条封存的战线（封存环首用）', test: (s, ctx) => Object.values(s.religion?.chron?.lines || {}).some(l => l?.eraState === 'synced'), cat: 'religion', line: 'any', domain: 'seal' },
  { id: 'temple5',   name: '圣殿巍峨',   icon: '⛩️', desc: '神殿等级达到 Lv.5', test: (s, ctx) => (s.religion?.temple || 0) >= 5, cat: 'religion' },
  { id: 'relbranch', name: '分道扬镳',   icon: '⛪', desc: '选择一条宗教分支（深渊/秩序/混沌）', test: (s, ctx) => !!s.religion?.branch, cat: 'religion' },
  { id: 'oracle3',   name: '神谕低语',   icon: '🔮', desc: '神谕等级达到 Lv.3', test: (s, ctx) => (s.religion?.oracle || 0) >= 3, cat: 'religion' },
  { id: 'seal3',     name: '誓约封印',   icon: '📜', desc: '宗教封印等级达到 Lv.3', test: (s, ctx) => (s.religion?.seal || 0) >= 3, cat: 'religion' },
  { id: 'policy3',   name: '律令初成',   icon: '⚖️', desc: '同时采用 3 项周期政策', test: (s, ctx) => Object.keys(s.policies || {}).length >= 3, cat: 'policy' },
  { id: 'policy6',   name: '纲纪井然',   icon: '⚖️', desc: '同时采用 6 项周期政策', test: (s, ctx) => Object.keys(s.policies || {}).length >= 6, cat: 'policy' },
  { id: 'policyruns3', name: '岁月更迭', icon: '🔁', desc: '经历 3 轮政策周期', test: (s, ctx) => (s.policyRuns || []).length >= 3, cat: 'policy' },
  { id: 'rift5',     name: '裂隙牧者',   icon: '🌀', desc: '累计封印 5 道深渊裂隙', test: (s, ctx) => (s.riftsSealed || 0) >= 5, cat: 'abyss' },
  { id: 'rift20',    name: '裂隙之主',   icon: '🌀', desc: '累计封印 20 道深渊裂隙', test: (s, ctx) => (s.riftsSealed || 0) >= 20, cat: 'abyss' },
  { id: 'ember10k',  name: '余烬成山',   icon: '🕯️', desc: '持有 10K 裂隙余烬', test: (s, ctx) => (s.riftEmber || 0) >= 1e4, cat: 'abyss' },
  { id: 'delve200',  name: '无尽下潜',   icon: '🌑', desc: '深潜达到 200 层', test: (s, ctx) => (s.delve?.depth || 0) >= 200, cat: 'abyss' },
  { id: 'ai_unlock', name: '机械之心',   icon: '🤖', desc: '解锁 AI 助手（科技「AI 管理核心」）', test: (s, ctx) => !!s.tech?.ai_core, cat: 'ai' },
  { id: 'ai_autobuild', name: '自治协议', icon: '🤖', desc: '激活 AI 自动购建', test: (s, ctx) => !!(s.ai && s.ai.autoBuildUnlocked), cat: 'ai' },
  { id: 'ai_assist', name: '助手入列',   icon: '🤖', desc: '购入首位 AI 助手（一次性消耗品）', test: (s, ctx) => (s.ai?.assistants || 0) >= 1, cat: 'ai' }, // v3.10.5：助手改为消耗品，成就口径同步
  // v3.7.0：改用 chapterProgress —— 旧 parseInt 让变体章节（12A/14B）玩家永远拿不到 chapter18
  { id: 'chapter5',  name: '星际展开',   icon: '📖', desc: '剧情推进至第 5 章', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 5, cat: 'story' },
  { id: 'chapter9',  name: '命运分岔',   icon: '📖', desc: '剧情推进至第 9 章', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 9, cat: 'story' },
  { id: 'chapter18', name: '终末序曲',   icon: '📖', desc: '剧情推进至第 18 章', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 18, cat: 'story' },
  { id: 'es10k',     name: '永恒长城',   icon: '💎', desc: '持有 10K ES', test: (s, ctx) => (s.es || 0) >= 1e4, cat: 'loop' },
  { id: 'reincarn20', name: '二十重劫', icon: '♻️', desc: '完成 20 次晋升', test: (s, ctx) => (s.prestige || 0) >= 20, cat: 'loop' },
  { id: 'pt1m',      name: '契约帝国',   icon: '🍪', desc: '持有 1M PT', test: (s, ctx) => (s.pt || 0) >= 1e6, cat: 'pet' },
  { id: 'dm10m',     name: '深渊富矿',   icon: '🜏', desc: '持有 10M DM', test: (s, ctx) => (s.dm || 0) >= 1e7, cat: 'abyss' },
  // v3.7.0 成就扩充（78→86，+10%）：全部只读已持久化字段，判定 O(1)
  { id: 'event100',   name: '见多识广',   icon: '🎲', desc: '累计触发 100 次随机事件', test: (s, ctx) => (s.eventsSeen || 0) >= 100, cat: 'ledger' },
  { id: 'policy7',    name: '七政齐备',   icon: '⚖️', desc: '同时采用 7 项周期政策', test: (s, ctx) => Object.keys(s.policies || {}).length >= 7, cat: 'policy' },
  { id: 'chapter22',  name: '归档之人',   icon: '📖', desc: '剧情推进至番外·归档（第 22 章进度）', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 22, cat: 'story' },
  { id: 'research35', name: '理论满架',   icon: '🔬', desc: '研究升级累计投入 35 级', test: (s, ctx) => Object.values(s.rpTheories || {}).reduce((a, b) => a + (b || 0), 0) >= 35, cat: 'tech' },
  { id: 'rift8',      name: '裂隙守夜',   icon: '🌀', desc: '累计封印 8 道深渊裂隙', test: (s, ctx) => (s.riftsSealed || 0) >= 8, cat: 'abyss' },
  { id: 'corrupt50',  name: '半身入渊',   icon: '🌑', desc: '矩阵腐化达到 50%', test: (s, ctx) => (s.corruption || 0) >= 50, cat: 'abyss' },
  { id: 'projects50', name: '任务熟练',   icon: '📋', desc: '累计完成 50 个任务', test: (s, ctx) => (s.projectsDone || 0) >= 50, cat: 'ledger' },
  // v3.8.0 成就扩充（86→89）：新玩法与新增章节各给一个可达目标，判定只读已持久化字段
  { id: 'orch_switch', name: '另排一班',   icon: '◈',  desc: '首次把效能编排切换为均衡以外的策略', test: (s, ctx) => !!(s.orchestration && s.orchestration.mode !== 'balanced'), cat: 'policy' },
  { id: 'orch_tide',   name: '随潮而动',   icon: '🌊', desc: '开启随潮汐排班，让策略跟着相位轮转', test: (s, ctx) => !!(s.orchestration && s.orchestration.autoTide), cat: 'policy' },
  { id: 'chapter25',   name: '排班表的人', icon: '📖', desc: '剧情推进至番外·排班表（第 25 章进度）', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 25, cat: 'story' },
  // v3.9.0 成就扩充（89→100，+12.4%）：全部只读已持久化字段，判定 O(1)
  // v3.12.8：删除「守夜人」——对应的值守编排已被用户要求移除，判定条件不复存在
  { id: 'schedule_edit',name: '自己排班',   icon: '🗓️', desc: '改写潮汐预案中任一相位的排班策略', test: (s, ctx) => !!(s.orchestration && Array.isArray(s.orchestration.schedule) && s.orchestration.schedule.some((m, i) => m !== ['output', 'balanced', 'research', 'abyss'][i])), cat: 'policy' },
  { id: 'chapter29',    name: '值守日志',   icon: '📖', desc: '剧情推进至番外·值守日志（第 29 章进度）', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 29, cat: 'story' },
  { id: 'chapter32',    name: '未命名进程', icon: '📖', desc: '剧情推进至番外·未命名进程（第 32 章进度）', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 32, cat: 'story' },
  { id: 'policy9',      name: '九政并立',   icon: '⚖️', desc: '同时采用 9 项周期政策', test: (s, ctx) => Object.keys(s.policies || {}).length >= 9, cat: 'policy' },
  { id: 'research46',   name: '满架推演',   icon: '🔬', desc: '研究升级累计投入 46 级', test: (s, ctx) => Object.values(s.rpTheories || {}).reduce((a, b) => a + (b || 0), 0) >= 46, cat: 'tech' },
  { id: 'miles11',      name: '十一阶',     icon: '🚩', desc: '累计达成 11 档产能里程碑', test: (s, ctx) => Object.keys(s.milesDone || {}).length >= 11, cat: 'ledger' },
  { id: 'event200',     name: '见惯不惊',   icon: '🎲', desc: '累计触发 200 次随机事件', test: (s, ctx) => (s.eventsSeen || 0) >= 200, cat: 'ledger' },
  { id: 'projects200',  name: '任务老手',   icon: '📋', desc: '累计完成 200 个任务', test: (s, ctx) => (s.projectsDone || 0) >= 200, cat: 'ledger' },
  { id: 'rift30',       name: '三十道缝',   icon: '🌀', desc: '累计封印 30 道深渊裂隙', test: (s, ctx) => (s.riftsSealed || 0) >= 30, cat: 'abyss' },
  // v3.10.0 成就扩充（100→115，+15%）：删除 es1k / vow 两条语义重复项，新增 17 条。
  // 全部只读已持久化字段；新玩法「相位共鸣」与新增内容各给可达目标。
  { id: 'resonance_on',    name: '听见相位',   icon: '◉', desc: '首次开启相位共鸣，让算力跟着潮汐叠加', test: (s, ctx) => !!(s.resonance && s.resonance.enabled), cat: 'policy' },
  { id: 'resonance_10',    name: '十叠回响',   icon: '◉', desc: '相位共鸣积累到 10 层', test: (s, ctx) => (s.resonance?.layers || 0) >= 10, cat: 'policy' },
  { id: 'resonance_20',    name: '满弦',       icon: '◉', desc: '相位共鸣积累到 20 层上限', test: (s, ctx) => (s.resonance?.layers || 0) >= 20, cat: 'policy' },
  { id: 'resonance_focus', name: '换一条弦',   icon: '◉', desc: '把共鸣焦点从产出改到别的管线', test: (s, ctx) => !!(s.resonance && s.resonance.focus && s.resonance.focus !== 'ep'), cat: 'policy' },
  // v3.12.8：删除「潮汐级联」——对应策略已移除；四条剩余策略由 orch_switch / orch_tide 覆盖
  { id: 'chapter35',       name: '共鸣纪年',   icon: '📖', desc: '剧情推进至番外·共鸣纪年（第 35 章进度）', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 35, cat: 'story' },
  { id: 'chapter38',       name: '仍在值班',   icon: '📖', desc: '剧情推进至番外·仍在值班（第 38 章进度）', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 38, cat: 'story' },
  { id: 'policy11',        name: '十一政同席', icon: '⚖️', desc: '同时采用 11 项周期政策', test: (s, ctx) => Object.keys(s.policies || {}).length >= 11, cat: 'policy' },
  { id: 'research55',      name: '推演满壁',   icon: '🔬', desc: '研究升级累计投入 55 级', test: (s, ctx) => Object.values(s.rpTheories || {}).reduce((a, b) => a + (b || 0), 0) >= 55, cat: 'tech' },
  { id: 'miles13',         name: '十三阶',     icon: '🚩', desc: '累计达成 13 档产能里程碑', test: (s, ctx) => Object.keys(s.milesDone || {}).length >= 13, cat: 'ledger' },
  { id: 'event300',        name: '见惯潮汐',   icon: '🎲', desc: '累计触发 300 次随机事件', test: (s, ctx) => (s.eventsSeen || 0) >= 300, cat: 'ledger' },
  { id: 'projects400',     name: '任务档案室', icon: '📋', desc: '累计完成 400 个任务', test: (s, ctx) => (s.projectsDone || 0) >= 400, cat: 'ledger' },
  { id: 'rift40',          name: '四十道缝',   icon: '🌀', desc: '累计封印 40 道深渊裂隙', test: (s, ctx) => (s.riftsSealed || 0) >= 40, cat: 'abyss' },
  { id: 'es100k',          name: '十万永恒',   icon: '💎', desc: '持有 100K ES', test: (s, ctx) => (s.es || 0) >= 1e5, cat: 'loop' },
  { id: 'dm1b',            name: '深矿之主',   icon: '🜏', desc: '持有 1B DM', test: (s, ctx) => (s.dm || 0) >= 1e9, cat: 'abyss' },
  { id: 'exped100',        name: '百次返航',   icon: '🛰️', desc: '累计完成 100 次星际探索', test: (s, ctx) => (s.expeditionsDone || 0) >= 100, cat: 'star' },
  { id: 'thread100',       name: '百线程',     icon: '🧵', desc: '同时拥有 100 条产出线程', test: (s, ctx) => (s.cultists || []).length >= 100, cat: 'base' },
  // v3.11.0 成就扩充（115→135，+17.39%）：围绕「AI 助手消耗 / 动作台账 / 新章节 / 新内容上限」。
  // 每条 test 源码互不相同（duplicateAchievementTests 逐字去重审计），且只读已持久化字段。
  // 与既有 ai_assist（购入首位助手）区分：这里判定的是「助手真的替你做完了一件事」，
  // 避免语义去重审计把两条完全相同的判定源码判为重复定义。
  { id: 'assistant1',      name: '第一次代班',   icon: '🤖', desc: '本局首次执行任一自动化动作', test: (s, ctx) => Object.values(s.ai?.actionCounts || {}).some(n => (n || 0) > 0), cat: 'ai' },
  { id: 'assistant10',     name: '十人班组',     icon: '🤖', desc: '同时拥有 10 名 AI 助手', test: (s, ctx) => (s.ai?.assistants || 0) >= 10, cat: 'ai' },
  { id: 'assistant50',     name: '五十人轮值',   icon: '🤖', desc: '同时拥有 50 名 AI 助手', test: (s, ctx) => (s.ai?.assistants || 0) >= 50, cat: 'ai' },
  { id: 'assistant_cap',   name: '补给满仓',     icon: '🤖', desc: '助手自动补给积攒至上限', test: (s, ctx) => (s.ai?.assistants || 0) >= 300, cat: 'ai' },
  { id: 'action_upgrade10',name: '代班升级十次', icon: '📋', desc: '本局自动升级执行 10 次', test: (s, ctx) => (s.ai?.actionCounts?.upgrade || 0) >= 10, cat: 'ai' },
  { id: 'action_hire10',   name: '代班招募十次', icon: '📋', desc: '本局自动招募执行 10 次', test: (s, ctx) => (s.ai?.actionCounts?.hire || 0) >= 10, cat: 'ai' },
  { id: 'action_claim10',  name: '代班领取十次', icon: '📋', desc: '本局自动领取执行 10 次', test: (s, ctx) => (s.ai?.actionCounts?.claim || 0) >= 10, cat: 'ai' },
  { id: 'action_build10',  name: '代班购建十次', icon: '📋', desc: '本局自动购建执行 10 次', test: (s, ctx) => (s.ai?.actionCounts?.build || 0) >= 10, cat: 'ai' },
  { id: 'action_tech10',   name: '代班研究十次', icon: '📋', desc: '本局自动研究执行 10 次', test: (s, ctx) => (s.ai?.actionCounts?.tech || 0) >= 10, cat: 'ai' },
  { id: 'action_total100', name: '百次代班',     icon: '📋', desc: '本局自动化动作累计 100 次', test: (s, ctx) => Object.values(s.ai?.actionCounts || {}).reduce((a, b) => a + (b || 0), 0) >= 100, cat: 'ai' },
  { id: 'action_total1000',name: '千次代班',     icon: '📋', desc: '本局自动化动作累计 1000 次', test: (s, ctx) => Object.values(s.ai?.actionCounts || {}).reduce((a, b) => a + (b || 0), 0) >= 1000, cat: 'ai' },
  { id: 'chapter39',       name: '第一次代班（章）', icon: '📖', desc: '剧情推进至番外·第一次代班', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 39, cat: 'story' },
  { id: 'chapter42',       name: '台账之章',     icon: '📖', desc: '剧情推进至番外·台账', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 42, cat: 'story' },
  { id: 'chapter46',       name: '仍在补货',     icon: '📖', desc: '剧情推进至番外·仍在补货', test: (s, ctx) => ctx.chapterProgress(s.chapter || '1') >= 46, cat: 'story' },
  { id: 'research68',      name: '推演六十八级', icon: '🔬', desc: '研究升级累计投入 68 级', test: (s, ctx) => Object.values(s.rpTheories || {}).reduce((a, b) => a + (b || 0), 0) >= 68, cat: 'tech' },
  { id: 'miles16',         name: '十六阶',       icon: '🚩', desc: '累计达成 16 档产能里程碑', test: (s, ctx) => Object.keys(s.milesDone || {}).length >= 16, cat: 'ledger' },
  { id: 'policy13',        name: '十三政同席',   icon: '⚖️', desc: '同时采用 13 项周期政策', test: (s, ctx) => Object.keys(s.policies || {}).length >= 13, cat: 'policy' },
  { id: 'event400',        name: '见惯补货',     icon: '🎲', desc: '累计触发 400 次随机事件', test: (s, ctx) => (s.eventsSeen || 0) >= 400, cat: 'ledger' },
  { id: 'projects600',     name: '任务档案库',   icon: '📋', desc: '累计完成 600 个任务', test: (s, ctx) => (s.projectsDone || 0) >= 600, cat: 'ledger' },
  { id: 'es1m',            name: '百万永恒',     icon: '💎', desc: '持有 1M ES', test: (s, ctx) => (s.es || 0) >= 1e6, cat: 'loop' },
];
