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
    if (!centerPath) return candidates[0];
    const score = id => {
      const distance = centerPath.distance[id];
      if (distance < 0) return 10000 + paths.distance[id];
      const ideal = kind === 'field' ? 3 : 1;
      const waterBonus = kind === 'field' && map.banks(world, id).length ? -4 : 0;
      return Math.abs(distance - ideal) * 3 + paths.distance[id] * .75 + waterBonus;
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
    const need = strongestNeed(npc, 60);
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
    const sleepAt = has(npc, 'diligent') ? 44 : 32;
    if (night(state.tick) && npc.needs.tired >= sleepAt) {
      return task('rest', npc.home !== null && paths.distance[npc.home] >= 0 ? npc.home : npc.tile, 'night');
    }
    const ownProject = state.structures.find((item) => item.builder === npc.id && item.left > 0);
    if (ownProject && paths.distance[ownProject.tile] >= 0) return task(ownProject.kind, ownProject.tile, 'site');
    if (!npc.settled && npc.willing && elapsed >= (has(npc, 'careful') ? 22 : 12)) {
      const shelter = planBuild(state, npc, paths, 'hut', 'shelter');
      if (shelter) return shelter;
    }

    if (has(npc, 'curious') && paths.distance[world.host] >= 0 && paths.distance[world.host] <= 7) {
      const memory = npc.memories.findLast((item) => item.action === 'host');
      if (!memory || (state.tick - memory.tick >= 24 && map.random(state, has(npc, 'wary') ? 12 : 8) === 0)) {
        return task('observe', world.host, 'curious');
      }
    }

    if (npc.settled) {
      const center = plaza(state);
      const hour = Math.floor(((state.tick + 36) % 144) / 6);
      // A staggered, occasional evening visit with actual movement and work
      // priority retained. No invented social events or artificial resources.
      if (center !== null && hour >= 17 && hour < 21 &&
          state.tick % 24 === npc.id % 24 && paths.distance[center] >= 0 &&
          paths.distance[center] <= 5 && npc.needs.hunger < 45 &&
          npc.needs.thirst < 45 && npc.needs.tired < 55 &&
          npc.bag.food > 0 && npc.bag.water > 0) {
        return task('wait', center, 'wait');
      }
      const fields = state.structures.filter((item) => item.kind === 'field');
      const crop = fields.filter((item) => item.left === 0 && paths.distance[item.tile] >= 0 &&
        (item.stage === 'bare' || item.stage === 'ripe' && npc.bag.food <= bagMax.food - 4))
        .sort((a, b) => Number(b.stage === 'ripe') - Number(a.stage === 'ripe') || paths.distance[a.tile] - paths.distance[b.tile])[0];
      if (crop) return task(crop.stage === 'ripe' ? 'reap' : 'sow', crop.tile, crop.stage === 'ripe' ? 'reap' : 'sow');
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
    if (npc.bag.food < (npc.role === 'herbalist' ? 6 : 5)) {
      const food = foodTask(state, npc, paths, npc.purpose === 'gather' ? 'purposeGather' : 'stock');
      if (food) return food;
    }
    if (npc.bag.wood < (npc.role === 'woodcutter' ? 10 : 8)) {
      const wood = woodTask(state, npc, paths, 'stock');
      if (wood) return wood;
    }
    if (npc.bag.water < 5) {
      const water = waterTask(state, paths, 'stock');
      if (water) return water;
    }
    const center = npc.settled ? plaza(state) : null;
    return task('wait', center !== null && paths.distance[center] >= 0 &&
      paths.distance[center] <= 6 ? center : npc.tile, 'wait');
  }

  const api = { duties, reasons, costs, work, bagMax, storeMax, traits, roles, purposes, building, warehouse,
    strongestNeed, task, decide, plaza };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiiSimAI = api;
})(globalThis, typeof module === 'object' && module.exports ? require('./gii-sim-world.js') : globalThis.GiiSimWorld);
