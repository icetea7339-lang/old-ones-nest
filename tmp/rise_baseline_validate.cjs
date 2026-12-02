const fs = require('fs');
const vm = require('vm');
const crypto = require('crypto');
const html = fs.readFileSync('게임/rise.html','utf8');
const blocks = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>m[1]);
let syntax = [];
for (let i=0;i<blocks.length;i++) { try { new vm.Script(blocks[i], {filename:`inline-${i}.js`}); syntax.push({i,ok:true}); } catch(e) { syntax.push({i,ok:false,error:e.message}); } }
const core = blocks.find(s=>s.includes('const LL =') && s.includes('const RISE ='));
if (!core) throw new Error('core script not found');
const ctx = vm.createContext({console, setTimeout, clearTimeout, TextEncoder, TextDecoder});
ctx.window = ctx; ctx.globalThis = ctx;
vm.runInContext(core, ctx, {timeout:30000});
const R = ctx.RISE;
if (!R) throw new Error('RISE export not initialized');
const oldIds = Object.keys(R.D.OLDS);
const runs=[];
for (const [i,old] of oldIds.entries()) {
  const seed=20261201+i*37, G=R.newGame(seed,old), starts=R.starts(old);
  const started=R.startAt(G,starts[0]); R.step(G,180);
  const save=R.save(G), loaded=R.load(save);
  const hash=crypto.createHash('sha256').update(JSON.stringify(G)).digest('hex');
  runs.push({old,seed,started,day:G.day,stage:G.stage,version:loaded&&loaded.v,roundtrip:!!loaded&&JSON.stringify(loaded)===JSON.stringify(G),hash,ended:G.stage==='end'});
}
const graph={count:R.N.length,ids:R.N.map(n=>n.id),logic:R.N.map(n=>[n.id,n.rx,n.ry]),edges:R.EDGES};
const graphHash=crypto.createHash('sha256').update(JSON.stringify(graph)).digest('hex');
console.log(JSON.stringify({syntax,nodeCount:R.N.length,oldIds,runs,graphHash,graphIds:graph.ids},null,2));
