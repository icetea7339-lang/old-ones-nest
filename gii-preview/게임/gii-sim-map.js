(function (root, geometry, simulation, terrainArt) {
  'use strict';

  const radius = 27;
  const slope = .91;
  const stride = Math.sqrt(3) * radius;
  const width = 646;
  const height = 518;
  const cell = 256;
  const foot = 202 / cell;
  const zoomLevels = [.82, 1, 1.5, 2, 2.5];
  // The view adapts its paint cadence without changing simulation ticks.
  const bandHeight = 30;
  const centers = Array.from({ length: geometry.count }, (_, id) => {
    const [column, row] = geometry.xy(id);
    return [31 + (column + .5 + .5 * (row & 1)) * stride, 54 + (1 + 1.5 * row) * radius * slope];
  });
  const workFrames = {
    sow: [4, 5], forage: [6, 7], meal: [8], rest: [9],
    hut: [10, 11], field: [10, 11], store: [10, 11], drink: [13],
    deposit: [14, 7], withdraw: [7, 14], wait: [12], observe: [12],
  };
  const toolRows = { wood: 0, draw: 4, reap: 8 };
  const woodcuttersAndFarmers = new Set(['woodcutter', 'farmer']);
  const clamp = (value) => Math.max(0, Math.min(1, value));
  const mix = (a, b, t) => a + (b - a) * t;
  const orderByFoot = (a, b) => a.y - b.y || a.x - b.x;
  const bandOf = (y) => Math.floor(y / bandHeight);

  function nextWalk(previous,tick,from,to,distance){
    const continuous=previous && previous.tick===tick-1 && previous.to===from;
    return {tick,from,to,phase:continuous?(previous.phase+previous.cycles)%1:0,cycles:distance/32};
  }

  function walkPose(segment,elapsed){
    const progress=Math.max(0,Math.min(1,elapsed));
    const phase=(segment?.phase??0)+(segment?.cycles??0)*progress;
    return {progress,frame:Math.floor((phase%1)*4),bob:progress<1?Math.abs(Math.sin(phase*2*Math.PI))*.65:0};
  }

  function cadence(previous,frameGap,paintCost){
    const slow=frameGap>24 || paintCost>10;
    const healthy=frameGap<=20 && paintCost<=7;
    const bad=slow?previous.bad+1:0;
    const good=healthy?previous.good+1:0;
    const hz=previous.hz===60&&bad>=12?30:previous.hz===30&&good>=120?60:previous.hz;
    return {hz,bad:hz!==previous.hz?0:bad,good:hz!==previous.hz?0:good};
  }

  function nextDeadline(previous,time,hz){
    const interval=1000/hz;
    return Math.max(previous+interval,time+interval-2);
  }

  function noise(seed) {
    let n = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
    n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }

  // Visual-only wear. One count per committed NPC move, capped to keep the
  // network bounded by the actual traversable edges of this world.
  function recordTrail(trails, world, action, tick) {
    if (action?.kind !== 'move' || action.tick !== tick || action.from === action.to ||
        !geometry.passable(world, action.from) || !geometry.passable(world, action.to) ||
        !geometry.adjacent(action.from, action.to)) return false;
    const a = Math.min(action.from, action.to), b = Math.max(action.from, action.to);
    const key = a + ':' + b;
    const visits = trails.get(key)?.visits || 0;
    if (visits >= 16) return false;
    trails.set(key, { a, b, visits: visits + 1 });
    return trailTier(visits) !== trailTier(visits + 1);
  }

  function trailTier(visits) {
    return visits < 2 ? 0 : visits < 5 ? 1 : visits < 10 ? 2 : 3;
  }

  // A tile's visual variant remains stable during construction, reload and growth.
  function buildingFrame(seed, building) {
    if (building.kind !== 'hut' && building.kind !== 'store') return null;
    const variant = Number(noise((seed ^ Math.imul(building.tile + 1, 0x9e3779b9)) >>> 0) >= .5);
    return (building.kind === 'store' ? 2 : 0) + variant + (building.left > 0 ? 4 : 0);
  }

  function forestTier(tile) {
    const stock = tile.resources?.wood ?? 10;
    return stock <= 0 ? 0 : stock <= 3 ? 1 : stock <= 6 ? 2 : 3;
  }
  function isTree(item) {
    return item.prop && !item.ridge && [0, 1, 19].includes(item.kind);
  }
  function shelterOcclusion(item, houses) {
    // Only foreground canopies that overlap a house are made translucent.
    return isTree(item) && houses.some(h => item.y >= h.y && item.y - h.y <= 48 &&
      Math.abs(item.x - h.x) <= 35 + item.size * .16 &&
      item.y - item.size * .72 < h.y - 12) ? .30 : 1;
  }

  function hostOcclusion(item, host) {
    if (!host || item.host || item.y < host.y) return 1;
    // Conservative projected silhouette bounds; mountains and roof sprites
    // may cover the object even if their feet lie on another hex.
    const top = item.y - item.size * foot;
    const half = item.size * .45;
    return top < host.y && item.y + item.size * .08 > host.y - host.size * .76 &&
      Math.abs(item.x-host.x) < half + host.size * .32 ? .24 : 1;
  }

  function buildingAnchor(seed,tile) {
    const [x,y]=centers[tile];
    return [x + (noise(seed ^ (tile*127+13))-.5)*8,
      y + 3 + (noise(seed ^ (tile*127+19))-.5)*4];
  }

  function trailCurve(a,b) {
    const [ax,ay]=centers[a], [bx,by]=centers[b];
    const bend=(noise(a*144+b)-.5)*4;
    return [ax,ay+8,(ax+bx)/2+bend,(ay+by)/2+8-bend,bx,by+8];
  }

  function image(file) {
    const bitmap = new Image();
    bitmap.src = 'gii-v1-art/' + file + '.webp';
    return bitmap.decode().then(() => bitmap);
  }

  function surface(w, h) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    return canvas;
  }

  function sprite(pen, atlas, index, x, y, size, flip = false, angle = 0, reveal = 1) {
    const left = index % 4 * cell;
    const top = (index >> 2) * cell;
    const cut = Math.round((1 - reveal) * foot * cell);
    const inset = cut / cell * size;
    if (!flip && !angle) {
      pen.drawImage(atlas, left, top + cut, cell, cell - cut, x - size * .5, y - size * foot + inset, size, size - inset);
      return;
    }
    pen.save();
    pen.translate(x, y);
    if (angle) pen.rotate(angle);
    if (flip) pen.scale(-1, 1);
    pen.drawImage(atlas, left, top + cut, cell, cell - cut, -size * .5, -size * foot + inset, size, size - inset);
    pen.restore();
  }

  function shadowTexture() {
    const shade = surface(64, 24);
    const pen = shade.getContext('2d');
    pen.scale(1, .375);
    const fade = pen.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, '#20251d98');
    fade.addColorStop(.55, '#28332645');
    fade.addColorStop(1, '#28332600');
    pen.fillStyle = fade;
    pen.fillRect(0, 0, 64, 64);
    return shade;
  }

  const shadowImage = shadowTexture();

  function shadow(pen, x, y, size, sun) {
    const direction = sun === 1 ? .28 : sun === 3 ? -.12 : .12;
    const length = sun === 1 || sun === 3 ? 1.2 : .82;
    pen.drawImage(shadowImage, x + size * (direction - length / 2), y - size * .105, size * length, size * .28);
  }

  function lightAt(tick) {
    const { hour, minute } = simulation.dayTime(tick);
    const time = hour + minute / 60;
    const elevation = Math.sin((time - 5) * Math.PI / 14);
    const daylight = Math.max(.09, clamp((elevation + .13) * 1.11));
    const dusk = Math.max(0, 1 - Math.min(Math.abs(time - 5.75), Math.abs(time - 18.5)) / 2.1);
    return {
      dark: .56 * (1 - daylight) ** 1.3, warm: dusk * .15,
      sun: time < 5 || time >= 20 ? 0 : time < 9 ? 1 : time < 16 ? 2 : 3,
    };
  }

  function label(pen, text, x, y, size, paper = false) {
    pen.font = '700 ' + size + 'px Plex, sans-serif';
    pen.textAlign = 'center';
    const half = pen.measureText(text).width / 2 + 5;
    x = Math.max(half + 2, Math.min(width - half - 2, x));
    if (paper) {
      pen.fillStyle = '#202b25ee';
      pen.fillRect(x - half, y - size - 4, half * 2, size + 9);
    } else {
      pen.lineWidth = 2.6;
      pen.strokeStyle = '#29352dcc';
      pen.strokeText(text, x, y);
    }
    pen.fillStyle = '#faf1d9';
    pen.fillText(text, x, y);
  }

  function latestEffect(state) {
    for (let index = state.history.length - 1; index >= 0; index--) {
      const entry = state.history[index];
      if (entry.tick !== state.tick) break;
      if (entry.type === 'miracle') return entry;
    }
    return null;
  }

  function create(canvas, onTile, tasks) {
    const pen = canvas.getContext('2d', { alpha: false });
    const view = canvas.parentElement;
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let state, selection, person, assets, terrain, sourceWorld, scene;
    let preparedTick = -1;
    let density = 1;
    let zoomIndex = 1;
    let tick = -1;
    let elapsed = 1;
    let stamp;
    let lastFrame;
    let paintTime = -Infinity;
    let quality = { hz: 60, bad: 0, good: 0 };
    let paintCost = 0;
    let walkSegments = new Map();
    let trails = new Map();
    let trailTick = -1;
    let groundOverlay;
    let groundKey;
    let plazaId = null;
    let forestSignature = '';
    let hostItem;
    let needsVisiblePaint = false;
    let grid = false;
    let occupied = new Set();
    let hits = [];
    let facing = new Map();
    let previousFacing = new Map();
    let lighting = lightAt(0);
    let committedEffect = null;
    let drag;
    let suppressClick = false;
    let labelScale = 1;

    function resizeSurface() {
      const displayWidth = canvas.clientWidth;
      if (!displayWidth) return;
      labelScale = width / displayWidth;
      // Limit the actual backing pixels, including on high-DPR mobile screens.
      const nextDensity = Math.min(2, displayWidth / width * Math.min(devicePixelRatio || 1, 2));
      const w = Math.ceil(width * nextDensity);
      const h = Math.ceil(height * nextDensity);
      if (canvas.width !== w || canvas.height !== h) {
        density = nextDensity;
        canvas.width = w;
        canvas.height = h;
        pen.setTransform(density, 0, 0, density, 0, 0);
        if (scene) scene.bands.clear();
      }
      paint();
    }

    new ResizeObserver(resizeSurface).observe(canvas);
    motion.addEventListener('change', () => {
      stamp = undefined;
      elapsed = 1;
      if (!document.hidden) paint();
    });

    Promise.all(['terrain', 'scree', 'objects', 'people', 'people-clay', 'people-work', 'people-work-clay', 'ridges'].map(image).concat(image('buildings-v12').catch(() => null)))
      .then(([ground, scree, objects, people, clay, work, workClay, ridges, buildings]) => {
        assets = { textures: terrainArt.readTextures(ground, scree), objects, people, clay, work, workClay, ridges, buildings };
        resizeSurface();
        view.dataset.art = 'ready';
      }).catch(() => {
        view.dataset.art = 'error';
        canvas.hidden = true;
      });

    function pathTile(id) {
      const [x, y] = centers[id];
      pen.beginPath();
      for (let vertex = 0; vertex < 6; vertex++) {
        const angle = (vertex * 60 - 90) * Math.PI / 180;
        pen.lineTo(x + radius * Math.cos(angle), y + radius * slope * Math.sin(angle));
      }
      pen.closePath();
    }

    function prepareScene() {
      if (sourceWorld !== state.world) {
        sourceWorld = state.world;
        terrain = terrainArt.create(state.world, assets.textures, { width, height, centers, radius, slope, seed: state.seed, ridges: true });
        scene = undefined;
        groundOverlay = undefined;
        groundKey = undefined;
      }
      if (scene && preparedTick === state.tick) return;
      preparedTick = state.tick;
      const gifts = state.world.tiles.filter((tile) => tile.giftFood || tile.cache);
      plazaId = root.GiiSimAI.plaza?.(state) ?? null;
      forestSignature = state.world.tiles.filter(t => t.terrain === 'forest').map(forestTier).join('');
      const key = JSON.stringify([
        lighting.sun, state.player.form, plazaId, forestSignature,
        state.structures.map(({ tile, kind, left, stage, ready }) =>
          [tile, kind, left, stage, stage === 'growing' ? Math.ceil((ready - state.tick) / 3) : null]),
        gifts.map(({ id, giftFood, cache }) => [id, Boolean(giftFood), Boolean(cache)]),
      ]);
      if (scene?.key === key) return;

      occupied = new Set([state.world.host, ...state.structures.map((item) => item.tile)]);
      if (plazaId !== null) occupied.add(plazaId);
      const houses = state.structures.filter(b => b.kind !== 'field').map(b => {
        const [x,y] = buildingAnchor(state.seed,b.tile); return {x,y};
      });
      const trees = new Map();
      const objects = [];
      for (const item of terrain.props) {
        if (occupied.has(item.tile)) continue;
        if (state.world.tiles[item.tile].terrain === 'forest' && isTree(item)) {
          const tier = forestTier(state.world.tiles[item.tile]);
          const rank = trees.get(item.tile) ?? 0;
          trees.set(item.tile,rank+1);
          if (!tier || tier === 1 && rank > 0 || tier === 2 && rank > 1) continue;
          const adjusted = {...item, size: item.size * (tier === 1 ? .58 : tier === 2 ? .82 : 1)};
          adjusted.opacity = shelterOcclusion(adjusted,houses);
          objects.push(adjusted);
        } else objects.push(item);
      }
      for (const building of state.structures) {
        const [x, y] = building.kind === 'field' ? [centers[building.tile][0],centers[building.tile][1]+4] : buildingAnchor(state.seed,building.tile);
        const field = building.kind === 'field';
        const kind = field ? (building.left ? 11 : { bare: 8, growing: 9, ripe: 10 }[building.stage]) :
          (building.left ? 6 : 4) + Number(building.kind === 'store');
        const reveal = building.left ? 1 - .38 * building.left / root.GiiSimAI.work[building.kind] : 1;
        const growth = building.stage === 'growing' ? 1 - Math.ceil((building.ready - state.tick) / 3) / 5 : 1;
        const frame = assets.buildings ? buildingFrame(state.seed, building) : null;
        objects.push({ kind, x, y, size: field ? 66 : 76, reveal, growth, building: building.kind, frame });
      }
      const [hx, hy] = centers[state.world.host];
      hostItem = { host:true, kind: { stone: 12, jar: 13, pine: 14 }[state.player.form], x: hx, y: hy, size: state.player.form === 'pine' ? 57 : state.player.form === 'jar' ? 32 : 40 };
      objects.push(hostItem);
      for (const tile of gifts) {
        const [x, y] = centers[tile.id];
        objects.push({ kind: tile.cache ? 13 : 15, x: x + 13, y: y + 9, size: 20 });
      }

      for (let i=0;i<objects.length;i++) {
        const item=objects[i], opacity=hostOcclusion(item,hostItem);
        if (opacity<1) objects[i]={...item,opacity:Math.min(item.opacity??1,opacity)};
      }
      objects.sort(orderByFoot);
      const groups = new Map();
      for (const item of objects) {
        const band = bandOf(item.y);
        if (!groups.has(band)) groups.set(band, []);
        groups.get(band).push(item);
      }
      const reeds = new Set(objects.filter((item) => item.prop && item.kind === 17).slice(0, 3));
      scene = { key, groups, bands: new Map(), reeds };
    }

    function prepareGround() {
      const key = state.structures.map(b => b.tile + ':' + b.kind).join('|') + ';' + plazaId + ';' + forestSignature;
      if (groundOverlay && groundKey === key) return;
      groundKey = key;
      groundOverlay = surface(width, height);
      const p = groundOverlay.getContext('2d');
      // Feathered earth pigment, tinted and stippled rather than a flat decal.
      function soil(x, y, rx, ry, strength, seed) {
        p.save();
        p.translate(x, y);
        p.scale(rx, ry);
        const fade = p.createRadialGradient(0, 0, .18, 0, 0, 1);
        fade.addColorStop(0, 'rgba(184,151,108,' + strength + ')');
        fade.addColorStop(.62, 'rgba(175,145,101,' + strength * .84 + ')');
        fade.addColorStop(1, 'rgba(145,125,86,0)');
        p.fillStyle = fade;
        p.fillRect(-1, -1, 2, 2);
        p.restore();
        for (let i = 0; i < 28; i++) {
          const a = noise(seed * 127 + i * 3 + 7) * Math.PI * 2;
          const r = Math.sqrt(noise(seed * 127 + i * 3 + 8)) * .78;
          p.fillStyle = i % 3 ? 'rgba(111,91,62,.13)' : 'rgba(225,195,144,.22)';
          p.fillRect(x + Math.cos(a) * r * rx, y + Math.sin(a) * r * ry, 1.2, .8);
        }
      }
      // Worn paths follow actual adjacent moves; no invented roads or bridges.
      p.lineCap = 'round';
      p.lineJoin = 'round';
      const junctions = new Map();
      const links = [...trails.values()].filter(e=>trailTier(e.visits)>0);
      for (const edge of links) {
        const tier=trailTier(edge.visits);
        for(const id of [edge.a,edge.b]) junctions.set(id,Math.max(tier,junctions.get(id)||0));
      }
      // A soft continuous network: paint each complete layer before the next
      // so intersections don't accumulate dark edges and bright seams.
      for (const layer of [0,1,2]) {
        for(const edge of links) {
          const tier=trailTier(edge.visits);
          const [ax,ay,mx,my,bx,by]=trailCurve(edge.a,edge.b);
          const widths=[5+tier*2.7,3+tier*1.8,1+tier*.65];
          p.lineWidth=widths[layer];
          p.strokeStyle=['rgba(117,100,69,.18)','rgba(184,151,104,.40)','rgba(218,188,136,.22)'][layer];
          p.beginPath();p.moveTo(ax,ay);p.quadraticCurveTo(mx,my,bx,by);p.stroke();
        }
      }
      for(const [id,tier] of junctions) {
        const [x,y]=centers[id];
        soil(x,y+8,4+tier*1.7,3+tier*.9,.32,id+720);
      }
      // Each real building creates its own trampled ground and approach.
      for (const b of state.structures) {
        const [x, y] = b.kind === 'field' ? centers[b.tile] : buildingAnchor(state.seed,b.tile);
        if (b.kind === 'field') soil(x, y + 2, 29, 20, .62, b.tile);
        else {
          soil(x, y + 3, 32, 22, .72, b.tile);
          soil(x + 1, y + 16, 16, 12, .58, b.tile + 144);
        }
      }
      // Cleared forest floors reflect actual remaining resource stock.
      for (const tile of state.world.tiles) if (tile.terrain === 'forest' && forestTier(tile) <= 1 && !occupied.has(tile.id)) {
        const [x,y] = centers[tile.id];
        soil(x,y,24,18,forestTier(tile) === 0 ? .64 : .30,tile.id+288);
      }
      if (plazaId !== null) {
        const [x,y] = centers[plazaId];
        soil(x,y+4,29,23,.90,plazaId+432);
        soil(x-5,y+6,21,16,.68,plazaId+576);
      }
      // Mask out actual water and the outer vignette, using terrain raster data.
      if (terrain.landMask) {
        p.globalCompositeOperation = 'destination-in';
        p.drawImage(terrain.landMask, 0, 0);
        p.globalCompositeOperation = 'source-over';
      }
    }

    function drawObject(context, item, time) {
      const { x, y, size, kind, growth, reveal } = item;
      context.globalAlpha = item.opacity ?? 1;
      const smallProp = item.prop && (kind === 3 || kind >= 16);
      if (!smallProp) shadow(context, x, y, size * .82, lighting.sun);
      if (item.building && item.building !== 'field') {
        // Dense contact shadow directly beneath the structural footprint.
        context.drawImage(shadowImage, x - size * .33, y - size * .13, size * .66, size * .22);
      }
      if (growth < 1) {
        sprite(context, assets.objects, 8, x, y, size);
        context.globalAlpha = growth * (item.opacity ?? 1);
      }
      const sway = time !== undefined && !motion.matches && scene.reeds.has(item) ? Math.sin(time * .75 + x) * .025 : 0;
      const newBuilding = item.frame !== null && item.frame !== undefined && assets.buildings;
      sprite(context, newBuilding ? assets.buildings : item.ridge ? assets.ridges : assets.objects,
        newBuilding ? item.frame : kind, x, y, size, false, sway, reveal);
      context.globalAlpha = 1;
    }

    function drawBand(band, items, time) {
      if (!items?.length) return;
      if (!motion.matches && items.some((item) => scene.reeds.has(item))) {
        for (const item of items) drawObject(pen, item, time);
        return;
      }
      let cached = scene.bands.get(band);
      if (!cached) {
        const top = Math.floor(Math.min(...items.map((item) => item.y - item.size * foot)) * density) / density;
        const bottom = Math.max(...items.map((item) => item.y + item.size * (1 - foot)));
        const image = surface(canvas.width, Math.ceil((bottom - top) * density));
        const context = image.getContext('2d');
        context.setTransform(density, 0, 0, density, 0, -top * density);
        for (const item of items) drawObject(context, item);
        cached = { image, top };
        scene.bands.set(band, cached);
      }
      pen.drawImage(cached.image, 0, cached.top, cached.image.width / density, cached.image.height / density);
    }

    function resident(npc) {
      const action = npc.last?.tick === state.tick ? npc.last : null;
      const [tx, ty] = centers[npc.tile];
      const moving = action?.kind === 'move';
      const working = action?.kind === 'work';
      const [fx, fy] = moving ? centers[action.from] : [tx, ty];
      const pose = walkPose(walkSegments.get(npc.id), elapsed);
      const travel = pose.progress;
      const offset = noise(npc.id + 82);
      const footOffset = mix(occupied.has(action?.from) ? 14 : 5, occupied.has(npc.tile) ? 14 : 5, travel);
      const flip = facing.get(npc.id);
      const tool = working ? toolRows[action.action] : undefined;
      const frames = working ? workFrames[action.action] ?? [12] : [12];
      const kind = moving && travel < 1 ? pose.frame :
        tool !== undefined ? tool + Math.min(3, Math.floor(elapsed * 4)) :
          frames[Math.min(frames.length - 1, Math.floor(elapsed * frames.length))];
      const clay = woodcuttersAndFarmers.has(npc.role);
      const atlas = tool === undefined ? (clay ? assets.clay : assets.people) : (clay ? assets.workClay : assets.work);
      const bob = moving ? pose.bob : 0;
      return {
        npc, kind, atlas, flip, bob, action, size: npc.age >= 55 ? 36 : 39,
        x: mix(fx, tx, travel) + (offset - .5) * 21,
        y: mix(fy, ty, travel) + footOffset + offset * 7,
      };
    }

    function drawResident(item) {
      const { kind, x, y, size, npc, atlas } = item;
      shadow(pen, x, y, size * .55, lighting.sun);
      if (npc.id === person) {
        pen.beginPath();
        pen.ellipse(x, y, 10, 4, 0, 0, 2 * Math.PI);
        pen.strokeStyle = '#fcf2ce';
        pen.lineWidth = 1.55;
        pen.stroke();
      }
      const breathing = item.action?.kind === 'work' && (item.action.action === 'rest' || item.action.action === 'meal');
      const sway = breathing && !motion.matches ? Math.sin(elapsed * Math.PI * 2) * .025 : 0;
      sprite(pen, atlas, kind, x, y - item.bob, size, item.flip, sway);
      hits.push(item);
    }

    function drawEffect() {
      if (!committedEffect || motion.matches || elapsed >= 1) return;
      const [x, y] = centers[committedEffect.at];
      const strength = Math.sin(elapsed * Math.PI) * .5;
      const radius = 10 + elapsed * 33;
      const water = committedEffect.action === 'jar';
      pen.save();
      pen.translate(x, y);
      pen.scale(1, .48);
      const ink = pen.createRadialGradient(0, 0, radius * .6, 0, 0, radius);
      ink.addColorStop(0, 'transparent');
      ink.addColorStop(.8, 'rgba(' + (water ? '172, 214, 211, ' : '232, 186, 101, ') + strength + ')');
      ink.addColorStop(1, 'transparent');
      pen.fillStyle = ink;
      pen.fillRect(-radius, -radius, radius * 2, radius * 2);
      pen.restore();
    }

    function drawGrid() {
      pen.lineWidth = .7;
      pen.strokeStyle = '#e9e5b646';
      if (grid) for (const tile of state.world.tiles) {
        pathTile(tile.id);
        pen.stroke();
      }
      if (selection !== null && person === null) {
        pathTile(selection);
        pen.fillStyle = '#f9eec227';
        pen.fill();
        pen.strokeStyle = '#fcf3cddc';
        pen.lineWidth = 1.4;
        pen.stroke();
      }
    }

    function paint() {
      if (!state || !assets || document.hidden) return;
      prepareScene();
      const visualTime = state.tick + elapsed - 1;
      pen.drawImage(terrain.canvas, 0, 0);
      prepareGround();
      pen.drawImage(groundOverlay, 0, 0);
      terrainArt.drawWater(pen, terrain.water, visualTime);
      if (grid || selection !== null && person === null) drawGrid();
      drawEffect();

      const people = state.npcs.map(resident).sort(orderByFoot);
      let first = 0;
      hits = [];
      for (let band = 0; band <= bandOf(height); band++) {
        const items = scene.groups.get(band);
        if (!people[first] || bandOf(people[first].y) !== band) {
          drawBand(band, items, visualTime);
          continue;
        }
        let end = first + 1;
        while (people[end] && bandOf(people[end].y) === band) end++;
        let index = 0;
        for (; first < end; first++) {
          const worker = people[first];
          while (items?.[index] && orderByFoot(items[index], worker) <= 0) drawObject(pen, items[index++], visualTime);
          drawResident(worker);
        }
        while (items?.[index]) drawObject(pen, items[index++], visualTime);
      }

      if (lighting.dark > .01) {
        pen.fillStyle = 'rgba(20, 32, 59, ' + lighting.dark + ')';
        pen.fillRect(0, 0, width, height);
      }
      if (lighting.warm > .01) {
        pen.fillStyle = 'rgba(180, 113, 66, ' + lighting.warm + ')';
        pen.fillRect(0, 0, width, height);
      }

      if (hostItem) {
        const {x,y,size}=hostItem;
        pen.save();
        pen.beginPath();pen.ellipse(x,y+2,Math.max(9,size*.28),5,0,0,Math.PI*2);
        pen.strokeStyle='#f2d18e';pen.lineWidth=1.7;pen.stroke();
        pen.restore();
        label(pen,'깃든 사물',x,y+19,Math.max(10,labelScale*9),true);
      }
      if (plazaId !== null) {
        const [px,py] = centers[plazaId];
        label(pen, '공동 빈터', px, py + 22, Math.max(9, labelScale * 8));
      }
      const [ex, ey] = centers[state.world.entry];
      label(pen, '입구', ex, ey + 16, Math.max(10, labelScale * 8));
      const selected = hits.find((item) => item.npc.id === person);
      if (selected) {
        const { action, x, y, npc } = selected;
        const description = action?.kind === 'move' && elapsed < 1 ? '이동' :
          action?.kind === 'work' ? tasks[action.action] : '';
        label(pen, description ? npc.name + ' · ' + description : npc.name, x, y - 36, Math.max(11, labelScale * 11), true);
      }
    }

    function draw(next, tile, npc, speed) {
      if (next !== state) {
        facing.clear();
        previousFacing.clear();
        walkSegments.clear();
        trails.clear();
        trailTick = next.tick;
        groundOverlay = undefined;
        elapsed = 1;
        stamp = undefined;
        committedEffect = null;
      } else if (tick !== next.tick) {
        previousFacing = facing;
        facing = new Map();
        elapsed = speed && !motion.matches && next.tick === tick + 1 ? 0 : 1;
        stamp = undefined;
        committedEffect = elapsed === 0 ? latestEffect(next) : null;
        const segments = new Map();
        if (elapsed === 0) for (const worker of next.npcs) {
          const action = worker.last;
          if (action?.tick !== next.tick || action.kind !== 'move') continue;
          const [fx, fy] = centers[action.from];
          const [tx, ty] = centers[action.to];
          segments.set(worker.id, nextWalk(walkSegments.get(worker.id), next.tick,
            action.from, action.to, Math.hypot(tx - fx, ty - fy)));
        }
        walkSegments = segments;
      }
      if (!speed || motion.matches) {
        walkSegments.clear();
        elapsed = 1;
        stamp = undefined;
        committedEffect = null;
      }
      if (next !== state || tick !== next.tick) {
        lighting = lightAt(next.tick);
        for (const worker of next.npcs) {
          const turn = worker.last?.tick === next.tick && worker.last.kind === 'move';
          const from = turn ? centers[worker.last.from][0] : 0;
          const to = turn ? centers[worker.last.to][0] : 0;
          facing.set(worker.id, from === to ? previousFacing.get(worker.id) ?? noise(worker.id + 82) < .5 : to < from);
        }
      }
      if (trailTick !== next.tick) {
        // Only the latest committed move is observable, even after a multi-tick jump.
        // Never infer intermediate routes or persist rendering data into a save.
        for (const worker of next.npcs) {
          if (recordTrail(trails, next.world, worker.last, next.tick)) groundOverlay = undefined;
        }
        trailTick = next.tick;
      }
      state = next;
      tick = next.tick;
      selection = tile;
      person = npc;
      paint();
    }

    function animate(time, speed, hidden) {
      if (hidden) needsVisiblePaint = true;
      else if (needsVisiblePaint) {
        needsVisiblePaint = false;
        paint();
      }
      const frameGap = lastFrame === undefined ? 0 : time - lastFrame;
      const delayed = frameGap > 1200;
      lastFrame = hidden || !speed ? undefined : time;
      if (hidden || !speed || motion.matches || delayed) {
        committedEffect = null;
        if (elapsed !== 1) {
          elapsed = 1;
          if (!hidden) paint();
        }
        stamp = undefined;
        paintTime = -Infinity;
        walkSegments.clear();
        quality = { hz: 60, bad: 0, good: 0 };
        paintCost = 0;
        return;
      }
      if (elapsed === 1 || !assets) return;
      if (frameGap > 0) quality = cadence(quality, frameGap, paintCost);
      if (stamp !== undefined) elapsed = clamp(elapsed + Math.max(0, time - stamp) * speed / 1000);
      stamp = time;
      if (time + 1.5 < paintTime && elapsed < 1) return;
      paintTime = nextDeadline(paintTime, time, quality.hz);
      const started = performance.now();
      paint();
      paintCost = performance.now() - started;
    }

    canvas.addEventListener('click', (event) => {
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      const bounds = canvas.getBoundingClientRect();
      const x = (event.clientX - bounds.left) * width / bounds.width;
      const y = (event.clientY - bounds.top) * height / bounds.height;
      const touch = event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents;
      const scale = bounds.width / width;
      const hitX = Math.max(10 * scale, touch ? 21 : 8);
      const hitY = Math.max(15 * scale, touch ? 22 : 10);
      if (hostItem && Math.abs(x-hostItem.x)*scale <= Math.max(22,hostItem.size*.30*scale) &&
          Math.abs(y-hostItem.y-13)*scale <= Math.max(12,10*scale)) {
        onTile(state.world.host,null);return;
      }
      let closest = 1;
      let selected;
      for (const hit of hits) {
        const distance = ((x - hit.x) * scale / hitX) ** 2 + ((y - hit.y + hit.size * .27) * scale / hitY) ** 2;
        if (distance <= closest) {
          closest = distance;
          selected = hit;
        }
      }
      if (selected) {
        onTile(selected.npc.tile, selected.npc.id);
        return;
      }
      const tile = centers.findIndex(([cx, cy]) => {
        const dx = Math.abs(x - cx);
        return dx <= stride / 2 && Math.abs(y - cy) / slope <= radius - dx / Math.sqrt(3);
      });
      if (tile >= 0) onTile(tile, null);
    });

    canvas.addEventListener('pointerdown', (event) => {
      suppressClick = false;
      if (event.pointerType !== 'mouse' || event.button !== 0 || zoomIndex <= 1) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: view.scrollLeft, top: view.scrollTop };
    });
    canvas.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (!suppressClick && Math.hypot(dx, dy) < 6) return;
      if (!canvas.hasPointerCapture(event.pointerId)) canvas.setPointerCapture(event.pointerId);
      suppressClick = true;
      view.dataset.dragging = '';
      view.scrollLeft = drag.left - dx;
      view.scrollTop = drag.top - dy;
    });
    for (const type of ['pointerleave', 'pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, (event) => {
        if (drag?.id !== event.pointerId) return;
        if (type === 'pointerleave' && canvas.hasPointerCapture(event.pointerId)) return;
        drag = undefined;
        delete view.dataset.dragging;
      });
    }

    function setZoom(index) {
      if (index === zoomIndex) return;
      const x = (view.scrollLeft + view.clientWidth / 2 - canvas.offsetLeft) / canvas.clientWidth;
      const y = (view.scrollTop + view.clientHeight / 2 - canvas.offsetTop) / canvas.clientHeight;
      zoomIndex = index;
      canvas.style.setProperty('--zoom', zoomLevels[index]);
      view.toggleAttribute('data-pan', index > 1);
      view.scrollLeft = canvas.offsetLeft + x * canvas.clientWidth - view.clientWidth / 2;
      view.scrollTop = canvas.offsetTop + y * canvas.clientHeight - view.clientHeight / 2;
      resizeSurface();
    }

    function focusTile(tile) {
      if (zoomIndex <= 1 || !centers[tile]) return;
      const [x, y] = centers[tile];
      view.scrollLeft = canvas.offsetLeft + x * canvas.clientWidth / width - view.clientWidth / 2;
      view.scrollTop = canvas.offsetTop + y * canvas.clientHeight / height - view.clientHeight / 2;
    }

    function toggleGrid() {
      grid = !grid;
      paint();
      return grid;
    }

    return {
      draw, animate, focusTile, toggleGrid,
      magnify: (change) => setZoom(Math.max(0, Math.min(zoomLevels.length - 1, zoomIndex + Math.sign(change)))),
      fit: () => setZoom(1),
    };
  }

  root.GiiSimMap = { create, motionMath: Object.freeze({ nextWalk, walkPose, cadence, nextDeadline }), groundMath: Object.freeze({ recordTrail, trailTier, buildingFrame, forestTier, shelterOcclusion, hostOcclusion, buildingAnchor, trailCurve }) };
})(globalThis, globalThis.GiiSimWorld, globalThis.GiiSim, globalThis.GiiV1Terrain);
