(function (root, map, ai, sim) {
  'use strict';

  const key = 'gii.sim.v1';
  const backupKey = key + '.legacy-v1';
  const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const shape = (value, keys) => object(value) && Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key));
  const factor = (key) => ({ food: 2, water: 2, wood: 0 })[key];
  const stocks = (value, limit) => shape(value, map.keys) &&
    map.keys.every((key) => integer(value[key], 0, typeof limit === 'number' ? limit : limit[key]));
  const tileId = (value) => integer(value, 0, map.count - 1);
  const nullable = (value, validate) => value === null || validate(value);
  const shortText = (value) => typeof value === 'string' && value.length >= 1 && value.length <= 24;
  const groups = {
    in: ['actor', 'name', 'at', 'purpose'],
    route: ['actor', 'name', 'at', 'action', 'reason', 'target'],
    gather: ['actor', 'name', 'at', 'resource', 'amount'],
    eat: ['actor', 'name', 'at', 'resource', 'amount'],
    drink: ['actor', 'name', 'at', 'resource', 'amount'],
    sleep: ['actor', 'name', 'at', 'action', 'reason'],
    build: ['actor', 'name', 'at', 'action', 'resource', 'amount'],
    built: ['actor', 'name', 'at', 'action'],
    settle: ['actor', 'name', 'at', 'action'],
    plant: ['actor', 'name', 'at', 'action'],
    ripe: ['at', 'action'],
    harvest: ['actor', 'name', 'at', 'action', 'resource', 'amount'],
    deposit: ['actor', 'name', 'at', 'resource', 'amount'],
    withdraw: ['actor', 'name', 'at', 'resource', 'amount'],
    observe: ['actor', 'name', 'action', 'at', 'amount'],
    use: ['actor', 'name', 'action', 'at', 'amount'],
    out: ['actor', 'name', 'at', 'reason', 'stock'],
    blocked: ['action', 'at'],
    abandon: ['actor', 'name', 'at', 'action'],
    talk: ['actor','name','peer','peerName','at'],
    help: ['actor','name','peer','peerName','at','resource','amount'],
    dispute: ['actor','name','peer','peerName','at'],
  };
  const withStock = ['giftFood', 'cache', 'resources'];

  function validWorld(state) {
    const { world, player } = state;
    if (!shape(world, ['tiles', 'entry', 'host', 'name']) || !Array.isArray(world.tiles) ||
        world.tiles.length !== map.count || !tileId(world.entry) || !tileId(world.host) || !shortText(world.name)) return false;
    if (!world.tiles.every((tile, id) => {
      if (!shape(tile, ['id', 'terrain', ...withStock]) || tile.id !== id || !map.types.includes(tile.terrain) ||
          !integer(tile.giftFood, 0, id === world.host && player.form === 'pine' ? 4 : 0) ||
          !integer(tile.cache, 0, id === world.host && player.form === 'jar' ? 6 : 0)) return false;
      const cap = map.capacity[tile.terrain];
      return stocks(tile.resources, { ...cap, food: cap.food + tile.giftFood }) && tile.resources.food >= tile.giftFood;
    })) return false;
    const paths = map.search(world, world.entry);
    return map.border(world.entry) && paths.distance[world.host] >= 2 && map.habitat(world, paths) &&
      map.hostFits(world, world.host, player.form);
  }

  function validTask(job, world) {
    if (!shape(job, ['kind', 'target', 'reason', 'source', 'resource', 'left']) ||
        !Object.hasOwn(ai.duties, job.kind) || !tileId(job.target) || !map.passable(world, job.target) ||
        !ai.reasons.includes(job.reason) || !integer(job.left, 1, ai.duties[job.kind])) return false;
    if (job.kind === 'draw') {
      return tileId(job.source) && job.resource === 'water' &&
        (job.source === job.target ? job.source === world.host :
          map.neighbors[job.target].includes(job.source) && world.tiles[job.source].terrain === 'river');
    }
    if (job.source !== null) return false;
    if (job.kind === 'forage') return job.resource === 'food';
    if (job.kind === 'wood') return job.resource === 'wood';
    if (['deposit', 'withdraw'].includes(job.kind)) return map.keys.includes(job.resource);
    return job.resource === null;
  }

  function validLast(last, state, npc) {
    return shape(last, ['tick', 'kind', 'from', 'to', 'action']) &&
      last.tick === state.tick && Object.hasOwn(ai.duties, last.action) &&
      tileId(last.from) && last.to === npc.tile && map.passable(state.world, last.from) &&
      (last.kind === 'move' && map.neighbors[last.from].includes(last.to) ||
        last.kind === 'work' && last.from === last.to);
  }

  function validMemory(memory, state, npc) {
    return shape(memory, ['event', 'actor', 'action', 'tick', 'kind', 'target', 'outcome']) &&
      memory.actor === npc.id && integer(memory.event, 1, state.nextEvent - 1) &&
      integer(memory.tick, npc.arrived, state.tick) && memory.target === state.world.host &&
      integer(memory.outcome, 1, 20) &&
      (memory.kind === 'observed' && ['rustle', 'host'].includes(memory.action) ||
        memory.kind === 'used' && ['warmth', 'fruit', 'jar'].includes(memory.action)) &&
      (memory.action === 'rustle' || memory.action === 'host' || sim.powers[memory.action].form === state.player.form);
  }

  function validNpc(npc, state) {
    return shape(npc, ['id', 'name', 'age', 'role', 'traits', 'purpose', 'willing', 'arrived', 'limit', 'tile',
      'settled', 'home', 'task', 'reason', 'distress', 'needs', 'bag', 'memories', 'last']) &&
      integer(npc.id, 1, state.nextPerson - 1) && shortText(npc.name) && integer(npc.age, 20, 63) &&
      ai.roles.includes(npc.role) && ai.purposes.includes(npc.purpose) &&
      Array.isArray(npc.traits) && npc.traits.length === 2 && npc.traits[0] !== npc.traits[1] &&
      npc.traits.every((trait) => ai.traits.includes(trait)) &&
      typeof npc.willing === 'boolean' && typeof npc.settled === 'boolean' &&
      (npc.settled ? tileId(npc.home) : npc.home === null) &&
      integer(npc.arrived, 3, state.tick) && integer(npc.limit, 37, 148) &&
      integer(npc.distress, 0, state.tick) && tileId(npc.tile) && map.passable(state.world, npc.tile) &&
      shape(npc.needs, sim.needs) && sim.needs.every((key) => integer(npc.needs[key], 0, 100)) &&
      stocks(npc.bag, ai.bagMax) && nullable(npc.task, (task) => validTask(task, state.world)) &&
      nullable(npc.reason, (reason) => ai.reasons.includes(reason)) &&
      validLast(npc.last, state, npc) &&
      Array.isArray(npc.memories) && npc.memories.length <= sim.memoriesLimit &&
      npc.memories.every((memory, index) => validMemory(memory, state, npc) &&
        (index === 0 || npc.memories[index - 1].event < memory.event));
  }

  function validStructure(item, state, people) {
    if (!shape(item, ['tile', 'kind', 'left', 'builder', 'owner', 'stage', 'ready', 'stock']) ||
        !tileId(item.tile) || !Object.hasOwn(ai.work, item.kind) || item.tile === state.world.host ||
        item.tile === state.world.entry || !map.farmland(state.world.tiles[item.tile]) ||
        !integer(item.left, 0, ai.work[item.kind] - 1) || !nullable(item.builder, (id) => people.has(id)) ||
        !nullable(item.owner, (id) => people.has(id)) ||
        (item.left > 0 && (item.builder === null || item.owner !== null)) ||
        !stocks(item.stock, item.kind === 'store' && item.left === 0 ? ai.storeMax : 0)) return false;
    if (item.owner !== null && (item.kind !== 'hut' || item.owner !== item.builder ||
        people.get(item.owner).home !== item.tile || !people.get(item.owner).settled)) return false;
    if (item.kind !== 'field' || item.left) return item.stage === null && item.ready === null;
    return item.stage === 'growing' ? integer(item.ready, state.tick + 1, state.tick + 12) :
      ['bare', 'ripe'].includes(item.stage) && item.ready === null;
  }

  function validEvent(item, state, before) {
    if (!object(item)) return false;
    const fields = item.type === 'miracle' ? ['action', 'at', 'amount', ...(Object.hasOwn(item, 'resource') ? ['resource'] : [])] : groups[item.type];
    if (['talk','help','dispute'].includes(item.type) && state.rulesVersion === 1) return false;
    if (item.type === 'help' && (item.amount !== 1 || !['food','water'].includes(item.resource))) return false;
    return Array.isArray(fields) && shape(item, ['id', 'tick', 'type', ...fields]) &&
      integer(item.id, 1, state.nextEvent - 1) && (!before || (before.id + 1 === item.id && before.tick <= item.tick)) &&
      integer(item.tick, 1, state.tick) &&
      fields.every((field) => {
        switch (field) {
          case 'actor': return integer(item.actor, 1, state.nextPerson - 1);
          case 'name': case 'peerName': return shortText(item[field]);
          case 'peer': return integer(item.peer,1,state.nextPerson-1) && item.peer !== item.actor;
          case 'at': case 'target': return tileId(item[field]);
          case 'reason': return ai.reasons.includes(item.reason);
          case 'action': return sim.eventActions.includes(item.action);
          case 'amount': return integer(item.amount, 0, 20);
          case 'purpose': return ai.purposes.includes(item.purpose);
          case 'resource': return map.keys.includes(item.resource);
          case 'stock': return stocks(item.stock, ai.bagMax);
          default: return false;
        }
      });
  }

  function valid(state, legacy = false) {
    if (!shape(state, ['version', 'rulesVersion', 'seed', 'rng', 'tick', 'revision', 'world', 'npcs', 'structures',
      'resources', 'player', 'pending', 'nextVisitor', 'nextPerson', 'nextEvent', 'history', ...(legacy ? [] : ['social'])]) ||
        state.version !== sim.version || state.rulesVersion !== (legacy ? 1 : sim.rulesVersion) ||
        !map.uint32(state.seed) || !map.uint32(state.rng) || !integer(state.tick, 0, 100000000) ||
        !integer(state.revision, state.tick + 1) || !integer(state.nextVisitor, state.tick + 1, state.tick + 24) ||
        !integer(state.nextPerson, 1, state.tick + 1) || !integer(state.nextEvent, 1) ||
        !shape(state.player, ['form', 'energy', 'cooldowns', 'glimmerUntil']) || !map.forms.includes(state.player.form) ||
        !integer(state.player.energy, 0, 10) || !integer(state.player.glimmerUntil, 0, state.tick + 2)) return false;
    const abilities = ['rustle', sim.personalPower[state.player.form]];
    if (!shape(state.player.cooldowns, abilities) || !abilities.every((power) => integer(state.player.cooldowns[power], 0, state.tick + 6)) ||
        !nullable(state.pending, (pending) => shape(pending, ['action', 'tick']) && pending.tick === state.tick &&
          abilities.includes(pending.action)) ||
        !validWorld(state) || !Array.isArray(state.npcs) || state.npcs.length > sim.maxPeople ||
        !state.npcs.every((npc, index) => validNpc(npc, state) && (index === 0 || state.npcs[index - 1].id < npc.id))) return false;
    if (state.pending && sim.offer(state, state.pending.action, true)) return false;
    const people = new Map(state.npcs.map((npc) => [npc.id, npc]));
    if (!legacy && (!Array.isArray(state.social) || state.social.length > sim.maxPeople*(sim.maxPeople-1)/2 ||
      !state.social.every((r,i) => shape(r,['a','b','bond','meetings','help','conflicts','last','kind']) &&
        people.has(r.a) && people.has(r.b) && r.a < r.b && integer(r.bond,-100,100) &&
        integer(r.meetings,1,state.tick) && integer(r.help,0,r.meetings) &&
        integer(r.conflicts,0,r.meetings-r.help) && integer(r.last,Math.max(people.get(r.a).arrived,people.get(r.b).arrived),state.tick) &&
        ['talk','help','dispute'].includes(r.kind) && (r.kind !== 'help' || r.help > 0) &&
        (r.kind !== 'dispute' || r.conflicts > 0) &&
        (i===0 || state.social[i-1].a < r.a || state.social[i-1].a === r.a && state.social[i-1].b < r.b)))) return false;
    if (!Array.isArray(state.structures) || state.structures.length > map.count ||
        !state.structures.every((item) => validStructure(item, state, people)) ||
        new Set(state.structures.map((item) => item.tile)).size !== state.structures.length ||
        state.structures.filter((item) => item.kind === 'store').length > 1 ||
        state.structures.filter((item) => item.kind === 'field').length > 2 ||
        !state.npcs.every((npc) => !npc.settled || state.structures.some((item) => item.tile === npc.home && item.owner === npc.id))) return false;
    if (!shape(state.resources, sim.accounts) || !sim.accounts.every((key) => stocks(state.resources[key], Number.MAX_SAFE_INTEGER)) ||
        !map.keys.every((key) => state.resources.inflow[key] === factor(key) * (state.nextPerson - 1)) ||
        !Array.isArray(state.history) || state.history.length !== Math.min(sim.historyLimit, state.nextEvent - 1) ||
        !state.history.every((item, index) => validEvent(item, state, state.history[index - 1])) ||
        (state.history.length && state.history.at(-1).id !== state.nextEvent - 1)) return false;
    const { actual, expected } = sim.audit(state);
    return map.keys.every((key) => actual[key] === expected[key]);
  }

  function encode(state, savedAt) {
    return JSON.stringify({ savedAt, ...state });
  }

  function decode(raw) {
    if (typeof raw !== 'string' || raw.length > 400000) return null;
    try {
      const { savedAt, ...state } = JSON.parse(raw);
      const legacy = state.rulesVersion === 1;
      if (!integer(savedAt, 1) || !valid(state,legacy)) return null;
      const baseline = map.create(state.seed);
      if (baseline.form !== state.player.form || baseline.world.host !== state.world.host ||
          baseline.world.entry !== state.world.entry || baseline.world.name !== state.world.name ||
          !baseline.world.tiles.every((tile) => tile.terrain === state.world.tiles[tile.id].terrain)) return null;
      if (legacy) { state.rulesVersion = sim.rulesVersion; state.social = []; }
      return { savedAt, state };
    } catch {
      return null;
    }
  }

  // Retain both the last seen raw value and the candidate across a failed write or read-back.
  function slot(getStorage, now = () => Date.now()) {
    let raw, snapshot, savedRevision, pending, problem;
    function load() {
      pending = null;
      try {
        raw = getStorage().getItem(key);
        snapshot = raw === null ? null : decode(raw);
        savedRevision = snapshot?.state.revision ?? null;
        problem = raw !== null && !snapshot ? 'corrupt' : null;
      } catch {
        raw = undefined;
        snapshot = null;
        savedRevision = null;
        problem = 'read';
      }
      return snapshot?.state ?? null;
    }
    function check() {
      if (problem || pending) return false;
      try {
        if (getStorage().getItem(key) === raw) return true;
        problem = 'conflict';
      } catch {
        problem = 'read';
      }
      return false;
    }
    function retry() {
      if (!pending) return false;
      try {
        const storage = getStorage();
        const current = storage.getItem(key);
        if (!pending.attempted || current !== pending.raw) {
          if (current !== raw) {
            pending = null;
            problem = 'conflict';
            return false;
          }
          // Preserve the exact legacy bytes before the first v2 write. A
          // failed backup is a failed write; the original slot stays intact.
          if (raw !== null && snapshot && JSON.parse(raw).rulesVersion === 1) {
            if (storage.getItem(backupKey) !== raw) storage.setItem(backupKey,raw);
            if (storage.getItem(backupKey) !== raw) { problem = 'write'; return false; }
            if (storage.getItem(key) !== raw) { pending = null; problem = 'conflict'; return false; }
          }
          pending.attempted = true;
          if (pending.raw === null) storage.removeItem(key);
          else storage.setItem(key, pending.raw);
          const confirmed = storage.getItem(key);
          if (confirmed === raw && confirmed !== pending.raw) {
            problem = 'write';
            return false;
          }
          if (confirmed !== pending.raw) {
            pending = null;
            problem = 'conflict';
            return false;
          }
        }
        raw = pending.raw;
        snapshot = pending.snapshot;
        savedRevision = snapshot?.state.revision ?? null;
        pending = null;
        problem = null;
        return true;
      } catch {
        problem = 'write';
        return false;
      }
    }
    function write(state) {
      if (!check()) return false;
      if (state === null) pending = { snapshot: null, raw: null, attempted: false };
      else {
        if (!valid(state)) {
          problem = 'invalid';
          return false;
        }
        const savedAt = now();
        pending = { snapshot: { savedAt, state }, raw: encode(state, savedAt), attempted: false };
      }
      return retry();
    }
    function resetCorrupt() {
      if (problem !== 'corrupt') return false;
      problem = null;
      return write(null);
    }
    const state = load();
    return {
      initial: state, load, check, write, retry, resetCorrupt,
      get raw() { return raw; },
      get legacyBackup() { try { return getStorage().getItem(backupKey); } catch { return null; } },
      get problem() { return problem; },
      get savedAt() { return snapshot?.savedAt ?? null; },
      get savedRevision() { return savedRevision; },
    };
  }

  const api = { key, backupKey, valid, encode, decode, slot };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiiSimStorage = api;
})(globalThis,
  typeof module === 'object' && module.exports ? require('./gii-sim-world.js') : globalThis.GiiSimWorld,
  typeof module === 'object' && module.exports ? require('./gii-sim-ai.js') : globalThis.GiiSimAI,
  typeof module === 'object' && module.exports ? require('./gii-sim-engine.js') : globalThis.GiiSim);
