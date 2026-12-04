(function (root, geometry) {
  'use strict';

  const textureSize = 256;
  const material = { grass: 0, forest: 1, fertile: 2, river: 3, mountain: 4 };
  const pigments = [[1.02, 1.09, 1.07], [.96, 1.13, 1.29], [.95, .99, .97],
    [1, 1, 1], [.93, .97, .97]];
  const frameInk = [36, 46, 41];
  const wetEarth = [137, 126, 93];
  const sand = [187, 164, 117];
  const shorelineStone = [139, 137, 113];
  const shallows = [128, 146, 119];
  const deepWater = [48, 83, 90];
  const interpolate = (from, to, amount) => from + (to - from) * amount;
  const clamp = (value) => Math.max(0, Math.min(1, value));
  function smooth(start, end, value) {
    const ratio = clamp((value - start) / (end - start));
    return ratio * ratio * (3 - 2 * ratio);
  }

  function variation(seed, detail) {
    let bits = Math.imul((seed ^ Math.imul(detail + 1, 0x9e3779b9)) >>> 0, 0x45d9f3b);
    bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
    return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296;
  }

  function surface(width, height) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function readTextures(atlas, scree) {
    const context = surface(textureSize, textureSize).getContext('2d', { willReadFrequently: true });
    return pigments.map((pigment, index) => {
      const source = index === material.mountain ? scree : atlas;
      const left = source === scree ? 0 : index % 2 * 512;
      const top = source === scree ? 0 : (index >> 1) * 512;
      context.drawImage(source, left, top, 512, 512, 0, 0, textureSize, textureSize);
      const { data } = context.getImageData(0, 0, textureSize, textureSize);
      for (let offset = 0; offset < data.length; offset += 4) {
        for (let channel = 0; channel < 3; channel++) data[offset + channel] *= pigment[channel];
      }
      return data;
    });
  }

  function mirror(value) {
    const period = textureSize * 2;
    const phase = (Math.floor(value) % period + period) % period;
    return Math.min(phase, period - phase - 1);
  }

  function riverShape(world, { centers, width, height, radius, seed }) {
    const waterTiles = world.tiles.filter((tile) => tile.terrain === 'river');
    const far = geometry.size - 1;
    const waterOnEdge = (axis, edge) => waterTiles.filter(({ id }) => geometry.xy(id)[axis] === edge);
    const horizontal = waterOnEdge(0, 0).length > 0 && waterOnEdge(0, far).length > 0;
    const waterCenters = [...centers];
    for (const { id } of waterTiles) {
      const [first, second, more] = geometry.banks(world, id);
      if (second === undefined || more !== undefined || !geometry.adjacent(first, second) || geometry.border(id)) continue;
      // A transposed offset-hex elbow is one broad bend. Keep its actual center in the shallows.
      const [x, y] = centers[id];
      const [firstX, firstY] = centers[first];
      const [secondX, secondY] = centers[second];
      waterCenters[id] = [interpolate(x, (firstX + secondX) * .5, .22), interpolate(y, (firstY + secondY) * .5, .22)];
    }
    const halfWidth = (id) => radius * (.60 + .14 * variation(seed, id * 7 + 3));
    const segments = [];
    const add = ([x, y], [endX, endY], startWidth, endWidth) => {
      const dx = endX - x;
      const dy = endY - y;
      const length = Math.hypot(dx, dy);
      if (length) segments.push({ x, y, dx, dy, length, startWidth, endWidth });
    };

    for (const { id } of waterTiles) {
      const near = geometry.banks(world, id);
      const center = waterCenters[id];
      const bank = halfWidth(id);
      for (const other of near) {
        if (other <= id) continue;
        const end = waterCenters[other];
        const bend = (variation(seed, id * 144 + other) - .5) * 7;
        const mid = [(center[0] + end[0]) * .5 + bend, (center[1] + end[1]) * .5 - bend];
        const endBank = halfWidth(other);
        const midBank = .5 * (bank + endBank);
        add(center, mid, bank, midBank);
        add(mid, end, midBank, endBank);
      }
      if (!near.length) add(center, [center[0] + 1, center[1]], bank, bank);
    }

    for (const side of [0, far]) {
      const edge = waterOnEdge(horizontal ? 0 : 1, side);
      edge.sort((a, b) => geometry.banks(world, a.id).length - geometry.banks(world, b.id).length);
      if (!edge.length) continue;
      const { id } = edge[0];
      const [x, y] = centers[id];
      const outlet = horizontal ? (side === 0 ? [-20, y + 6] : [width + 20, y - 8]) :
        (side === 0 ? [x - 10, -20] : [x + 7, height + 20]);
      const bank = halfWidth(id);
      add([x, y], outlet, bank, bank * 1.08);
    }

    const bins = Array.from({ length: Math.ceil(height / 16) }, () => []);
    const ripples = [];
    segments.forEach((segment, index) => {
      const { x, y, dx, dy, length, startWidth, endWidth } = segment;
      const padding = Math.max(startWidth, endWidth) + 15;
      const low = Math.max(0, Math.floor((Math.min(y, y + dy) - padding) / 16));
      const high = Math.min(bins.length - 1, Math.floor((Math.max(y, y + dy) + padding) / 16));
      segment.left = Math.min(x, x + dx) - padding;
      segment.right = Math.max(x, x + dx) + padding;
      for (let row = low; row <= high; row++) bins[row].push(segment);
      const along = horizontal ? dx : dy;
      if (index % 2 || Math.abs(along) < length * .48) return;
      const sign = Math.sign(along);
      const offset = (variation(seed, index + 12273) - .5) * 11;
      const ux = sign * dx / length;
      const uy = sign * dy / length;
      ripples.push({ x: x + (sign < 0 ? dx : 0) - offset * uy, y: y + (sign < 0 ? dy : 0) + offset * ux,
        ux, uy, length, phase: variation(seed, index + 795), scale: .5 + variation(seed, index + 194) });
    });
    return { bins, ripples };
  }

  function waterDistance(segments, x, y) {
    let nearest = 15;
    let next = 15;
    for (const { x: startX, y: startY, dx, dy, length, left, right, startWidth, endWidth } of segments) {
      if (x < left || x > right) continue;
      const offsetX = x - startX;
      const offsetY = y - startY;
      const t = clamp((offsetX * dx + offsetY * dy) / (length * length));
      const distance = Math.hypot(offsetX - dx * t, offsetY - dy * t) - interpolate(startWidth, endWidth, t);
      if (distance < nearest) {
        next = nearest;
        nearest = distance;
      } else if (distance < next) {
        next = distance;
      }
    }
    const rounding = Math.max(0, 1 - (next - nearest) / 9);
    return nearest - rounding * rounding * 2.25;
  }

  // Ground anchors stay inside their real tiles and on the painted dry bank.
  // Each forest/rock group uses the neighbouring terrain to choose its density
  // and silhouette. The random stream here is exclusively visual.
  function placeProps(world, { centers, seed, ridges, radius, slope, width, height }, landAlpha) {
    const props = [];
    const inTile = (dx, dy) => Math.abs(dx) <= Math.sqrt(3) * radius / 2 &&
      Math.abs(dy) / slope <= radius - Math.abs(dx) / Math.sqrt(3);
    const dry = (x, y) => {
      const ix = Math.round(x), iy = Math.round(y);
      return ix >= 0 && ix < width && iy >= 0 && iy < height &&
        (!landAlpha || landAlpha[(iy * width + ix) * 4 + 3] >= 125);
    };
    for (const { id, terrain } of world.tiles) {
      if (terrain === 'river') continue;
      const [x, y] = centers[id];
      const detail = id * 32;
      const roll = n => variation(seed, detail + n);
      const adjacent = geometry.neighbors[id];
      const same = adjacent.filter(n => world.tiles[n].terrain === terrain);
      const banks = geometry.banks(world, id);
      const tilt = roll(0), scale = roll(1);
      const add = (kind, dx, dy, size, ridge = false) => {
        // Try the requested natural cluster position, then move toward its
        // actual tile centre. Never place an anchor on the visible river.
        for (const shift of [1, .65, .3, 0]) {
          const a = dx * shift, b = dy * shift;
          if (!inTile(a, b) || !dry(x + a, y + b)) continue;
          props.push({ tile: id, kind, x: x + a, y: y + b, size, prop: true, ridge });
          return true;
        }
        return false;
      };
      const toward = same.length ? centers[same[Math.floor(roll(5) * same.length)]] : [x, y];
      const vx = toward[0] - x, vy = toward[1] - y;
      if (terrain === 'forest') {
        // Taller interior canopy, lighter outer edge; stagger the small trees.
        const dense = same.length >= 3;
        const primary = (dense ? 58 : 44) + scale * 24;
        add(tilt < .57 ? 0 : 1, vx * .20 + (roll(2) - .5) * 12,
          vy * .18 - 3 + (roll(3) - .5) * 10, primary);
        if (same.length && (dense || roll(6) > .4)) {
          add(roll(7) < .55 ? 0 : 19, -vx * .26 + (roll(8) - .5) * 9,
            -vy * .23 - 7, 29 + roll(9) * 20);
        }
        if (roll(10) > (dense ? .32 : .6)) {
          add(roll(11) < .65 ? 16 : 19, (roll(12) - .5) * 28, 8 + roll(13) * 7, 15 + roll(14) * 11);
        }
      } else if (terrain === 'mountain') {
        // Adjacent rocky ground reads as linked foothills, with a low shoulder
        // and a larger ridge following the neighbouring mountain direction.
        const linked = same.length > 0;
        const primary = linked ? 82 + scale * 30 : 57 + scale * 22;
        add(ridges ? (linked || tilt > .55 ? 0 : 1) : 2,
          vx * .25 + (roll(2) - .5) * 8, vy * .20 - 5, primary, ridges);
        if (linked || tilt > .6) {
          add(ridges ? 1 : 2, -vx * .22 + (roll(3) - .5) * 12,
            -vy * .20 + 7, 41 + roll(4) * 20, ridges);
        }
        if (roll(10) > .28) add(18, (roll(11) - .5) * 24, 13, 17 + roll(12) * 10);
      } else if (banks.length) {
        // Break up the shore with reeds, low stones and open sandy gaps.
        const bank = centers[banks[Math.floor(roll(5) * banks.length)]];
        const dx = bank[0] - x, dy = bank[1] - y;
        if (tilt < .62) add(17, dx * .29 + (roll(2) - .5) * 6, dy * .29, 20 + scale * 17);
        if (roll(8) > .48) add(18, dx * .15 - dy * .19, dy * .15 + dx * .14, 13 + roll(9) * 10);
      } else if (scale > .48) {
        // Leave genuine meadow openings, with fewer isolated ornamental props.
        const kind = tilt < .45 ? 3 : tilt < .78 ? 16 : tilt < .92 ? 18 : 19;
        add(kind, (roll(2) - .5) * 32, (roll(3) - .5) * 23, 16 + scale * 13);
      }
    }
    return props;
  }

  function create(world, textures, projection) {
    const { centers, width, height, radius, slope } = projection;
    const canvas = surface(width, height);
    const pen = canvas.getContext('2d');
    const raster = pen.createImageData(width, height);
    const landMask = surface(width, height);
    const maskPen = landMask.getContext('2d');
    const mask = maskPen.createImageData(width, height);
    const terrain = world.tiles.map((tile) => material[tile.terrain]);
    const river = riverShape(world, projection);
    const size = geometry.size;
    const stride = centers[1][0] - centers[0][0];
    const step = centers[size][1] - centers[0][1];
    const inverseSpread = 1 / ((radius * 2.34) ** 2);
    const weights = new Float32Array(pigments.length);
    const [startX, startY] = centers[0];
    const [endX, endY] = centers[centers.length - 1];
    const centerXs = Float32Array.from(centers, ([x]) => x);
    const centerYs = Float32Array.from(centers, ([, y]) => y);

    for (let y = 0; y < height; y++) {
      const flows = river.bins[y >> 4];
      for (let x = 0; x < width; x++) {
        // Bend pigment boundaries in projected space without changing tile hit targets.
        const wx = x + 5.8 * Math.sin(x * .047 + y * .031) + 2.3 * Math.sin(y * .135);
        const wy = y + 4.7 * Math.sin(y * .057 - x * .039) + 1.8 * Math.cos(x * .153);
        const groundX = Math.max(startX - 14, Math.min(endX + 14, wx));
        const groundY = Math.max(startY - 16, Math.min(endY + 12, wy));
        const row = Math.round((groundY - startY) / step);
        let sum = 0;
        let relief = 0;
        weights.fill(0);
        for (let r = Math.max(0, row - 2); r < Math.min(size, row + 3); r++) {
          const column = Math.round((groundX - centerXs[r * size]) / stride);
          for (let c = Math.max(0, column - 2); c < Math.min(size, column + 3); c++) {
            const id = r * size + c;
            const kind = terrain[id];
            if (kind === material.river) continue;
            const dx = groundX - centerXs[id];
            const dy = (groundY - centerYs[id]) / slope;
            const reach = Math.max(0, 1 - (dx * dx + dy * dy) * inverseSpread);
            const weight = reach ** 3;
            weights[kind] += weight;
            sum += weight;
            if (kind === material.mountain) relief -= (dx + dy * .73) * weight / radius;
          }
        }
        if (sum < .0001) {
          const edgeRow = Math.max(0, Math.min(size - 1, row));
          const closest = Math.round((groundX - centerXs[edgeRow * size]) / stride);
          const edgeColumn = Math.max(0, Math.min(size - 1, closest));
          const kind = terrain[edgeRow * size + edgeColumn];
          weights[kind === material.river ? material.fertile : kind] = 1;
          sum = 1;
        }

        const coast = waterDistance(flows, x, y) + 1.8 * Math.sin(wx * .22 + wy * .115) +
          1.15 * Math.sin(wy * .41 - wx * .18);
        const coverage = 1 - smooth(-1, 1.2, coast);
        const depth = 1 - smooth(-13, -1, coast);
        const wet = (1 - smooth(.3, 6.5, coast)) * .55;
        // Local sandy shelves and pebble tones are pigment only, not new land.
        const bar = smooth(-.25, .75, Math.sin(wx * .045 + wy * .033) + .38 * Math.sin(wy * .13));
        const sandWeight = smooth(.9, 3, coast) * (1 - smooth(4, 12, coast)) * bar * .75;
        const gravelWeight = smooth(.15, .85, Math.sin(wx * .27 - wy * .18)) * (1 - smooth(2, 7, coast)) * smooth(-.3, 1.3, coast) * .23;
        const landSample = (mirror(y * 1.12 + Math.sin(x * .037) * 8) * textureSize + mirror(x)) * 4;
        const waterSample = (mirror(y * 1.41 + x * .15) * textureSize + mirror(x * .92)) * 4;
        const canopy = weights[material.forest] / sum;
        const rock = weights[material.mountain] / sum;
        const broadLight = Math.sin(wx * .014 - wy * .022 + projection.seed % 13) * .045;
        const light = 1.025 + .20 * relief - .14 * canopy + broadLight +
          .050 * Math.sin(wx * .026 - wy * .048) + .030 * Math.cos(wx * .075 + wy * .062) +
          rock * .025 * Math.sin(wx * .18 + wy * .11);
        const edge = smooth(-1, 29, Math.min(x, width - 1 - x)) * smooth(0, 49, y) * smooth(0, 18, height - 1 - y);
        const fade = interpolate(.03, 1, edge);
        const offset = (y * width + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const ground = (textures[0][landSample + channel] * weights[0] + textures[1][landSample + channel] * weights[1] +
            textures[2][landSample + channel] * weights[2] + textures[4][landSample + channel] * weights[4]) / sum;
          const soil = interpolate(ground * light, sand[channel], sandWeight);
          const gravel = interpolate(soil, shorelineStone[channel], gravelWeight);
          const bank = interpolate(gravel, wetEarth[channel], wet);
          const water = interpolate(interpolate(shallows[channel], deepWater[channel], depth),
            textures[material.river][waterSample + channel], .47);
          raster.data[offset + channel] = interpolate(frameInk[channel], interpolate(bank, water, coverage), fade);
        }
        raster.data[offset + 3] = 255;
        // Settlement overlays respect the actual painted bank, not a hex boundary.
        mask.data[offset + 3] = Math.round(255 * smooth(1.5, 5.5, coast) * edge);
      }
    }
    pen.putImageData(raster, 0, 0);
    maskPen.putImageData(mask, 0, 0);
    return { canvas, landMask, props: placeProps(world, projection, mask.data), water: river.ripples };
  }

  function drawWater(pen, ripples, time) {
    pen.save();
    pen.strokeStyle = '#d5ded0';
    pen.lineWidth = .7;
    pen.lineCap = 'round';
    for (const { x, y, ux, uy, length, phase, scale } of ripples) {
      // Soft glints drift downstream solely on real river links.
      const progress = (phase + time * .12) % 1;
      const advance = progress * length;
      const sx = x + ux * advance;
      const sy = y + uy * advance;
      const fade = Math.sin(progress * Math.PI);
      pen.globalAlpha = fade * .27;
      pen.beginPath();
      pen.moveTo(sx - ux * scale * 5, sy - uy * scale * 5);
      pen.quadraticCurveTo(sx + uy * .9, sy - ux * .9, sx + ux * scale * 4, sy + uy * scale * 4);
      pen.stroke();
    }
    pen.restore();
  }

  root.GiiV1Terrain = { readTextures, create, drawWater, placeProps };
})(globalThis, globalThis.GiiSimWorld);
