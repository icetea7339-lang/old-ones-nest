(function (root, geometry) {
  'use strict';

  const textureSize = 256;
  const material = { grass: 0, forest: 1, fertile: 2, river: 3, mountain: 4 };
  const pigments = [[1.02, 1.09, 1.07], [.96, 1.13, 1.29], [.95, .99, .97],
    [1, 1, 1], [.93, .97, .97]];
  const frameInk = [36, 46, 41];
  const wetEarth = [149, 137, 101];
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

  function placeProps(world, { centers, seed, ridges }) {
    const props = [];
    for (const { id, terrain } of world.tiles) {
      const [x, y] = centers[id];
      const seedDetail = id * 8;
      const tilt = variation(seed, seedDetail);
      const scale = variation(seed, seedDetail + 1);
      const offset = (variation(seed, seedDetail + 2) - .5) * 17;
      const add = (kind, dx, dy, size, ridge = false) => {
        props.push({ tile: id, kind, x: x + dx, y: y + dy, size, prop: true, ridge });
      };
      if (terrain === 'forest') {
        const stand = geometry.neighbors[id].filter((other) => world.tiles[other].terrain === 'forest').length;
        if (stand > 1 && scale > .26) add(tilt < .45 ? 1 : 19, tilt < .5 ? -12 : 12, -9, 28 + scale * 18);
        add(tilt < .55 ? 0 : 1, (tilt - .5) * 25, offset, 47 + scale * 31);
        if (stand > 1 && tilt > .38) add(tilt > .76 ? 18 : 16, tilt < .6 ? 12 : -13, 9, 18 + tilt * 10);
      } else if (terrain === 'mountain') {
        const joined = geometry.neighbors[id].some((other) => world.tiles[other].terrain === 'mountain');
        if (joined || tilt < .30) add(2, tilt < .5 ? -12 : 12, -12, 34 + tilt * 26);
        const rim = (tilt - .5) * 22;
        if (ridges && joined && scale > .24) add(0, rim, offset, 80 + scale * 28, true);
        else if (ridges && tilt < .77) add(1, rim, offset, 63 + scale * 26, true);
        else add(2, rim, offset, 50 + scale * 35);
        if (tilt > .47) add(18, tilt < .7 ? 14 : -14, 10, 17 + tilt * 12);
      } else if (terrain !== 'river') {
        const bank = geometry.banks(world, id)[0];
        if (bank !== undefined && tilt < .62) {
          const [waterX, waterY] = centers[bank];
          add(17, (waterX - x) * .29 + offset * .3, (waterY - y) * .29, 22 + scale * 16);
        } else if (scale > .37) {
          const kind = tilt < .38 ? 3 : tilt < .69 ? 16 : tilt < .89 ? 18 : 19;
          add(kind, (tilt - .5) * 25, offset, 17 + scale * 16);
        }
      }
    }
    return props;
  }

  function create(world, textures, projection) {
    const { centers, width, height, radius, slope } = projection;
    const canvas = surface(width, height);
    const pen = canvas.getContext('2d');
    const raster = pen.createImageData(width, height);
    const terrain = world.tiles.map((tile) => material[tile.terrain]);
    const river = riverShape(world, projection);
    const size = geometry.size;
    const stride = centers[1][0] - centers[0][0];
    const step = centers[size][1] - centers[0][1];
    const inverseSpread = 1 / ((radius * 2.12) ** 2);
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
        const wet = (1 - smooth(.3, 7.1, coast)) * .46;
        const landSample = (mirror(y * 1.12 + Math.sin(x * .037) * 8) * textureSize + mirror(x)) * 4;
        const waterSample = (mirror(y * 1.41 + x * .15) * textureSize + mirror(x * .92)) * 4;
        const light = 1.01 + .13 * relief + .044 * Math.sin(wx * .026 - wy * .048) +
          .024 * Math.cos(wx * .075 + wy * .062);
        const edge = smooth(-1, 29, Math.min(x, width - 1 - x)) * smooth(0, 49, y) * smooth(0, 18, height - 1 - y);
        const fade = interpolate(.03, 1, edge);
        const offset = (y * width + x) * 4;
        for (let channel = 0; channel < 3; channel++) {
          const ground = (textures[0][landSample + channel] * weights[0] + textures[1][landSample + channel] * weights[1] +
            textures[2][landSample + channel] * weights[2] + textures[4][landSample + channel] * weights[4]) / sum;
          const bank = interpolate(ground * light, wetEarth[channel], wet);
          const water = interpolate(interpolate(shallows[channel], deepWater[channel], depth),
            textures[material.river][waterSample + channel], .47);
          raster.data[offset + channel] = interpolate(frameInk[channel], interpolate(bank, water, coverage), fade);
        }
        raster.data[offset + 3] = 255;
      }
    }
    pen.putImageData(raster, 0, 0);
    return { canvas, props: placeProps(world, projection), water: river.ripples };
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

  root.GiiV1Terrain = { readTextures, create, drawWater };
})(globalThis, globalThis.GiiSimWorld);
