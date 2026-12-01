// Probe: load the user's save, run real flows, compare shown drain vs actual ledger settlement.
import { readFileSync } from 'node:fs';

const raw = readFileSync('/Users/zain/Downloads/abyss_save_snap_1796094631085_nnier.json', 'utf8');
const save = JSON.parse(raw);

global.document = { getElementById: () => null, createElement: () => ({ style: {}, classList: { add() {}, remove() {} } }), body: { classList: { add() {}, remove() {} } }, addEventListener() {} };
global.window = { addEventListener() {} };
global.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
global.performance = { now: () => Date.now() };
global.requestAnimationFrame = () => 0;

const { S, defaultState } = await import('../../src/state.js');
const eco = await import('../../src/modules/economy.js');
const flowsMod = await import('../../src/systems/resourceFlows.js');
const engine = await import('../../src/core/flowEngine.js');
const { runFlows, FLOW_PHASES } = engine;

// load save into S
Object.assign(S, defaultState(), save);
if (typeof globalThis.__runUpgrades === 'function') globalThis.__runUpgrades(S);

console.log('== loaded ==');
console.log('chapter', S.chapter, 'ep', Math.round(S.ep), 'rp', Math.round(S.rp), '/', eco.rpCap(S), 'pt', Math.round(S.pt), '/', eco.ptCap(S), 'dm', Math.round(S.dm), '/', eco.dmCap(S));
console.log('epCap', eco.epStorageCap(S).toLocaleString());

const cps = eco.computeCps(S);
const drain = eco.totalDrainPerSec(S);
console.log('\n== tooltip口径 ==');
console.log('computeCps (产出/s) =', cps.toFixed(1));
console.log('totalDrainPerSec (消耗/s) =', drain.toFixed(1));
console.log('drainBreakdown:');
for (const line of eco.drainBreakdown(S)) console.log('  ', line);

// Now run real flows for a few frames
console.log('\n== 真实帧推演 ==');
const ctx = { S, dt: 1, log: null, toast: null, dirty: {}, render: () => {}, tentacleTap: () => {} };
// find flow phases
const phases = FLOW_PHASES || {};
console.log('phases:', JSON.stringify(Object.keys(phases)));
for (let f = 0; f < 10; f++) {
  engine.ledgerFlush && engine.ledgerFlush();
  const before = S.ep;
  // run all phases in order
  for (const k of Object.keys(phases)) {
    try { runFlows({ ...ctx, dt: 1 }, phases[k]); } catch (e) { console.log('flow err', k, e.message); }
  }
  flowsMod.settleResources(S, 1);
  const net = S.ep - before;
  if (f < 5) console.log(`frame ${f}: ep ${Math.round(before)} -> ${Math.round(S.ep)}  net=${net >= 0 ? '+' : ''}${net.toFixed(1)}`);
}
console.log('\n10 帧后 ep =', Math.round(S.ep));
console.log('S.rp =', Math.round(S.rp), 'S.pt =', Math.round(S.pt), 'S.dm =', Math.round(S.dm));
