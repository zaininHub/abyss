// 六玩法声明（5.3 资源模型的单一真源）
// 约定：
//   1) 一个玩法只有一个「主资源」，玩法边界（首次/再入场）用 EP/RP；
//   2) 子货币必须声明 parent（主资源），只在玩法内流通；
//   3) shell='permanent' 的玩法（深渊）不参与章节 featured 轮转。
// 这里只放静态声明与纯查询，不 import 任何模块层，避免循环依赖。

export const GAMEPLAY_IDS = Object.freeze(['abyss', 'pets', 'religion', 'star', 'mirror', 'delve']);

export const GAMEPLAYS = Object.freeze([
  {
    id: 'abyss', name: '深渊', chapter: 1, shell: 'permanent',
    primary: 'dm', subs: ['ember'],
    retain: ['riftsSealed', 'riftLevelTech', 'riftUpgrades', 'relics', 'purificationNodes'],
    reset: ['dm', 'ember'],
    entry: null, // 常驻玩法：无再入场门槛
  },
  {
    id: 'pets', name: '异兽', chapter: 2, shell: 'standard',
    primary: 'pt', subs: ['petFood', 'petSnack'],
    retain: ['pets', 'fusesDone', 'petSilo', '_petBuys', 'petSnackSpecial'],
    reset: ['pt', 'petFood', 'petSnack'],
    entry: { needRunEarnedRatio: 0.5, cost: ['ep', 'rp'] },
  },
  {
    id: 'religion', name: '宗教', chapter: 3, shell: 'standard',
    primary: 'faith', subs: ['devotion', 'transcend'],
    retain: ['religion', 'secretSanctums', 'faithTemples', 'miraclesTriggered'],
    reset: ['faith', 'devotion', 'transcend'],
    entry: { needRunEarnedRatio: 0.5, cost: ['ep', 'rp'] },
  },
  {
    id: 'star', name: '星际', chapter: 4, shell: 'standard',
    primary: 'starCps', subs: ['starCore', 'stardust', 'exo', 'voidcrystal', 'credits', 'kyber', 'troops'],
    retain: ['starchart', 'galactic', 'expeditionsDone', 'galaxyDone', 'colonies', 'jumpUses', 'relativity'],
    reset: ['starCps', 'starRes', 'starCore', 'credits', 'kyber', 'fuelMode'],
    entry: { needRunEarnedRatio: 0.5, cost: ['ep', 'rp'] },
  },
  {
    id: 'mirror', name: '镜像', chapter: 7, shell: 'standard',
    primary: 'merit', subs: [],
    retain: ['mirror', 'mirrorRun'],
    reset: ['merit'],
    entry: { needRunEarnedRatio: 0.5, cost: ['ep', 'rp'] },
  },
  {
    id: 'delve', name: '深潜', chapter: 11, shell: 'standard',
    primary: 'vs', subs: [],
    retain: ['delve'],
    reset: ['vs'],
    entry: { needRunEarnedRatio: 0.5, cost: ['ep', 'rp'] },
  },
]);

export const GAMEPLAY_BY_ID = Object.freeze(
  Object.fromEntries(GAMEPLAYS.map(g => [g.id, g])),
);

export function gameplayOfResource(resourceId) {
  for (const g of GAMEPLAYS) {
    if (g.primary === resourceId) return g.id;
    if (g.subs.includes(resourceId)) return g.id;
  }
  return null;
}

export function primaryOf(gameplayId) {
  return GAMEPLAY_BY_ID[gameplayId]?.primary || null;
}

export function subResourcesOf(gameplayId) {
  return GAMEPLAY_BY_ID[gameplayId]?.subs || [];
}

/** featured 轮转只允许非 permanent 玩法；深渊由章节表的教学章例外处理。 */
export function featuredCandidates() {
  return GAMEPLAYS.filter(g => g.shell !== 'permanent').map(g => g.id);
}
