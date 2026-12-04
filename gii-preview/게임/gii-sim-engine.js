(function (root, map, ai) {
  'use strict';

  const version = 1;
  const rulesVersion = 2;
  const maxPeople = 8;
  const historyLimit = 100;
  const memoriesLimit = 18;
  const needs = ['hunger', 'thirst', 'tired'];
  const accounts = ['initial', 'inflow', 'regrown', 'crops', 'gifts', 'consumed', 'built', 'outflow'];
  const events = ['in', 'route', 'gather', 'eat', 'drink', 'sleep', 'build', 'built', 'settle',
    'plant', 'ripe', 'harvest', 'deposit', 'withdraw', 'miracle', 'observe', 'use', 'out', 'blocked', 'abandon', 'talk', 'help', 'dispute'];
  const powers = {
    rustle: { cost: 1 },
    warmth: { cost: 2, form: 'stone' },
    fruit: { cost: 2, form: 'pine' },
    jar: { cost: 2, form: 'jar' },
  };
  const personalPower = { stone: 'warmth', pine: 'fruit', jar: 'jar' };
  const eventActions = [...Object.keys(ai.duties), ...Object.keys(powers), 'host'];
  const clamp = (number) => Math.min(100, Math.max(0, number));
  const dayTime = (tick) => {
    const minutes = (tick * 10 + 360) % 1440;
    return { day: Math.floor((tick + 36) / 144) + 1, hour: Math.floor(minutes / 60), minute: minutes % 60 };
  };

  function sumStock(state) {
    const result = map.stock();
    for (const tile of state.world.tiles) {
      for (const key of map.keys) result[key] += tile.resources[key];
      result.water += tile.cache;
    }
    for (const npc of state.npcs) for (const key of map.keys) result[key] += npc.bag[key];
    for (const item of state.structures) for (const key of map.keys) result[key] += item.stock[key];
    return result;
  }

  function audit(state) {
    const actual = sumStock(state);
    const expected = map.stock();
    for (const key of map.keys) {
      for (const account of accounts) {
        const sign = ['consumed', 'built', 'outflow'].includes(account) ? -1 : 1;
        expected[key] += sign * state.resources[account][key];
      }
    }
    return { actual, expected };
  }

  function newWorld(seed) {
    const { world, form, rng } = map.create(seed);
    const state = {
      version, rulesVersion, seed, rng, tick: 0, revision: 1, world,
      npcs: [], structures: [], social: [], resources: Object.fromEntries(accounts.map((account) => [account, map.stock()])),
      player: { form, energy: 5, cooldowns: { rustle: 0, [personalPower[form]]: 0 }, glimmerUntil: 0 },
      pending: null, nextVisitor: 0, nextPerson: 1, nextEvent: 1, history: [],
    };
    state.resources.initial = sumStock(state);
    state.nextVisitor = 3 + map.random(state, 6);
    return state;
  }

  function log(state, type, fields = {}) {
    const entry = { id: state.nextEvent++, tick: state.tick, type, ...fields };
    state.history.push(entry);
    if (state.history.length > historyLimit) state.history.shift();
    return entry.id;
  }

  function remember(state, npc, action, kind, target, outcome) {
    const event = log(state, kind === 'used' ? 'use' : 'observe', { actor: npc.id, name: npc.name, action, at: target, amount: outcome });
    npc.memories.push({ event, actor: npc.id, action, tick: state.tick, kind, target, outcome });
    if (npc.memories.length > memoriesLimit) npc.memories.shift();
  }

  function regen(state) {
    for (const tile of state.world.tiles) {
      const cap = map.capacity[tile.terrain];
      for (const [key, interval, rate] of [['food', 18, 1], ['wood', 26, 1], ['water', 4, 2]]) {
        if (!cap[key] || (state.tick + tile.id) % interval) continue;
        const natural = tile.resources[key] - (key === 'food' ? tile.giftFood : 0);
        const amount = Math.min(rate, cap[key] - natural);
        tile.resources[key] += amount;
        state.resources.regrown[key] += amount;
      }
    }
    for (const item of state.structures) {
      if (item.stage === 'growing' && item.ready <= state.tick) {
        item.stage = 'ripe';
        item.ready = null;
        log(state, 'ripe', { at: item.tile, action: 'field' });
      }
    }
    if (state.tick % 4 === 0) state.player.energy = Math.min(10, state.player.energy + 1);
  }

  function arrivals(state) {
    if (state.tick < state.nextVisitor) return;
    if (state.npcs.length >= maxPeople) {
      state.nextVisitor = state.tick + 12;
      return;
    }
    const { world } = state;
    const area = map.search(world, world.entry, 5).order;
    const local = area.map((id) => world.tiles[id].terrain);
    const roles = ['wanderer',
      ...(local.includes('forest') ? ['woodcutter', 'herbalist'] : []),
      ...(local.includes('fertile') ? ['farmer', 'farmer'] : []),
    ];
    const names = ['이삭', '다온', '삼덕', '복례', '옥분', '두식', '달수', '보름', '연실', '만호', '순이', '분이', '길상', '수복'];
    const pick = (options) => options[map.random(state, options.length)];
    const id = state.nextPerson++;
    const trait = pick(ai.traits);
    const purpose = pick(ai.purposes);
    const npc = {
      id, name: pick(names), age: 20 + map.random(state, 44), role: pick(roles),
      traits: [trait, pick(ai.traits.filter((item) => item !== trait))], purpose,
      willing: id <= 2 || map.random(state, 100) < (purpose === 'settle' ? 72 : 32),
      arrived: state.tick, limit: 42 + map.random(state, 22), tile: world.entry,
      settled: false, home: null, task: null, reason: null, distress: 0,
      needs: { hunger: 12 + map.random(state, 12), thirst: 14 + map.random(state, 14), tired: 7 + map.random(state, 13) },
      bag: { food: 2, water: 2, wood: 0 }, memories: [], last: null,
    };
    if (npc.willing) npc.limit += 85;
    if (npc.traits.includes('wary') && !npc.willing) npc.limit -= 5;
    state.npcs.push(npc);
    for (const key of map.keys) state.resources.inflow[key] += npc.bag[key];
    log(state, 'in', { actor: id, name: npc.name, at: world.entry, purpose });
    state.nextVisitor = state.tick + 12 + map.random(state, 13);
  }

  function updateNeeds(npc) {
    npc.needs.hunger = clamp(npc.needs.hunger + 1);
    npc.needs.thirst = clamp(npc.needs.thirst + 2);
    npc.needs.tired = clamp(npc.needs.tired + 1);
    npc.distress = npc.needs.hunger >= 98 || npc.needs.thirst >= 98 ? npc.distress + 1 : 0;
  }

  const nearby = (state) => state.npcs.filter((npc) => map.adjacent(state.world.host, npc.tile));
  function offer(state, action, queued = false) {
    const power = powers[action];
    if (!power || (power.form && power.form !== state.player.form)) return 'unavailable';
    if (state.pending && !queued) return 'pending';
    if (state.tick < state.player.cooldowns[action]) return 'cooldown';
    if (state.player.energy < power.cost) return 'energy';
    const host = state.world.tiles[state.world.host];
    if (action === 'warmth' && !nearby(state).some((npc) => npc.needs.tired > 0)) return 'target';
    if ((action === 'fruit' && host.giftFood >= 4) ||
        (action === 'jar' && host.cache >= 6)) return 'capacity';
    return null;
  }

  function queue(state, action) {
    if (offer(state, action)) return false;
    state.pending = { action, tick: state.tick };
    state.revision++;
    return true;
  }

  function miracle(state) {
    const command = state.pending;
    if (!command) return false;
    state.pending = null;
    const { action } = command;
    const host = state.world.tiles[state.world.host];
    if (offer(state, action, true)) {
      log(state, 'blocked', { action, at: host.id });
      return true;
    }
    state.player.energy -= powers[action].cost;
    state.player.cooldowns[action] = state.tick + 6;
    if (action === 'rustle') {
      state.player.glimmerUntil = state.tick + 2;
      log(state, 'miracle', { action, at: host.id, amount: nearby(state).length });
      for (const npc of nearby(state)) remember(state, npc, action, 'observed', host.id, 1);
    } else if (action === 'warmth') {
      const targets = nearby(state).filter((npc) => npc.needs.tired > 0);
      log(state, 'miracle', { action, at: host.id, amount: targets.length });
      for (const npc of targets) {
        const relief = Math.min(20, npc.needs.tired);
        npc.needs.tired -= relief;
        remember(state, npc, action, 'used', host.id, relief);
      }
    } else {
      const key = action === 'fruit' ? 'food' : 'water';
      const amount = action === 'fruit' ? Math.min(2, 4 - host.giftFood) :
        Math.min(2, 6 - host.cache);
      if (action === 'fruit') {
        host.resources.food += amount;
        host.giftFood += amount;
      } else host.cache += amount;
      state.resources.gifts[key] += amount;
      log(state, 'miracle', { action, at: host.id, resource: key, amount });
    }
    return true;
  }

  function residentLog(state, npc, type, fields = {}) {
    log(state, type, { actor: npc.id, name: npc.name, at: npc.tile, ...fields });
  }

  function acquire(state, npc, job) {
    const tile = state.world.tiles[job.target];
    const source = job.kind === 'draw' ? state.world.tiles[job.source] : tile;
    const key = job.resource;
    const cache = job.kind === 'draw' && source.id === tile.id;
    if (job.kind === 'draw' && !cache && (!map.neighbors[tile.id].includes(source.id) || source.terrain !== 'river')) return;
    const supply = cache ? source.cache : source.resources[key];
    const amount = Math.min(supply, ai.bagMax[key] - npc.bag[key], job.kind === 'draw' || npc.traits.includes('diligent') || npc.role === 'woodcutter' && key === 'wood' ? 2 : 1);
    if (!amount) return;
    if (cache) {
      source.cache -= amount;
      remember(state, npc, 'jar', 'used', source.id, amount);
    } else {
      source.resources[key] -= amount;
      if (key === 'food' && source.giftFood) {
        const used = Math.min(amount, source.giftFood);
        source.giftFood -= used;
        remember(state, npc, 'fruit', 'used', source.id, used);
      }
    }
    npc.bag[key] += amount;
    residentLog(state, npc, 'gather', { resource: key, amount });
  }

  function consume(state, npc, water) {
    const key = water ? 'water' : 'food';
    if (!npc.bag[key]) return;
    npc.bag[key]--;
    state.resources.consumed[key]++;
    const need = water ? 'thirst' : 'hunger';
    npc.needs[need] = clamp(npc.needs[need] - (water ? 60 : 50));
    residentLog(state, npc, water ? 'drink' : 'eat', { resource: key, amount: 1 });
  }

  function build(state, npc, job) {
    let item = ai.building(state, job.target);
    const starting = !item;
    if (!item) {
      const { world } = state;
      if (npc.tile === world.host || npc.tile === world.entry || npc.tile === ai.plaza(state) || !map.farmland(world.tiles[npc.tile]) ||
          npc.bag.wood < ai.costs[job.kind] ||
          (job.kind === 'store' && (state.structures.some((x) => x.kind === 'store') || state.npcs.filter((x) => x.settled).length < 2)) ||
          (job.kind === 'field' && state.structures.filter((x) => x.kind === 'field').length >= 2)) return false;
      npc.bag.wood -= ai.costs[job.kind];
      state.resources.built.wood += ai.costs[job.kind];
      item = { tile: npc.tile, kind: job.kind, builder: npc.id, owner: null, left: ai.work[job.kind],
        stage: null, ready: null, stock: map.stock() };
      state.structures.push(item);
      residentLog(state, npc, 'build', { action: item.kind, resource: 'wood', amount: ai.costs[item.kind] });
    }
    if (item.builder !== npc.id || !item.left || item.kind !== job.kind) return false;
    item.left--;
    if (item.left > 0) return starting;
    residentLog(state, npc, 'built', { action: item.kind });
    if (item.kind === 'hut') {
      item.owner = npc.id;
      npc.settled = true;
      npc.home = item.tile;
      residentLog(state, npc, 'settle', { action: item.kind });
    } else if (item.kind === 'field') item.stage = 'bare';
    return true;
  }

  function farm(state, npc, harvest) {
    const field = ai.building(state, npc.tile);
    if (!field || field.kind !== 'field' || field.left) return;
    if (harvest && field.stage === 'ripe' && npc.bag.food <= ai.bagMax.food - 4) {
      field.stage = 'bare';
      npc.bag.food += 4;
      state.resources.crops.food += 4;
      residentLog(state, npc, 'harvest', { action: 'field', resource: 'food', amount: 4 });
    } else if (!harvest && field.stage === 'bare') {
      field.stage = 'growing';
      field.ready = state.tick + 12;
      residentLog(state, npc, 'plant', { action: 'field' });
    }
  }

  function transfer(state, npc, job) {
    const item = ai.warehouse(state);
    if (!item || item.tile !== npc.tile) return;
    const key = job.resource;
    const deposit = job.kind === 'deposit';
    const amount = Math.min(2, deposit ? npc.bag[key] : item.stock[key],
      deposit ? ai.storeMax - item.stock[key] : ai.bagMax[key] - npc.bag[key]);
    if (!amount) return;
    npc.bag[key] += deposit ? -amount : amount;
    item.stock[key] += deposit ? amount : -amount;
    residentLog(state, npc, job.kind, { resource: key, amount });
  }

  function depart(state, npc, reason) {
    for (const key of map.keys) state.resources.outflow[key] += npc.bag[key];
    for (const item of state.structures.filter((entry) => entry.builder === npc.id && entry.left)) {
      residentLog(state, npc, 'abandon', { at: item.tile, action: item.kind });
    }
    state.structures = state.structures.filter((entry) => entry.builder !== npc.id || !entry.left);
    for (const item of state.structures) {
      if (item.owner === npc.id) item.owner = null;
      if (item.builder === npc.id) item.builder = null;
    }
    residentLog(state, npc, 'out', { reason, stock: { ...npc.bag } });
    state.npcs = state.npcs.filter((person) => person !== npc);
  }

  function action(state, npc, paths) {
    let job = ai.decide(state, npc, paths);
    if (paths.distance[job.target] < 0) job = ai.task('wait', npc.tile, 'noRoute');
    if (job.reason !== npc.reason || (job.kind !== 'wait' && npc.task && job.target !== npc.task.target)) {
      npc.reason = job.reason;
      residentLog(state, npc, 'route', { action: job.kind, reason: job.reason, target: job.target });
    }
    npc.task = job;
    const from = npc.tile;
    if (job.target !== from) {
      npc.tile = map.nextStep(paths, from, job.target);
      npc.last = { tick: state.tick, kind: 'move', from, to: npc.tile, action: job.kind };
      return false;
    }
    npc.last = { tick: state.tick, kind: 'work', from, to: from, action: job.kind };
    if (job.kind === 'rest') {
      if (job.left === ai.duties.rest) residentLog(state, npc, 'sleep', { action: 'rest', reason: job.reason });
      npc.needs.tired = clamp(npc.needs.tired - (npc.home === from ? 21 : 14));
    }
    // Quiet downtime has a real, modest fatigue benefit. It cannot feed or
    // hydrate a resident, and it does not change resource accounting.
    if (job.kind === 'wait' && npc.settled &&
        (npc.tile === npc.home || npc.tile === ai.plaza(state))) {
      npc.needs.tired = clamp(npc.needs.tired - 3);
    }
    if (--job.left > 0) return false;
    npc.task = null;
    switch (job.kind) {
      case 'forage': case 'wood': case 'draw': acquire(state, npc, job); break;
      case 'meal': case 'drink': consume(state, npc, job.kind === 'drink'); break;
      case 'hut': case 'field': case 'store': return build(state, npc, job);
      case 'sow': case 'reap': farm(state, npc, job.kind === 'reap'); break;
      case 'deposit': case 'withdraw': transfer(state, npc, job); break;
      case 'observe': remember(state, npc, 'host', 'observed', state.world.host, 1); break;
      case 'leave': depart(state, npc, job.reason); break;
    }
    return false;
  }

  // A pair can interact at most once per six ticks. No interactions in transit.
  // Transfers move real stock, so total resource accounting stays unchanged.
  function socialStep(state) {
    const active = new Set(state.npcs.map(n => n.id));
    state.social = state.social.filter(r => active.has(r.a) && active.has(r.b));
    let changed = false;
    const used = new Set();
    for (let i = 0; i < state.npcs.length; i++) {
      const a = state.npcs[i];
      for (let j = i + 1; j < state.npcs.length; j++) {
        const b = state.npcs[j];
        if (used.has(a.id) || used.has(b.id) || a.tile !== b.tile ||
            a.last?.tick !== state.tick || b.last?.tick !== state.tick ||
            a.last.kind !== 'work' || b.last.kind !== 'work' ||
            [a,b].some(n => ['rest','leave'].includes(n.last.action))) continue;
        let r = state.social.find(r => r.a === a.id && r.b === b.id);
        if (r && state.tick - r.last < 6) continue;
        const pa = ai.profile(state,a), pb = ai.profile(state,b);
        const bond = r?.bond ?? 0;
        let kind = null, actor = a, peer = b, resource = null;
        // A hungry/thirsty neighbour with no supplies can receive real help.
        for (const [giver,receiver,p] of [[a,b,pa],[b,a,pb]]) {
          if (giver.needs.hunger >= 65 || giver.needs.thirst >= 65 ||
              p.sociability + bond < 40) continue;
          resource = ['water','food'].find(k => receiver.bag[k] === 0 &&
            receiver.needs[k === 'water' ? 'thirst' : 'hunger'] >= 45 &&
            giver.bag[k] >= (p.caution >= 65 ? 4 : 3));
          if (resource) { actor=giver;peer=receiver;kind='help';break; }
        }
        if (!kind && a.last.action === b.last.action &&
            ['wood','forage'].includes(a.last.action)) {
          const key = a.last.action === 'wood' ? 'wood' : 'food';
          const scarcity = state.world.tiles[a.tile].resources[key] <= 1;
          if (scarcity && (pa.caution + pb.caution >= 125 || bond < -10)) kind='dispute';
        }
        if (!kind && a.last.action === 'wait' && b.last.action === 'wait' &&
            pa.sociability + pb.sociability + bond >= 75 &&
            Math.max(a.needs.hunger,a.needs.thirst,b.needs.hunger,b.needs.thirst) < 70) kind='talk';
        if (!kind) continue;
        if (!r) {
          r={a:a.id,b:b.id,bond:0,meetings:0,help:0,conflicts:0,last:state.tick,kind};
          state.social.push(r);
        }
        r.last=state.tick;r.kind=kind;r.meetings++;
        if (kind === 'help') {
          actor.bag[resource]--;peer.bag[resource]++;
          r.help++;r.bond=Math.min(100,r.bond+12);
        } else if (kind === 'dispute') {
          r.conflicts++;r.bond=Math.max(-100,r.bond-8);
        } else r.bond=Math.min(100,r.bond+3+(pa.sociability+pb.sociability>=130?1:0));
        log(state,kind,{actor:actor.id,name:actor.name,peer:peer.id,peerName:peer.name,at:actor.tile,
          ...(kind==='help'?{resource,amount:1}:{})});
        used.add(a.id);used.add(b.id);changed=true;
      }
    }
    state.social.sort((a,b)=>a.a-b.a||a.b-b.b);
    return changed;
  }

  function step(state) {
    state.tick++;
    state.revision++;
    regen(state);
    arrivals(state);
    for (const npc of state.npcs) updateNeeds(npc);
    let checkpoint = miracle(state);
    for (const npc of state.npcs) {
      if (action(state, npc, map.search(state.world, npc.tile))) checkpoint = true;
    }
    if (socialStep(state)) checkpoint = true;
    return checkpoint;
  }

  const api = { version, rulesVersion, maxPeople, historyLimit, memoriesLimit, needs, accounts, events, eventActions,
    powers, personalPower, dayTime, newWorld, sumStock, audit, nearby, offer, queue, step, socialStep };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiiSim = api;
})(globalThis,
  typeof module === 'object' && module.exports ? require('./gii-sim-world.js') : globalThis.GiiSimWorld,
  typeof module === 'object' && module.exports ? require('./gii-sim-ai.js') : globalThis.GiiSimAI);
