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

    Promise.all(['terrain', 'scree', 'objects', 'people', 'people-clay', 'people-work', 'people-work-clay', 'ridges'].map(image))
      .then(([ground, scree, objects, people, clay, work, workClay, ridges]) => {
        assets = { textures: terrainArt.readTextures(ground, scree), objects, people, clay, work, workClay, ridges };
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
      }
      if (scene && preparedTick === state.tick) return;
      preparedTick = state.tick;
      const gifts = state.world.tiles.filter((tile) => tile.giftFood || tile.cache);
      const key = JSON.stringify([
        lighting.sun, state.player.form,
        state.structures.map(({ tile, kind, left, stage, ready }) =>
          [tile, kind, left, stage, stage === 'growing' ? Math.ceil((ready - state.tick) / 3) : null]),
        gifts.map(({ id, giftFood, cache }) => [id, Boolean(giftFood), Boolean(cache)]),
      ]);
      if (scene?.key === key) return;

      occupied = new Set([state.world.host, ...state.structures.map((item) => item.tile)]);
      const objects = terrain.props.filter((item) => !occupied.has(item.tile));
      for (const building of state.structures) {
        const [x, y] = centers[building.tile];
        const field = building.kind === 'field';
        const kind = field ? (building.left ? 11 : { bare: 8, growing: 9, ripe: 10 }[building.stage]) :
          (building.left ? 6 : 4) + Number(building.kind === 'store');
        const reveal = building.left ? 1 - .38 * building.left / root.GiiSimAI.work[building.kind] : 1;
        const growth = building.stage === 'growing' ? 1 - Math.ceil((building.ready - state.tick) / 3) / 5 : 1;
        objects.push({ kind, x, y: y + 4, size: field ? 62 : 73, reveal, growth });
      }
      const [hx, hy] = centers[state.world.host];
      objects.push({ kind: { stone: 12, jar: 13, pine: 14 }[state.player.form], x: hx, y: hy, size: 53 });
      for (const tile of gifts) {
        const [x, y] = centers[tile.id];
        objects.push({ kind: tile.cache ? 13 : 15, x: x + 13, y: y + 9, size: 20 });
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

    function drawObject(context, item, time) {
      const { x, y, size, kind, growth, reveal } = item;
      const smallProp = item.prop && (kind === 3 || kind >= 16);
      if (!smallProp) shadow(context, x, y, size * .82, lighting.sun);
      if (growth < 1) {
        sprite(context, assets.objects, 8, x, y, size);
        context.globalAlpha = growth;
      }
      const sway = time !== undefined && !motion.matches && scene.reeds.has(item) ? Math.sin(time * .75 + x) * .025 : 0;
      sprite(context, item.ridge ? assets.ridges : assets.objects, kind, x, y, size, false, sway, reveal);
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
        npc, kind, atlas, flip, bob, action, size: npc.age >= 55 ? 49 : 52,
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

  root.GiiSimMap = { create, motionMath: Object.freeze({ nextWalk, walkPose, cadence, nextDeadline }) };
})(globalThis, globalThis.GiiSimWorld, globalThis.GiiSim, globalThis.GiiV1Terrain);
