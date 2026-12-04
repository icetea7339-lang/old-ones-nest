(function (root, map) {
  'use strict';

  const duties = {
    rest: 3, forage: 2, wood: 2, draw: 1, meal: 1, drink: 1, sow: 2, reap: 1,
    hut: 1, field: 1, store: 1, deposit: 1, withdraw: 1, observe: 1, wait: 1, leave: 1,
  };
  const reasons = ['thirst', 'hunger', 'tired', 'night', 'site', 'shelter', 'field', 'sow', 'reap', 'store',
    'share', 'purposeWater', 'purposeGather', 'stock', 'curious', 'visitEnd', 'shortage', 'noRoute', 'wait'];
  const costs = { hut: 4, field: 2, store: 6 };
  const work = { hut: 4, field: 4, store: 6 };
  const bagMax = { food: 16, water: 8, wood: 16 };
  const storeMax = 40;
  const traits = ['curious', 'careful', 'diligent', 'wary'];
  const roles = ['woodcutter', 'herbalist', 'farmer', 'wanderer'];
  const purposes = ['water', 'gather', 'settle'];
  const has = (npc, trait) => npc.traits.includes(trait);
  const building = (state, tile) => state.structures.find((item) => item.tile === tile);
  const warehouse = (state) => state.structures.find((item) => item.kind === 'store' && item.left === 0);
  const night = (tick) => (tick + 36) % 144 >= 120 || (tick + 36) % 144 < 36;
  const task = (kind, target, reason, source = null, resource = null, left = duties[kind]) =>
    ({ kind, target, reason, source, resource, left });

  // Personality is a stable view of the resident's identity and existing traits.
  // Never consume the simulation RNG for a derived attribute.
  function personalRoll(seed, id, axis) {
    let n = (seed ^ Math.imul(id + 1, 0x9e3779b9) ^ Math.imul(axis + 1, 0x85ebca6b)) >>> 0;
    n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
    n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
    return ((n ^ (n >>> 16)) >>> 0) % 101;
  }

  function profile(state, npc) {
    const roll = axis => personalRoll(state.seed, npc.id, axis);
    const score = (axis, bonus) => Math.max(5, Math.min(95, 25 + Math.round(roll(axis) * .50) + bonus));
    const diligence = score(0, has(npc, 'diligent') ? 25 : -8);
    const caution = score(1, has(npc, 'careful') ? 22 : has(npc, 'wary') ? 12 : -5);
    const curiosity = score(2, has(npc, 'curious') ? 24 : has(npc, 'wary') ? -20 : -5);
    const sociability = score(3, (has(npc, 'curious') ? 12 : 0) - (has(npc, 'wary') ? 24 : 0));
    const early = roll(4) < 50;
    const wake = early ? 5 + roll(5) % 2 : 7 + roll(5) % 2;
    const sleep = early ? 20 + roll(6) % 2 : 22 + roll(6) % 2;
    return { diligence, caution, curiosity, sociability, wake, sleep,
      fatigueAt: Math.max(45, Math.min(73, 47 + Math.round(diligence * .29) - (npc.age >= 55 ? 5 : 0))),
      foodTarget: Math.min(9, (npc.role === 'herbalist' ? 6 : 4) + (caution >= 60 ? 2 : 0)),
      waterTarget: caution >= 60 ? 6 : 4,
      woodTarget: npc.role === 'woodcutter' ? 10 + (diligence >= 65 ? 2 : 0) :
        npc.role === 'wanderer' ? 4 : 5 + (caution >= 60 ? 2 : 0)
    };
  }

  function relationships(state, npc) {
    return (state.social || []).filter(r => r.a === npc.id || r.b === npc.id)
      .map(r => ({ ...r, peer: r.a === npc.id ? r.b : r.a }));
  }

  function emotion(state, npc) {
    const p = profile(state, npc);
    const ties = relationships(state, npc);
    const last = Math.max(npc.arrived, ...ties.map(r => r.last));
    const friends = ties.filter(r => r.bond >= 20).length;
    const loneliness = Math.max(0, Math.min(100,
      Math.round((state.tick - last) * (.20 + p.sociability / 160) - friends * 8)));
    const support = ties.reduce((sum,r) => sum + r.bond, 0);
    const mood = Math.max(0, Math.min(100, Math.round(82 -
      npc.needs.hunger * .24 - npc.needs.thirst * .28 - npc.needs.tired * .18 -
      loneliness * .24 + Math.max(-18,Math.min(18,support * .25)))));
    return { mood, loneliness, friends };
  }

  function preferredRest(state, npc, paths, p, center) {
    const hour = ((state.tick + 36) % 144) / 6;
    const home = npc.home !== null && paths.distance[npc.home] >= 0 ? npc.home : npc.tile;
    if (!npc.settled) return null;
    const safe = npc.bag.food > 0 && npc.bag.water > 0 && npc.needs.hunger < 45 && npc.needs.thirst < 45;
    if (!safe) return null;
    const atNight = hour >= p.sleep || hour < p.wake;
    if (atNight) {
      if (npc.needs.tired >= 14) return task('rest', home, 'night');
      return task('wait', home, 'wait');
    }
    const day = Math.floor((state.tick + 36) / 144);
    const pauseStart = 11.5 + personalRoll(state.seed, npc.id, day % 97 + 10) % 12 / 6;
    const pauseLength = p.diligence >= 70 ? .5 : p.diligence >= 45 ? 1 : 1.5;
    const lunch = hour >= pauseStart && hour < pauseStart + pauseLength;
    const evening = hour >= 17 + (p.diligence >= 70 ? 2 : 0) && hour < 20.5;
    const feelings = emotion(state,npc);
    const friendHere = center !== null && relationships(state,npc).some(r => r.bond >= 20 &&
      state.npcs.some(other => other.id === r.peer && other.tile === center));
    if (lunch || evening && (p.sociability >= 42 || feelings.loneliness >= 50 || friendHere)) {
      const join = center !== null && paths.distance[center] >= 0 &&
        paths.distance[center] <= (p.sociability >= 65 ? 6 : 3) &&
        (p.sociability >= 55 || friendHere || feelings.loneliness >= 50 || p.sociability >= 35 && (day + npc.id) % 3 === 0);
      const target = join ? center : home;
      if (lunch && npc.needs.tired >= 25 && !join) return task('rest', target, 'tired');
      if (join || lunch) return task('wait', target, 'wait');
    }
    return null;
  }

  // Stable, derived reservation: the first hut remains the village anchor.
  // Existing saves need no migration; already occupied tiles are respected.
  function plaza(state) {
    const first = state.structures.find(b => b.kind === 'hut');
    if (!first || first.left) return null;
    const { world } = state;
    const paths = map.search(world, first.tile, 3);
    const candidates = paths.order.filter(id => id !== world.host && id !== world.entry &&
      !building(state, id) && map.farmland(world.tiles[id]));
    candidates.sort((a, b) => {
      const score = id => paths.distance[id] * 10 +
        (world.tiles[id].terrain === 'fertile' ? 3 : 0) -
        map.neighbors[id].filter(n => map.farmland(world.tiles[n])).length * .4;
      return score(a) - score(b) || a - b;
    });
    return candidates[0] ?? null;
  }

  function foodTask(state, npc, paths, reason) {
    const { world } = state;
    const store = warehouse(state);
    if (reason === 'hunger' && store?.stock.food && paths.distance[store.tile] >= 0) return task('withdraw', store.tile, reason, null, 'food');
    const id = paths.order.find((id) => world.tiles[id].resources.food > 0);
    if (id !== undefined) return task('forage', id, reason, null, 'food', has(npc, 'diligent') ? 1 : 2);
    const field = state.structures.find((item) => item.kind === 'field' && item.stage === 'ripe' && paths.distance[item.tile] >= 0);
    return field ? task('reap', field.tile, reason) : null;
  }

  function waterTask(state, paths, reason) {
    const { world } = state;
    const store = warehouse(state);
    if (reason === 'thirst' && store?.stock.water && paths.distance[store.tile] >= 0) return task('withdraw', store.tile, reason, null, 'water');
    const hostDistance = paths.distance[world.host];
    if (hostDistance >= 0 && hostDistance <= 3 && world.tiles[world.host].cache > 0) {
      return task('draw', world.host, reason, world.host, 'water');
    }
    for (const id of paths.order) {
      if (world.tiles[id].cache > 0) return task('draw', id, reason, id, 'water');
      const bank = map.banks(world, id).find((tile) => world.tiles[tile].resources.water > 0);
      if (bank !== undefined) return task('draw', id, reason, bank, 'water');
    }
    return null;
  }

  function woodTask(state, npc, paths, reason) {
    const store = warehouse(state);
    if (store?.stock.wood >= 2 && paths.distance[store.tile] >= 0 && reason !== 'stock') {
      return task('withdraw', store.tile, reason, null, 'wood');
    }
    const candidates = paths.order.filter(id => state.world.tiles[id].resources.wood > 0);
    const first = candidates[0];
    const center = plaza(state);
    const huts = state.structures.filter(b => b.kind === 'hut');
    // Prefer nearby trees that actually obstruct the growing settlement, but
    // do not send a thirsty or hungry worker on a long detour for wood.
    const nearVillage = first === undefined ? undefined : candidates.find(id =>
      id !== state.world.host && paths.distance[id] <= paths.distance[first] + 2 &&
      (huts.some(b => map.adjacent(b.tile, id)) || center !== null && map.adjacent(center, id)));
    const id = nearVillage ?? first;
    return id === undefined ? null : task('wood', id, reason, null, 'wood', has(npc, 'diligent') ? 1 : 2);
  }

  function strongestNeed(npc, minimum) {
    return ['thirst', 'hunger', 'tired'].find((key) => npc.needs[key] >= minimum);
  }

  function needsTask(state, npc, paths, need) {
    if (need === 'thirst') return npc.bag.water ? task('drink', npc.tile, need) : waterTask(state, paths, need);
    if (need === 'hunger') return npc.bag.food ? task('meal', npc.tile, need) : foodTask(state, npc, paths, need);
    const home = npc.home !== null && paths.distance[npc.home] >= 0 ? npc.home : npc.tile;
    return task('rest', home, need);
  }

  function projected(id) {
    const [c,r] = map.xy(id);
    return [c + .5 * (r & 1), r];
  }

  function villageSitePenalty(state,id,kind) {
    const [x,y] = projected(id), [hx,hy] = projected(state.world.host);
    const buildings = state.structures.filter(b => b.kind !== 'field');
    // Leave the front of the sacred object open where alternatives exist.
    const hostCover = kind !== 'field' && y >= hy && y-hy <= 2 && Math.abs(x-hx) <= 1.05 ? 18 : 0;
    const crowded = kind === 'field' ? 0 : buildings.reduce((sum,b)=>{
      const [bx,by] = projected(b.tile);
      return sum + (Math.abs(x-bx) < .8 && Math.abs(y-by) <= 1 ? 7 :
        map.adjacent(id,b.tile) ? 2.5 : 0);
    },0);
    const open = map.neighbors[id].filter(n=>map.farmland(state.world.tiles[n]) && !building(state,n)).length;
    return hostCover + crowded + (kind==='field'?0:Math.max(0,3-open)*2);
  }

  function siteFor(state, paths, kind, around) {
    const { world } = state;
    const homePath = around === null ? null : map.search(world, around, 6);
    const center = plaza(state);
    const centerPath = center === null ? null : map.search(world, center);
    const candidates = paths.order.filter((id) => {
      if (id === world.host || id === world.entry || id === center || building(state, id) || !map.farmland(world.tiles[id])) return false;
      if (homePath && homePath.distance[id] < 0) return false;
      if (kind !== 'hut') return true;
      const near = map.search(world, id, 5).order;
      return near.some((tile) => world.tiles[tile].resources.food > 0) &&
        near.some((tile) => map.banks(world, tile).some((river) => world.tiles[river].resources.water > 0) ||
          world.tiles[tile].cache > 0);
    });
    if (!centerPath) return candidates.sort((a,b)=>(paths.distance[a]+villageSitePenalty(state,a,kind))-(paths.distance[b]+villageSitePenalty(state,b,kind)) || a-b)[0];
    const score = id => {
      const distance = centerPath.distance[id];
      if (distance < 0) return 10000 + paths.distance[id];
      const ideal = kind === 'field' ? 3 : 1;
      const waterBonus = kind === 'field' && map.banks(world, id).length ? -4 : 0;
      return Math.abs(distance - ideal) * 3 + paths.distance[id] * .75 + waterBonus + villageSitePenalty(state,id,kind);
    };
    return candidates.sort((a,b) => score(a)-score(b) || a-b)[0];
  }

  function planBuild(state, npc, paths, kind, reason) {
    const site = siteFor(state, paths, kind, npc.home);
    if (site === undefined) return null;
    return npc.bag.wood >= costs[kind] ? task(kind, site, reason) : woodTask(state, npc, paths, reason);
  }

  function decide(state, npc, paths) {
    const { world } = state;
    const p = profile(state, npc);
    const need = ['thirst', 'hunger', 'tired'].find(key =>
      npc.needs[key] >= (key === 'tired' ? p.fatigueAt : p.caution >= 65 ? 53 : 60));
    const elapsed = state.tick - npc.arrived;
    if (npc.task?.kind === 'leave' || npc.distress >= 12 || (!npc.settled && elapsed >= npc.limit)) {
      return task('leave', world.entry, npc.distress >= 12 ? 'shortage' : 'visitEnd');
    }

    // Work stays in progress until completed or a critical need suspends it.
    const critical = strongestNeed(npc, 85);
    if (npc.task && (!critical || npc.task.reason === critical)) {
      if (paths.distance[npc.task.target] >= 0) return npc.task;
    }
    if (need) {
      const response = needsTask(state, npc, paths, need);
      if (response) return response;
      return task('wait', npc.tile, 'noRoute');
    }
    const sleepAt = Math.round(p.fatigueAt * .62);
    if (night(state.tick) && npc.needs.tired >= sleepAt) {
      return task('rest', npc.home !== null && paths.distance[npc.home] >= 0 ? npc.home : npc.tile, 'night');
    }
    const ownProject = state.structures.find((item) => item.builder === npc.id && item.left > 0);
    if (ownProject && paths.distance[ownProject.tile] >= 0) return task(ownProject.kind, ownProject.tile, 'site');
    if (!npc.settled && npc.willing && elapsed >= (has(npc, 'careful') ? 22 : 12)) {
      const shelter = planBuild(state, npc, paths, 'hut', 'shelter');
      if (shelter) return shelter;
    }

    if (p.curiosity >= 60 && paths.distance[world.host] >= 0 && paths.distance[world.host] <= (p.curiosity >= 80 ? 9 : 7)) {
      const memory = npc.memories.findLast((item) => item.action === 'host');
      if (!memory || (state.tick - memory.tick >= 24 && map.random(state, p.curiosity >= 80 ? 6 : 12) === 0)) {
        return task('observe', world.host, 'curious');
      }
    }

    if (npc.settled) {
      const center = plaza(state);
      const leisure = preferredRest(state, npc, paths, p, center);
      if (leisure) return leisure;
      const fields = state.structures.filter((item) => item.kind === 'field');
      const crop = fields.filter((item) => item.left === 0 && paths.distance[item.tile] >= 0 &&
        (item.stage === 'bare' || item.stage === 'ripe' && npc.bag.food <= bagMax.food - 4))
        .sort((a, b) => Number(b.stage === 'ripe') - Number(a.stage === 'ripe') || paths.distance[a.tile] - paths.distance[b.tile])[0];
      const farmers = state.npcs.some(n => n.settled && n.role === 'farmer' && n.id !== npc.id);
      if (crop && (npc.role === 'farmer' || !farmers || crop.stage === 'ripe' && npc.bag.food < 3))
        return task(crop.stage === 'ripe' ? 'reap' : 'sow', crop.tile, crop.stage === 'ripe' ? 'reap' : 'sow');
      if (!fields.length || (fields.length < 2 && npc.bag.food < 4 && fields.every((item) => item.left === 0))) {
        const field = planBuild(state, npc, paths, 'field', 'field');
        if (field) return field;
      }
      const store = warehouse(state);
      if (!state.structures.some((item) => item.kind === 'store') && state.npcs.filter((p) => p.settled).length >= 2) {
        const storage = planBuild(state, npc, paths, 'store', 'store');
        if (storage) return storage;
      }
      const extra = store && ['food', 'water', 'wood'].find((key) => store.stock[key] < storeMax &&
        npc.bag[key] >= ({ food: 5, water: 5, wood: 8 })[key]);
      if (extra && paths.distance[store.tile] >= 0) return task('deposit', store.tile, 'share', null, extra);
    }

    if (npc.purpose === 'water' && npc.bag.water < 4) {
      const water = waterTask(state, paths, 'purposeWater');
      if (water) return water;
    }
    if (npc.bag.food < p.foodTarget) {
      const food = foodTask(state, npc, paths, npc.purpose === 'gather' ? 'purposeGather' : 'stock');
      if (food) return food;
    }
    if (npc.bag.wood < p.woodTarget) {
      const wood = woodTask(state, npc, paths, 'stock');
      if (wood) return wood;
    }
    if (npc.bag.water < p.waterTarget) {
      const water = waterTask(state, paths, 'stock');
      if (water) return water;
    }
    const center = npc.settled ? plaza(state) : null;
    const join = center !== null && p.sociability >= 50 && paths.distance[center] >= 0 &&
      paths.distance[center] <= 6;
    const home = npc.home !== null && paths.distance[npc.home] >= 0 && paths.distance[npc.home] <= 6 ? npc.home : npc.tile;
    return task('wait', join ? center : home, 'wait');
  }

  const api = { duties, reasons, costs, work, bagMax, storeMax, traits, roles, purposes, building, warehouse,
    strongestNeed, task, decide, plaza, profile, preferredRest, relationships, emotion, villageSitePenalty };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiiSimAI = api;
})(globalThis, typeof module === 'object' && module.exports ? require('./gii-sim-world.js') : globalThis.GiiSimWorld);
