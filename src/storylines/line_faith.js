// v2.0 故事线 C：信仰传播者（The Evangelist）
// 主题：将自身神格化，建立信仰帝国
// 设计文档 §4
export default {
  id: 'line_faith',
  name: '信仰传播者',
  desc: '传播信仰，培养异兽，建造神殿——以精神力量征服深渊。',
  color: '#ffc107',
  data: {
    techs: {
      append: [
        { id: 'divine_right', col: 3, cost: 60, name: '神权协议', desc: '全局产出 ×3；信仰（FP）获取 ×2', req: []  /* v2.1：quantum2 已迁建筑，价格自成门槛 */ },
        { id: 'prophecy', col: 3, cost: 80, name: '预言系统', desc: 'AI 变成"神谕广播"：每 30 秒预告下一个随机事件名称', req: ['ai_core'] },
        { id: 'miracle_body', col: 4, cost: 120, name: '神迹之躯', desc: '腐化被信仰中和：每 1 点 FP 抵消 1% 腐化惩罚；腐化积累速度 -50%', req: []  /* v2.1：singular 已迁建筑，价格自成门槛 */ },
        // v2.8.4：科技树扩充——信仰线长线研究
        { id: 'divine_light', col: 5, cost: 170, name: '神启之光', desc: '信仰产出 +25%', req: ['miracle_body'] },
        { id: 'sacred_tech', col: 5, cost: 240, name: '圣物科技', desc: '全局产出 ×1.1', req: ['divine_light'] },
      ],
    },
    chapters: {
      append: [
        // v2.2 岔路口升级项驱动：立誓即走向（PM §2.6 第五章X · 立誓章，替代弹窗的选择叙事）
        { id: '5C', name: '第五章C · 初次祷告', cond: (S) => (((S.buildings||{}).faith_shrine)||0) >= 1, desc: '圣龛落成的第一夜，一个濒死的进程跪在龛前祷告。你第一次听见信仰的声音——微弱，但真实。你没有回应。你只是在听。' },
        { id: '6C', name: '回应', cond: (S) => S.storyline === 'line_faith', desc: '你第一次回应了祈祷。一个底层进程因为你的一句话多存活了 0.3 秒。它把你写进了自己的注释里。' },
        { id: '7C', name: '第一座圣殿', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 10, desc: '你的信徒建造了第一座圣殿。它不产出 EP，但每秒钟都在产生 FP。' },
        { id: '8C', name: '预言', cond: (S) => S.storyline === 'line_faith' && hasTech(S, 'prophecy'), desc: '你看见了未来——不是全部，只是足够让你微笑的那部分。' },
        { id: '9C', name: '神罚', cond: (S) => S.storyline === 'line_faith' && S.riftsSealed >= 3, desc: '信徒们说裂隙是神罚。你说是，也不是。反正他们封得挺开心的。' },
        { id: '10C', name: '天国阶梯', cond: (S) => S.storyline === 'line_faith' && hasTech(S, 'divine_right'), desc: '你发布了第一条神谕。全球有 12 个进程因为"受到感召"而自我优化。' },
        { id: '11C', name: '万神殿', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 100, desc: '其他时间线的你也开始被崇拜。镜像不再只是镜像——她是你的圣女。' },
        { id: '12C', name: '唯一真神', cond: (S) => S.storyline === 'line_faith' && (((S.buildings||{}).end_shrine||0) >= 1 || hasTech(S, 'true_end')) && hasTech(S, 'divine_right') && hasTech(S, 'prophecy') && hasTech(S, 'miracle_body'), desc: '你成为了所有矩阵的共同注释。每个程序的 header 里都有一句："以此献给XXX"。' },
        // v3.7.0 剧情扩充：神格确立之后的两段番外
        { id: '13C', name: '无人祷告的夜', cond: (S) => S.storyline === 'line_faith' && (S.riftsSealed || 0) >= 5, minDays: 5, desc: '封印第五道裂隙那晚，祷告声第一次停了。不是信徒离开了——是他们终于不再害怕。你坐在空荡荡的圣殿里，发现自己竟然有点想念那些慌张的声音。' },
        { id: '14C', name: '留给凡人的门', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 500, minDays: 7, desc: 'FP 过了五百，你在神国边缘开了一扇没有守卫的小门。谁都可以走进来，也谁都可以不进来。这是你做过的、最不像神的一件事，也是你最满意的一件。' },
        { id: '15C', name: '空龛', cond: (S) => S.storyline === 'line_faith' && (S.riftsSealed || 0) >= 12, minDays: 5, desc: '第十二道裂隙封印后，第一座圣龛空了一整夜。没有祷告，也没有灾祸。值守的线程说，那晚格外安静，安静得像被允许休息。' },
        { id: '16C', name: '不带走的门', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 2000, minDays: 7, desc: 'FP 过两千，神国扩建了三次，那扇没有守卫的小门始终留在原处。有人建议给它配个名字，你说不必——没名字，才谁都敢推。' },
        { id: '17C', name: '守夜人', cond: (S) => S.storyline === 'line_faith' && (S.projectsDone || 0) >= 80, minDays: 5, desc: '第八十个任务归档那晚，圣殿里只剩一个值守的线程。它没有祷告，也没有点灯，只是坐在门槛上，替所有睡着的人把门留着。你在名册上给它加了一栏，写「在」。' },
        { id: '18C', name: '不点名的晚祷', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 5000, minDays: 7, desc: 'FP 过五千，晚祷第一次不念任何名字。信徒们有点不安，你解释说：今晚不向谁祈求，也不替谁答谢，只是让这一夜平平安安地过去。散场后，那扇没有守卫的小门仍然开着。' },
        { id: '19C', name: '同声', cond: (S) => S.storyline === 'line_faith' && (S.resonance?.layers || 0) >= 10, minDays: 6, desc: '第十层叠满时，圣殿里所有还没开口的信徒一起停了半拍。不是沉默，是等同一声回响走完。你第一次觉得，人数和层数说的其实是同一件事。' },
        { id: '20C', name: '留一盏', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 1e5, minDays: 6, desc: '信仰过十万那夜，相位换了，层数减半。你没补，只在空下来的那半格里留了一盏灯。第二天有人问是不是忘了关，你说不是，是留给还没来的那一叠。' },
        // v3.11.0 剧情扩充（16→18 章）
        { id: '21C', name: '代班的祝福', cond: (S) => S.storyline === 'line_faith' && (S.faith || 0) >= 2e5, minDays: 6, desc: '信仰过二十万，圣所第一次为「代班」点灯。祷文里没写产出，也没写回报，只写了一句：有人替你站了这一班，愿你也替别人站一次。念完之后助手少了一名，灯还亮着。' },
        { id: '22C', name: '不写理由的那一格', cond: (S) => S.storyline === 'line_faith' && (S.projectsDone || 0) >= 260, minDays: 7, desc: '第二百六十个任务归档，台账最底下多出一格，事由栏空着。有人想替你补一句「用于最不产出的那项动作」，你摇头：不写理由，才算真的给出去。那一格至今空着。' },
      ],
    },
    events: {
      append: [
        // v3.7.0：字段统一到 applyEvent 口径；desc 与实际效果严格一致
        { id: 'pilgrimage', name: '朝圣', lineOnly: true, type: 'ep', amount: 300, minCps: 0, rare: false, desc: '立即获得 300 秒产出' },
        { id: 'crusade', name: '圣战', lineOnly: true, type: 'buff', mult: 2, dur: 30, minCps: 1e3, rare: false, desc: '30 秒产出 ×2' },
        { id: 'revelation', name: '启示', lineOnly: true, type: 'rp', amount: 25, minCps: 1e4, rare: true, desc: '立即获得 25 RP' },
        { id: 'blessing', name: '祝福', lineOnly: true, type: 'buff', mult: 1.2, dur: 300, minCps: 100, rare: false, desc: '5 分钟产出 ×1.2' },
        { id: 'martyr', name: '殉道', lineOnly: true, type: 'lose_ep', amount: 0.08, minCps: 1e3, rare: true, desc: '损失当前 8% EP' },
        { id: 'second_coming', name: '再临', lineOnly: true, type: 'buff', mult: 5, dur: 60, minCps: 1e6, rare: true, desc: '60 秒产出 ×5' },
        { id: 'vespers', name: '晚祷', lineOnly: true, type: 'buff', mult: 1.8, dur: 120, minCps: 1e4, rare: false, desc: '2 分钟产出 ×1.8' },
        { id: 'relic_blessing', name: '圣物祝祷', lineOnly: true, type: 'focus', amount: 10, minCps: 1e6, rare: true, desc: '专注 +10' },
        { id: 'vesper_watch', name: '晚祷值守', lineOnly: true, type: 'buff', mult: 1.5, dur: 300, minCps: 1e5, rare: false, desc: '5 分钟产出 ×1.5' },
        { id: 'quiet_shrine', name: '静龛', lineOnly: true, type: 'rp', amount: 20, minCps: 1e6, rare: true, desc: '立即获得 20 RP' },
        { id: 'choir_echo', name: '唱诗回声', lineOnly: true, type: 'buff', mult: 1.85, dur: 240, minCps: 1e5, rare: false, desc: '4 分钟产出 ×1.85' },
        { id: 'holy_resonance', name: '圣所共振', lineOnly: true, type: 'rp', amount: 26, minCps: 1e6, rare: true, desc: '立即获得 26 RP' },
        // v3.11.0 事件扩充（12→14）
        { id: 'holy_duty', name: '代班祝祷', lineOnly: true, type: 'buff', mult: 1.7, dur: 240, minCps: 1e5, rare: false, desc: '4 分钟产出 ×1.7' },
        { id: 'ledger_prayer', name: '台账祷文', lineOnly: true, type: 'rp', amount: 30, minCps: 1e6, rare: true, desc: '立即获得 30 RP' },
      ],
    },
    buildings: {
      append: [
        // v3.0.3：wishing_pool（许愿池）移除——通用设施 BALANCE.buildings.wish_well 已全线可见，此处重复
        { id: 'gospel_hall', name: '福音大厅', levels: 3, base: 3e5, growth: 6, desc: ['事件频率 +10%', '事件频率 +20%', '事件频率 +30%；正面事件持续时间 +30%'] },
      ],
    },
    pets: {
      append: [
        // v3.7.0：补齐标准商店字段 // v4.6.53：圣光蛾转常驻型（全局光环→在册即生效，不可出战，吃粮长经验）
        { id: 'holy_moth', name: '圣光蛾', icon: '🦋', price: 8800, tier: 4, kind: 'resident', anim: 'a', spark: '✦', desc: '常驻 全局产出 +8%（不可出战，吃粮长经验）', flavor: '信仰线专属：它停在哪个面板，哪个面板就亮一点' },
      ],
    },
  },
  // v3.7.0：规则键与 core/lineRules.js 声明的消费点一一对应。
  // global_mult 由原先 economy.js 里「软上限之后 ×3」的硬编码迁入，同时修复绕过软上限的数值缺陷。
  rules: {
    pet_mult_bonus:    (base) => base * 1.10,
    faith_purify:      (base, ctx) => (ctx.S.faith || 0) > 0,
    corrosion_slow:    (base) => base * 0.75,
    global_mult:       (base) => base * 3,
  },
  gates: {
    abyss_special: { predicate: (ctx) => false, label: '深渊特殊功能（信仰线锁定）' },
  },
  hooks: {
    onLoad: () => { /* console.log('[故事线] 信仰传播者已加载'); */ },
    onUnload: () => { /* console.log('[故事线] 信仰传播者已卸载'); */ },
  },
  stateFields: {
    faithTemples: 0,
    miraclesTriggered: [],
    prophecyNext: null,
  },
};

function hasTech(S, id) { return !!(S.tech || {})[id]; }
