(() => {
  'use strict';

  const map = GiiSimWorld;
  const ai = GiiSimAI;
  const sim = GiiSim;
  const storage = GiiSimStorage;
  const byId = (id) => document.getElementById(id);
  const slot = storage.slot(() => localStorage);
  const rngSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];
  const terrain = { grass: '초원', forest: '숲', mountain: '산', river: '강', fertile: '비옥한 땅' };
  const forms = { stone: '돌', pine: '소나무', jar: '깨진 항아리' };
  const resources = { food: '식량', water: '물', wood: '목재' };
  const roles = { woodcutter: '나무꾼', herbalist: '약초꾼', farmer: '농부', wanderer: '떠돌이' };
  const traits = { curious: '호기심', careful: '신중함', diligent: '부지런함', wary: '의심' };
  const purposes = { water: '물을 찾으러', gather: '채집하러', settle: '살 곳을 찾으러' };
  const needs = { hunger: '허기', thirst: '갈증', tired: '피로' };
  const places = { hut: '움막', field: '밭', store: '공동 창고' };
  const tasks = {
    rest: '잠들기', forage: '채집', wood: '나무 베기', draw: '물 뜨기', meal: '식사', drink: '물 마시기',
    sow: '밭 갈고 씨 뿌리기', reap: '수확', hut: '움막 짓기', field: '밭 만들기', store: '공동 창고 짓기',
    deposit: '창고에 맡기기', withdraw: '창고에서 꺼내기', observe: '깃든 곳 살피기', wait: '기다리기', leave: '떠나기',
  };
  const reasons = {
    thirst: '목이 마릅니다.', hunger: '배가 고픕니다.', tired: '피로가 쌓였습니다.', night: '밤이 깊어 쉬려고 합니다.',
    site: '하던 공사를 이어갑니다.', shelter: '물과 먹을거리가 가까운 곳에 살려고 합니다.', field: '먹을거리를 기를 자리가 필요합니다.',
    sow: '밭이 비어 다시 씨를 뿌립니다.', reap: '곡식이 익었습니다.', store: '정착민이 모여 물자를 보관할 곳이 필요합니다.',
    share: '가방의 여분을 함께 쓰려고 합니다.', purposeWater: '마실 물을 구하러 이곳에 왔습니다.',
    purposeGather: '먹을거리를 채집하러 이곳에 왔습니다.', stock: '가방에 필요한 물자를 마련합니다.',
    curious: '어떤 사물인지 궁금합니다.', visitEnd: '머무를 때가 지나 돌아갑니다.',
    shortage: '허기나 갈증을 해결하지 못해 떠납니다.', noRoute: '쓸 수 있는 자원이나 길을 찾지 못했습니다.', wait: '급한 일이 없어 잠시 주변을 살핍니다.',
  };
  const names = { rustle: '기척 보이기', warmth: '온기 전하기', fruit: '가지의 열매', jar: '물 모으기', host: '깃든 사물 살피기' };
  const unavailable = {
    pending: '다음 틱에 처리할 행동이 있습니다.', energy: '영력이 부족합니다.',
    target: '깃든 곳이나 이웃 타일에 피로한 주민이 없습니다.', capacity: '사물이 내놓을 수 있는 양이 가득 찼습니다.',
  };
  const errors = {
    corrupt: ['저장을 읽을 수 없습니다', '손상되었거나 다른 규칙의 저장입니다. 원본을 내려받거나 확인한 뒤 초기화할 수 있습니다.'],
    conflict: ['다른 탭에서 저장이 바뀌었습니다', '시간을 멈췄습니다. 이 탭의 미저장 진행을 버리고 최신 저장을 불러올 수 있습니다.'],
    read: ['저장 공간을 열 수 없습니다', '브라우저가 저장 공간을 열 수 있을 때 다시 불러와 주세요.'],
    write: ['저장을 확인할 수 없습니다', '시간을 멈췄습니다. 같은 세계 상태로 쓰기를 다시 확인합니다.'],
    invalid: ['세계 상태를 확인할 수 없습니다', '시간을 멈췄습니다. 마지막 저장을 불러올 수 있습니다.'],
  };

  let world = slot.initial ?? (slot.problem ? null : sim.newWorld(rngSeed()));
  let tile = world?.world.host ?? null;
  let person = null;
  let initialTiles = null;
  let initialPlaza = null;
  let initialPeople = '';
  let journalEvent = null;
  let invalid = false;
  let viewDirty = false;

  const clock = GiiSimClock.create(advance);
  byId('inspector').open = matchMedia('(min-width: 820px)').matches;
  const renderer = GiiSimMap.create(byId('map'), (id, resident) => {
    if (!world) return;
    tile = id;
    person = resident;
    if (resident !== null) byId('inspector').open = true;
    render();
  }, tasks);

  function el(tag, content, style) {
    const node = document.createElement(tag);
    if (Array.isArray(content)) node.append(...content);
    else if (content !== undefined) node.textContent = content;
    if (style) node.className = style;
    return node;
  }

  function button(label, action) {
    const control = el('button', label);
    control.type = 'button';
    control.addEventListener('click', action);
    return control;
  }

  function set(id, text) {
    const node = byId(id);
    if (node.textContent !== text) node.textContent = text;
  }

  function time(tick) {
    const { day, hour, minute } = sim.dayTime(tick);
    const digits = (value) => String(value).padStart(2, '0');
    return day + '일째 ' + digits(hour) + ':' + digits(minute);
  }
  const personName = (npc) => npc.name + ' #' + npc.id;
  const coord = (id) => map.xy(id).map((axis) => axis + 1).join('·');
  const tileName = (id) => (id === ai.plaza(world) ? '공동 빈터' : terrain[world.world.tiles[id].terrain]) + ' ' + coord(id);
  const countStock = (stock) => map.keys.map((key) => resources[key] + ' ' + stock[key]).join(' · ');

  function notifyProblem() {
    clock.setSpeed(0);
    render();
    byId('problem-title').focus();
    return false;
  }

  function persist() {
    if (!world || slot.problem || invalid) return false;
    if (!slot.write(world)) return notifyProblem();
    return true;
  }

  function advance() {
    if (!slot.check()) return notifyProblem();
    const checkpoint = sim.step(world);
    if (!storage.valid(world)) {
      invalid = true;
      return notifyProblem();
    }
    if ((checkpoint || world.tick % 5 === 0) && !persist()) return false;
    viewDirty = true;
    return true;
  }

  function mount(state) {
    world = state;
    tile = state?.world.host ?? null;
    person = null;
    initialTiles = null;
    initialPeople = '';
    journalEvent = null;
    render();
  }

  function reload() {
    clock.setSpeed(0);
    invalid = false;
    const state = slot.load();
    mount(state ?? (slot.problem ? null : sim.newWorld(rngSeed())));
  }

  function retry() {
    if (slot.retry() && !world) mount(sim.newWorld(rngSeed()));
    else render();
  }

  function exportRaw() { downloadSave(slot.raw, 'gii.sim.v1.txt'); }

  function downloadSave(raw, filename) {
    if (typeof raw !== 'string') return;
    const url = URL.createObjectURL(new Blob([raw], { type: 'text/plain;charset=utf-8' }));
    const link = el('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function confirm(title, text, label, confirmAction) {
    const modal = byId('confirm');
    set('confirm-title', title);
    set('confirm-text', text);
    const accept = byId('accept');
    accept.textContent = label;
    accept.onclick = () => {
      modal.close();
      confirmAction();
    };
    modal.showModal();
    byId('cancel').focus();
  }

  function recover() {
    const problem = invalid ? 'invalid' : slot.problem;
    const panel = byId('problem');
    panel.hidden = !problem;
    if (!problem) return;
    const [title, message] = errors[problem];
    set('problem-title', title);
    set('problem-text', message);
    const actions = byId('problem-actions');
    actions.replaceChildren();
    if (problem === 'corrupt') {
      actions.append(button('원본 내려받기', exportRaw), button('저장 초기화', () =>
        confirm('손상된 저장을 지울까요?', '먼저 원본을 파일로 내려받을 수 있습니다.', '초기화', () => {
          if (slot.resetCorrupt()) mount(sim.newWorld(rngSeed()));
          else notifyProblem();
        })));
    } else if (problem === 'write') actions.append(button('저장 다시 시도', retry));
    else actions.append(button('마지막 저장 불러오기', reload));
  }

  function statList(stock) {
    return el('dl', map.keys.map((key) => el('div', [el('dt', resources[key]), el('dd', stock[key])])), 'stats');
  }

  function needList(npc) {
    return el('dl', sim.needs.map((key) => {
      const bar = el('progress', undefined, 'gauge');
      bar.max = 100;
      bar.value = npc.needs[key];
      bar.setAttribute('aria-label', needs[key]);
      return el('div', [el('dt', needs[key]), bar, el('dd', npc.needs[key])]);
    }), 'stats');
  }

  function personDetails(npc) {
    const p = ai.profile(world, npc);
    const level = value => value >= 70 ? '높음' : value >= 45 ? '보통' : '낮음';
    const action = npc.task?.kind ?? npc.last?.action;
    const to = npc.task?.target;
    const moving = npc.last?.kind === 'move';
    const reason = reasons[npc.reason] ?? '이곳에 방금 들어왔습니다.';
    const content = [
      el('h3', personName(npc)),
      el('p', [npc.age + '세', roles[npc.role], npc.settled ? '정착민' : '방문자',
        ...npc.traits.map((trait) => traits[trait])].join(' · ')),
      el('p', '방문 목적 · ' + purposes[npc.purpose] + ' 왔습니다.'),
      el('p', (moving ? '이동 · ' : '행동 · ') + (tasks[action] ?? '입장') + (to === undefined ? '' : ' → ' + tileName(to))),
      el('p', reason),
      el('p', '현재 ' + tileName(npc.tile) + (npc.home === null ? '' : ' · 거처 ' + tileName(npc.home))),
      el('h3', '개인 성향'),
      el('p', '부지런함 ' + p.diligence + ' · 신중함 ' + p.caution +
        ' · 호기심 ' + p.curiosity + ' · 사교성 ' + p.sociability),
      el('p', '사교성 ' + level(p.sociability) + ' · ' + (p.wake <= 6 ? '아침형' : '늦은 기상형') +
        ' · 보통 ' + p.wake + '시 기상 / ' + p.sleep + '시 취침'),
      el('p', '선호 비축량 · 식량 ' + p.foodTarget + ' / 물 ' + p.waterTarget + ' / 목재 ' + p.woodTarget),
      el('p', action === 'wait' && npc.settled ?
        (npc.tile === ai.plaza(world) ? '공동 빈터에서 한가롭게 시간을 보냅니다.' :
         npc.tile === npc.home ? '거처에서 조용히 쉬고 있습니다.' : '잠시 주변을 살핍니다.') :
        '생활 시간과 행동은 욕구 및 진행 중인 일에 따라 달라집니다.'),
      needList(npc),
      el('h3', '가방'), statList(npc.bag),
    ];
    const feeling = ai.emotion(world,npc);
    content.push(el('h3','감정과 인간관계'),el('p','기분 '+feeling.mood+' / 100 · 외로움 '+feeling.loneliness+' / 100'));
    const ties = ai.relationships(world,npc).sort((a,b)=>b.bond-a.bond);
    if (ties.length) content.push(el('ul',ties.map(r=>{
      const other=world.npcs.find(n=>n.id===r.peer);
      const bond=r.bond>=60?'절친':r.bond>=20?'친구':r.bond<=-20?'불편한 사이':'아는 사이';
      return el('li',(other?personName(other):'#'+r.peer)+' · '+bond+' ('+r.bond+') · 교류 '+r.meetings+'회 / 도움 '+r.help+'회 / 다툼 '+r.conflicts+'회');
    })));
    else content.push(el('p','아직 다른 주민과 교류한 기억이 없습니다.'));
    if (npc.memories.length) {
      content.push(el('h3', '기억'), el('ul', npc.memories.slice(-6).reverse().map((entry) =>
        el('li', time(entry.tick) + ' · ' + names[entry.action] + ' · ' + (entry.kind === 'used' ? '이용함' : '관찰함')))));
    }
    return content;
  }

  function tileDetails(id) {
    const item = ai.building(world, id);
    const spot = world.world.tiles[id];
    const details = [el('h3', tileName(id)), statList({ ...spot.resources, water: spot.resources.water + spot.cache })];
    if (id === world.world.host) details.push(el('p', forms[world.player.form] + '에 깃들어 있습니다.'));
    if (id === world.world.entry) details.push(el('p', '밖에서 오는 사람은 이 입구로 들어옵니다.'));
    if (id === ai.plaza(world)) details.push(el('p', '첫 주거지 곁에 마련한 공동 빈터입니다. 여유가 있는 정착민이 찾아오며 건축 부지로 쓰지 않습니다.'));
    if (spot.terrain === 'forest') details.push(el('p', '남은 목재량에 따라 숲이 성기거나 무성해집니다. 나무는 시간이 지나면 다시 자랍니다.'));
    if (spot.terrain === 'river') details.push(el('p', '사람은 강에 들어가지 않고 이웃 육지에서 물을 뜹니다.'));
    if (spot.terrain === 'mountain') details.push(el('p', '이 산은 걸어서 지날 수 없습니다.'));
    if (spot.cache) details.push(el('p', '항아리가 모은 물 ' + spot.cache));
    if (spot.giftFood) details.push(el('p', '가지에서 난 열매 ' + spot.giftFood));
    if (item) {
      const title = places[item.kind];
      if (item.left) details.push(el('p', title + ' 공사 · ' + (ai.work[item.kind] - item.left) + '/' + ai.work[item.kind] + ' 작업'));
      else if (item.kind === 'field') {
        const tending = world.npcs.some((npc) => npc.tile === id && npc.task?.kind === 'sow');
        const stage = item.stage === 'growing' ? '자라는 중 · ' + (item.ready - world.tick) + '틱 남음' :
          item.stage === 'ripe' ? '수확 가능' : tending ? '땅을 갈고 씨를 뿌리는 중' : '씨 뿌리기 전';
        details.push(el('p', title + ' · ' + stage));
      } else if (item.kind === 'store') details.push(el('h3', title), statList(item.stock));
      else {
        const owner = world.npcs.find((npc) => npc.id === item.owner);
        details.push(el('p', owner ? personName(owner) + '의 움막' : '비어 있는 움막'));
      }
    }
    const there = world.npcs.filter((npc) => npc.tile === id);
    if (there.length) details.push(el('p', '이곳에 있는 주민 · ' + there.map(personName).join(', ')));
    return details;
  }

  function selectors() {
    const tiles = byId('tiles');
    const select = byId('people');
    const center = ai.plaza(world);
    if (initialTiles !== world.world || initialPlaza !== center) {
      initialTiles = world.world;
      initialPlaza = center;
      tiles.replaceChildren(...world.world.tiles.map(({ id }) => {
        const option = el('option', tileName(id));
        option.value = id;
        return option;
      }));
    }
    const ids = world.npcs.map(({ id }) => id).join(',');
    if (initialPeople !== ids || !select.options.length) {
      initialPeople = ids;
      const none = el('option', world.npcs.length ? '주민을 선택하세요' : '아직 주민이 없습니다');
      none.value = '';
      select.replaceChildren(none, ...world.npcs.map((npc) => {
        const option = el('option', personName(npc));
        option.value = npc.id;
        return option;
      }));
    }
    tiles.value = tile;
    select.value = person ?? '';
  }

  function powerInfo(action, buttonId, infoId) {
    const reason = sim.offer(world, action);
    const cooldown = world.player.cooldowns[action] - world.tick;
    const around = sim.nearby(world);
    const target = forms[world.player.form];
    const host = world.world.tiles[world.world.host];
    const descriptions = {
      rustle: '깃든 곳과 이웃 타일에 기척을 냅니다. 현재 이 범위에 ' + around.length + '명이 있습니다.',
      warmth: '범위 안에 있는 피로한 주민 ' + around.filter((npc) => npc.needs.tired > 0).length + '명의 피로를 최대 20 낮춥니다.',
      fruit: target + '가 있는 타일에 열매를 최대 2 늘립니다. 현재 열매 ' + host.giftFood + '/4.',
      jar: target + '가 있는 육지에 물을 최대 2 모읍니다. 현재 ' + host.cache + '/6.',
    };
    set(buttonId, names[action] + ' · 영력 ' + sim.powers[action].cost);
    byId(buttonId).disabled = Boolean(reason || slot.problem || invalid);
    const waiting = reason === 'cooldown' ? ' 다시 쓰려면 ' + cooldown + '틱이 남았습니다.' :
      unavailable[reason] ? ' ' + unavailable[reason] : ' 다시 쓰려면 6틱이 걸립니다.';
    set(infoId, descriptions[action] + waiting);
  }

  function eventText(entry) {
    const actor = entry.name ? entry.name + ' #' + entry.actor + ' · ' : '';
    const resource = resources[entry.resource];
    const amount = entry.amount;
    const place = places[entry.action];
    const power = names[entry.action];
    switch (entry.type) {
      case 'in': return actor + purposes[entry.purpose] + ' 입구로 들어왔습니다. 가방에 식량 2와 물 2를 가져왔습니다.';
      case 'route': return actor + tasks[entry.action] + ' · ' + reasons[entry.reason];
      case 'gather': return actor + resource + ' ' + amount + '을 가방에 넣었습니다.';
      case 'eat': return actor + '식량 1을 먹었습니다.';
      case 'drink': return actor + '물 1을 마셨습니다.';
      case 'sleep': return actor + '잠들었습니다. ' + reasons[entry.reason];
      case 'build': return actor + '목재 ' + amount + '을 써서 ' + place + ' 공사를 시작했습니다.';
      case 'built': return actor + place + ' 공사를 마쳤습니다.';
      case 'settle': return actor + '자신의 움막에 자리를 잡았습니다.';
      case 'plant': return actor + '밭을 갈고 씨를 뿌렸습니다.';
      case 'ripe': return coord(entry.at) + '의 밭에서 곡식이 익었습니다.';
      case 'harvest': return actor + '수확한 식량 ' + amount + '을 가방에 넣었습니다.';
      case 'deposit': return actor + '공동 창고에 ' + resource + ' ' + amount + '을 맡겼습니다.';
      case 'withdraw': return actor + '공동 창고에서 ' + resource + ' ' + amount + '을 꺼냈습니다.';
      case 'miracle': return power + (resource ? ' · ' + resource + ' ' + amount + ' 증가.' :
        ' · ' + amount + '명이 범위에 있었습니다.');
      case 'observe': return actor + power + ' · 직접 지켜봤습니다.';
      case 'use': return actor + power + ' · ' + (entry.action === 'warmth' ? '피로 ' + amount + ' 감소.' : amount + '만큼 얻었습니다.');
      case 'out': return actor + reasons[entry.reason] + ' 가지고 나간 것 · ' + countStock(entry.stock) + '.';
      case 'blocked': return power + ' · 조건이 바뀌어 영력을 쓰지 않았습니다.';
      case 'abandon': return place + ' 공사가 멈췄습니다. 이미 쓴 목재는 돌아오지 않습니다.';
      case 'talk': return actor + entry.peerName + ' #' + entry.peer + '와 이야기를 나눴습니다.';
      case 'help': return actor + entry.peerName + ' #' + entry.peer + '에게 ' + resource + ' 1을 나눠 주었습니다.';
      case 'dispute': return actor + entry.peerName + ' #' + entry.peer + '와 부족한 자원을 두고 다퉜습니다.';
      default: return '';
    }
  }

  function render() {
    viewDirty = false;
    recover();
    byId('world').hidden = !world;
    byId('new-world').disabled = Boolean(slot.problem || invalid);
    byId('save').disabled = !world || Boolean(slot.problem || invalid);
    byId('export-save').disabled = typeof slot.raw !== 'string';
    byId('export-legacy').disabled = !slot.legacyBackup;
    if (!world) return;
    const npc = world.npcs.find((npc) => npc.id === person);
    if (npc) tile = npc.tile;
    else person = null;

    const residents = world.npcs.filter((npc) => npc.settled).length;
    set('date', time(world.tick));
    set('presence', '방문자 ' + (world.npcs.length - residents) + ' · 정착민 ' + residents +
      ' · 건물 ' + world.structures.filter((item) => !item.left).length + (ai.plaza(world) !== null ? ' · 공동 빈터 1' : ''));
    set('region', world.world.name);
    set('seed', '시드 ' + world.seed);
    for (const button of document.querySelectorAll('[data-speed]')) {
      button.setAttribute('aria-pressed', String(+button.dataset.speed === clock.speed));
      button.disabled = Boolean(slot.problem || invalid);
    }
    const saved = slot.savedAt ? '저장 ' + new Date(slot.savedAt).toLocaleTimeString('ko-KR') : '아직 저장 전';
    const dirty = slot.savedRevision !== world.revision;
    const hint = !world.tick && !clock.speed ? ' · 1배를 누르면 시간이 흐릅니다.' : '';
    set('save-status', saved + (dirty && slot.savedAt ? ' · 미저장 진행 있음' : '') + hint);
    set('power-title', forms[world.player.form]);
    set('energy', '영력 ' + world.player.energy + '/10');
    set('power-note', world.pending ? names[world.pending.action] + ' · 예약됨. 다음 틱에 실행합니다.' :
      '정지 중에도 한 번 예약할 수 있습니다. 시간이 흐를 때 실행합니다.');
    powerInfo('rustle', 'rustle', 'rustle-info');
    powerInfo(sim.personalPower[world.player.form], 'personal', 'personal-info');
    selectors();
    byId('details').replaceChildren(...(npc ? personDetails(npc) : tileDetails(tile)));
    renderer.draw(world, tile, person, clock.speed);
    if (journalEvent !== world.nextEvent) {
      journalEvent = world.nextEvent;
      const log = byId('log');
      const scroll = log.scrollTop;
      log.replaceChildren(...world.history.slice().reverse().map((entry) =>
        el('li', [el('time', time(entry.tick)), eventText(entry)])));
      log.scrollTop = scroll;
      byId('log-empty').hidden = world.history.length !== 0;
    }
  }

  function changeSeed() {
    if (!slot.check()) return notifyProblem();
    const input = byId('seed-input').value.trim();
    if (input && (!/^\d{1,10}$/.test(input) || !map.uint32(Number(input)))) {
      set('seed-error', '0부터 4294967295 사이의 정수를 넣어 주세요.');
      byId('seed-error').hidden = false;
      return;
    }
    byId('seed-error').hidden = true;
    clock.setSpeed(0);
    render();
    confirm('새 세계를 열까요?', '현재 세계와 저장을 새 세계로 바꿉니다.', '새 세계 열기', () => {
      if (!slot.check()) return notifyProblem();
      const next = sim.newWorld(input ? Number(input) : rngSeed());
      next.revision = Math.max(world?.revision ?? 0, slot.savedRevision ?? 0) + 1;
      mount(next);
      if (persist()) {
        byId('management').open = false;
        render();
      }
    });
  }

  function cast(action) {
    if (!slot.check()) return notifyProblem();
    if (sim.queue(world, action)) {
      persist();
      render();
    }
  }

  const selectTile = (id) => { tile = id; person = null; render(); };
  byId('tiles').addEventListener('change', (event) => selectTile(+event.target.value));
  byId('people').addEventListener('change', (event) => {
    person = event.target.value ? +event.target.value : null;
    render();
  });
  byId('home-tile').addEventListener('click', () => {
    selectTile(world.world.host);
    renderer.focusTile(world.world.host);
  });
  byId('grid-toggle').addEventListener('click', (event) => {
    event.currentTarget.setAttribute('aria-pressed', String(renderer.toggleGrid()));
  });
  byId('zoom-in').addEventListener('click', () => renderer.magnify(.5));
  byId('zoom-out').addEventListener('click', () => renderer.magnify(-.5));
  byId('zoom-fit').addEventListener('click', renderer.fit);
  byId('large').addEventListener('change', (event) => document.documentElement.classList.toggle('large', event.target.checked));
  byId('cancel').addEventListener('click', () => byId('confirm').close());
  byId('new-world').addEventListener('click', changeSeed);
  byId('save').addEventListener('click', () => { persist(); render(); });
  byId('export-save').addEventListener('click', exportRaw);
  byId('export-legacy').addEventListener('click', () => downloadSave(slot.legacyBackup, 'gii-before-v14.txt'));
  byId('rustle').addEventListener('click', () => cast('rustle'));
  byId('personal').addEventListener('click', () => cast(sim.personalPower[world.player.form]));
  for (const button of document.querySelectorAll('[data-speed]')) {
    button.addEventListener('click', () => {
      if (!slot.check()) return notifyProblem();
      if (+button.dataset.speed !== clock.speed) clock.setSpeed(+button.dataset.speed);
      if (!clock.speed && world.tick && world.revision !== slot.savedRevision) persist();
      render();
    });
  }

  function externalCheck() {
    if (!slot.problem && !invalid && !slot.check()) {
      if (byId('confirm').open) byId('confirm').close();
      notifyProblem();
    }
  }
  window.addEventListener('storage', (event) => {
    if (event.key === storage.key || event.key === null) externalCheck();
  });
  window.addEventListener('pageshow', externalCheck);
  document.addEventListener('visibilitychange', () => {
    clock.reset();
    renderer.animate(0, 0, true);
    if (document.hidden && world && !slot.problem && !invalid && world.revision !== slot.savedRevision) {
      persist();
    }
    if (!document.hidden) render();
  });

  function frame(time) {
    clock.frame(time, document.hidden);
    if (viewDirty) render();
    renderer.animate(time, clock.speed, document.hidden);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  render();
})();
