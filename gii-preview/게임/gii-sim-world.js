(function (root) {
  'use strict';

  const size = 12;
  const count = size * size;
  const types = ['grass', 'forest', 'mountain', 'river', 'fertile'];
  const forms = ['stone', 'pine', 'jar'];
  const keys = ['food', 'water', 'wood'];
  const capacity = {
    grass: { food: 5, water: 0, wood: 0 },
    forest: { food: 8, water: 0, wood: 10 },
    mountain: { food: 0, water: 0, wood: 0 },
    river: { food: 0, water: 12, wood: 0 },
    fertile: { food: 9, water: 0, wood: 0 },
  };
  const xy = (id) => [id % size, Math.floor(id / size)];
  const neighbors = Array.from({ length: count }, (_, id) => {
    const [x, y] = xy(id);
    const left = (y & 1) - 1;
    return [[-1, 0], [1, 0], [left, -1], [left + 1, -1], [left, 1], [left + 1, 1]]
      .filter(([dx, dy]) => x + dx >= 0 && x + dx < size && y + dy >= 0 && y + dy < size)
      .map(([dx, dy]) => (y + dy) * size + x + dx);
  });
  const border = (id) => xy(id).some((axis) => axis === 0 || axis === size - 1);
  const stock = () => ({ food: 0, water: 0, wood: 0 });
  const passable = (world, id) => Boolean(world.tiles[id] && !['river', 'mountain'].includes(world.tiles[id].terrain));
  const farmland = (tile) => ['fertile', 'grass'].includes(tile.terrain);
  const adjacent = (from, to) => from === to || neighbors[from].includes(to);
  const uint32 = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

  function random(state, limit) {
    state.rng = (state.rng + 0x6d2b79f5) >>> 0;
    let bits = Math.imul(state.rng ^ (state.rng >>> 15), state.rng | 1);
    bits ^= bits + Math.imul(bits ^ (bits >>> 7), bits | 61);
    return Math.floor(((bits ^ (bits >>> 14)) >>> 0) / 4294967296 * limit);
  }

  function search(world, start, depth = count) {
    const from = new Int16Array(count).fill(-1);
    const distance = new Int16Array(count).fill(-1);
    const order = [];
    if (!passable(world, start)) return { from, distance, order };
    order.push(start);
    distance[start] = 0;
    for (let cursor = 0; cursor < order.length; cursor++) {
      const here = order[cursor];
      if (distance[here] === depth) continue;
      for (const next of neighbors[here]) {
        if (distance[next] !== -1 || !passable(world, next)) continue;
        from[next] = here;
        distance[next] = distance[here] + 1;
        order.push(next);
      }
    }
    return { from, distance, order };
  }

  function nextStep(paths, at, target) {
    if (paths.distance[target] <= 0) return null;
    let step = target;
    while (paths.from[step] !== at) step = paths.from[step];
    return step;
  }

  const banks = (world, id) => neighbors[id].filter((tile) => world.tiles[tile].terrain === 'river');
  const foodLand = (tile) => capacity[tile.terrain].food > 0;
  function habitat(world, paths) {
    return paths.order.length >= 36 &&
      paths.order.some((id) => paths.distance[id] <= 5 && banks(world, id).length) &&
      paths.order.some((id) => paths.distance[id] <= 5 && foodLand(world.tiles[id])) &&
      paths.order.filter((id) => paths.distance[id] <= 9 && world.tiles[id].terrain === 'forest').length >= 2 &&
      paths.order.filter((id) => farmland(world.tiles[id])).length >= 10 &&
      paths.order.some((id) => world.tiles[id].terrain === 'fertile');
  }

  function hostFits(world, id, form) {
    if (!passable(world, id)) return false;
    if (form === 'jar') return banks(world, id).length > 0;
    if (form === 'pine') return [id, ...neighbors[id]].some((pos) => world.tiles[pos].terrain === 'forest');
    return form === 'stone';
  }

  function terrainMap(dice, fallback) {
    const tiles = [];
    const transpose = !fallback && random(dice, 2) === 0;
    let channel = fallback ? 5 : 3 + random(dice, 5);
    const river = [];
    for (let row = 0; row < size; row++) {
      if (row > 0 && !fallback) channel = Math.max(2, Math.min(9, channel + ((row - 1) & 1) - random(dice, 2)));
      river.push(channel);
    }
    for (let id = 0; id < count; id++) {
      const [x, y] = xy(id);
      const [along, across] = transpose ? [x, y] : [y, x];
      const bend = Math.abs(across - river[along]);
      const roll = random(dice, 100);
      const terrain = bend === 0 ? 'river' : fallback
        ? (x === 2 || x === 8 ? 'forest' : bend === 1 ? 'fertile' : x === 0 && y % 4 === 0 ? 'mountain' : 'grass')
        : bend === 1 && roll < 64 ? 'fertile' : roll < 17 ? 'mountain' :
          roll < 53 ? 'forest' : roll < 63 ? 'fertile' : 'grass';
      const resources = stock();
      for (const key of keys) {
        const cap = capacity[terrain][key];
        if (cap) resources[key] = Math.ceil(cap / 2) + random(dice, Math.floor(cap / 2) + 1);
      }
      tiles.push({ id, terrain, resources, giftFood: 0, cache: 0 });
    }
    // Transposing offset rows can separate a diagonal. Add the elbow as river where needed.
    if (transpose) {
      for (let x = 1; x < size; x++) {
        const a = river[x - 1] * size + x - 1;
        const b = river[x] * size + x;
        if (!neighbors[a].includes(b)) {
          const elbow = tiles[river[x - 1] * size + x];
          elbow.terrain = 'river';
          elbow.resources = { food: 0, water: 8, wood: 0 };
        }
      }
    }
    return { tiles };
  }

  function chooseMap(dice, form, fallback) {
    const world = terrainMap(dice, fallback);
    const entries = world.tiles.filter(({ id }) => border(id) && passable(world, id));
    const start = random(dice, entries.length);
    for (let index = 0; index < entries.length; index++) {
      const entry = entries[(start + index) % entries.length].id;
      const paths = search(world, entry);
      if (!habitat(world, paths)) continue;
      const hosts = paths.order.filter((id) => paths.distance[id] >= 2 && paths.distance[id] <= 11 && hostFits(world, id, form));
      if (hosts.length) return { ...world, entry, host: hosts[random(dice, hosts.length)] };
    }
    return null;
  }

  function create(seed) {
    if (!uint32(seed)) throw new RangeError('Invalid seed');
    const dice = { rng: (seed ^ 0x9e3779b9) >>> 0 };
    const form = forms[random(dice, forms.length)];
    let world = null;
    for (let attempt = 0; attempt < 32 && !world; attempt++) world = chooseMap(dice, form, false);
    world ||= chooseMap(dice, form, true);
    const prefix = ['솔바람', '긴물', '산그늘', '물안개', '너른들', '돌그늘'];
    const suffix = ['들', '골', '냇가', '고개', '기슭', '너머'];
    world.name = prefix[random(dice, prefix.length)] + ' ' + suffix[random(dice, suffix.length)];
    return { world, form, rng: dice.rng };
  }

  const api = { size, count, types, forms, keys, capacity, stock, xy, neighbors, border, adjacent, passable,
    farmland, uint32, random, search, nextStep, banks, habitat, hostFits, create };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GiiSimWorld = api;
})(globalThis);
