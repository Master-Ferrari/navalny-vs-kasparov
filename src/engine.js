import {
  BOARD_SIZE,
  PLAYERS,
  PLAYER_META,
  SHIP_TYPES,
  FLEET_ROSTER,
  MAX_MINES_PER_PLAYER,
  DEPLOY_PRESETS,
  ORTHO_DIRS,
  DIAG_DIRS,
  ALL_DIRS,
  KNIGHT_OFFSETS,
  inBounds,
  chebyshev,
  coordToLabel,
} from './constants.js';

let _uid = 1;
function nextId(prefix) {
  return `${prefix}_${_uid++}`;
}

export function opponentOf(player) {
  return player === PLAYERS.BLUE ? PLAYERS.RED : PLAYERS.BLUE;
}

function emptyIntel() {
  return {
    pings: [],     // { r, c, kind: 'clear'|'contact'|'hit', bearing: string|null, ply }
    flashes: [],   // { r, c, shipType, ply }
    torpedoes: [], // { r, c, ply }
    ghosts: [],    // { shipId, type, r, c, hp, maxHp, ply }
  };
}

function makeShip(owner, type, r, c) {
  const def = SHIP_TYPES[type];
  return {
    id: nextId(owner[0]),
    owner,
    type,
    r,
    c,
    hp: def.maxHp,
    maxHp: def.maxHp,
    alive: true,
    spottedUntilMove: { blue: false, red: false },
    lastMovedPly: 0,
  };
}

export function deployPresetToCoords(preset, player) {
  // For blue: front = row 5, mid = row 6, back = row 7
  // For red:  front = row 2, mid = row 1, back = row 0
  return preset.slots.map((slot) => {
    const r = player === PLAYERS.BLUE ? 5 + slot.ro : 2 - slot.ro;
    const c = player === PLAYERS.BLUE ? slot.col : BOARD_SIZE - 1 - slot.col;
    return { type: slot.type, r, c };
  });
}

export function generateRandomDeployment(player) {
  const rows = PLAYER_META[player].deployRows;
  const cells = [];
  for (const r of rows) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      cells.push({ r, c });
    }
  }
  // Fisher-Yates shuffle
  for (let i = cells.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cells[i], cells[j]] = [cells[j], cells[i]];
  }

  // Keep Flagship slightly safer on middle/back row in random layouts
  const backRows = player === PLAYERS.BLUE ? [6, 7] : [0, 1];
  const flagIdx = cells.findIndex((cell) => backRows.includes(cell.r));
  if (flagIdx > 0) {
    [cells[0], cells[flagIdx]] = [cells[flagIdx], cells[0]];
  }

  return FLEET_ROSTER.map((type, idx) => ({
    type,
    r: cells[idx].r,
    c: cells[idx].c,
  }));
}

export function createGameState({ mode = 'ai', difficulty = 'medium', skipDeploy = false } = {}) {
  const state = {
    phase: skipDeploy ? 'battle' : 'deploy',
    mode,
    difficulty,
    ply: 1,
    round: 1,
    currentPlayer: PLAYERS.BLUE,
    deployPlayer: PLAYERS.BLUE,
    ships: [],
    mines: [],
    wrecks: [],
    turnActions: {
      movedShipId: null,
      firedShipId: null,
    },
    pendingPromotion: null,
    winner: null,
    winReason: '',
    flares: {
      blue: [],
      red: [],
    },
    intel: {
      blue: emptyIntel(),
      red: emptyIntel(),
    },
    stats: {
      blue: { shots: 0, hits: 0, sunk: 0, minesHit: 0, rams: 0 },
      red: { shots: 0, hits: 0, sunk: 0, minesHit: 0, rams: 0 },
    },
    log: [],
    lastTurnSummary: null,
  };

  // Deploy initial classic formation for Blue and randomized tactical preset for Red
  applyFleetLayout(state, PLAYERS.BLUE, deployPresetToCoords(DEPLOY_PRESETS[0], PLAYERS.BLUE));
  const redPreset = DEPLOY_PRESETS[Math.floor(Math.random() * DEPLOY_PRESETS.length)];
  const useRandomRed = Math.random() < 0.55;
  applyFleetLayout(
    state,
    PLAYERS.RED,
    useRandomRed ? generateRandomDeployment(PLAYERS.RED) : deployPresetToCoords(redPreset, PLAYERS.RED)
  );

  addLog(state, 'all', 'system', 'Эскадры выходят на рубеж развёртывания. Расставьте флот и начинайте сражение!');
  return state;
}

export function applyFleetLayout(state, player, layout) {
  state.ships = state.ships.filter((s) => s.owner !== player);
  for (const item of layout) {
    state.ships.push(makeShip(player, item.type, item.r, item.c));
  }
}

export function applyPreset(state, player, presetId) {
  const preset = DEPLOY_PRESETS.find((p) => p.id === presetId) || DEPLOY_PRESETS[0];
  applyFleetLayout(state, player, deployPresetToCoords(preset, player));
}

export function randomizeDeployment(state, player) {
  applyFleetLayout(state, player, generateRandomDeployment(player));
}

export function moveDeployShip(state, player, shipId, targetR, targetC) {
  if (state.phase !== 'deploy' || state.deployPlayer !== player) return false;
  if (!PLAYER_META[player].deployRows.includes(targetR) || !inBounds(targetR, targetC)) return false;
  const ship = state.ships.find((s) => s.id === shipId && s.owner === player);
  if (!ship) return false;

  const occupant = state.ships.find((s) => s.owner === player && s.r === targetR && s.c === targetC);
  if (occupant && occupant.id !== ship.id) {
    // Swap positions seamlessly
    occupant.r = ship.r;
    occupant.c = ship.c;
    ship.r = targetR;
    ship.c = targetC;
  } else {
    ship.r = targetR;
    ship.c = targetC;
  }
  return true;
}

export function confirmDeployment(state) {
  if (state.phase !== 'deploy') return { next: 'none' };
  if (state.mode === 'hotseat' && state.deployPlayer === PLAYERS.BLUE) {
    state.deployPlayer = PLAYERS.RED;
    return { next: 'pass_deploy_red' };
  }
  state.phase = 'battle';
  state.currentPlayer = PLAYERS.BLUE;
  state.ply = 1;
  state.round = 1;
  state.turnActions = { movedShipId: null, firedShipId: null };
  updateVisionIntel(state, PLAYERS.BLUE);
  updateVisionIntel(state, PLAYERS.RED);
  addLog(state, 'all', 'system', 'Бой начался! На каждом ходу: 1 Манёвр + 1 Залп (разными кораблями).');
  if (state.mode === 'hotseat') {
    return { next: 'pass_battle_blue' };
  }
  return { next: 'battle' };
}

export function addLog(state, viewer, kind, text) {
  state.log.unshift({
    id: nextId('log'),
    round: state.round,
    ply: state.ply,
    player: state.currentPlayer,
    viewer,
    kind,
    text,
  });
  if (state.log.length > 80) state.log.length = 80;
}

export function getShipById(state, id) {
  return state.ships.find((s) => s.id === id) || null;
}

export function getShipAt(state, r, c, ownerFilter = null) {
  return state.ships.find(
    (s) => s.alive && s.r === r && s.c === c && (!ownerFilter || s.owner === ownerFilter)
  ) || null;
}

export function getMineAt(state, r, c, ownerFilter = null) {
  return state.mines.find(
    (m) => m.r === r && m.c === c && (!ownerFilter || m.owner === ownerFilter)
  ) || null;
}

export function getAliveShips(state, owner) {
  return state.ships.filter((s) => s.alive && s.owner === owner);
}

// Compute active radar vision grid (8x8 boolean) for a given viewer
export function getVisionSet(state, viewer) {
  const vis = new Set();
  const key = (r, c) => `${r},${c}`;
  const fwd = PLAYER_META[viewer].forward;

  for (const ship of state.ships) {
    if (!ship.alive || ship.owner !== viewer) continue;
    // Standard 3x3 radar around every ship
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = ship.r + dr;
        const nc = ship.c + dc;
        if (inBounds(nr, nc)) vis.add(key(nr, nc));
      }
    }
    // Destroyer forward recon cone (2 tiles ahead, 3 wide)
    if (ship.type === 'destroyer') {
      const r2 = ship.r + fwd * 2;
      for (let dc = -1; dc <= 1; dc++) {
        const c2 = ship.c + dc;
        if (inBounds(r2, c2)) vis.add(key(r2, c2));
      }
    }
  }

  // Active radar flares from Cruiser / Carrier
  const flares = state.flares[viewer] || [];
  for (const fl of flares) {
    if (fl.expiresAfterPly >= state.ply) {
      vis.add(key(fl.r, fl.c));
    }
  }

  // Enemy ships explicitly spotted (hit or rammed or hit mine) until they move
  for (const enemy of state.ships) {
    if (enemy.alive && enemy.owner !== viewer && enemy.spottedUntilMove[viewer]) {
      vis.add(key(enemy.r, enemy.c));
    }
  }

  return vis;
}

export function isEnemyVisibleTo(state, enemyShip, viewer) {
  if (!enemyShip || !enemyShip.alive) return false;
  if (enemyShip.owner === viewer) return true;
  if (enemyShip.spottedUntilMove[viewer]) return true;
  const vis = getVisionSet(state, viewer);
  return vis.has(`${enemyShip.r},${enemyShip.c}`);
}

// Synchronize ghosts & clear obsolete flashes whenever vision updates
export function updateVisionIntel(state, viewer) {
  const vis = getVisionSet(state, viewer);
  const intel = state.intel[viewer];
  const enemy = opponentOf(viewer);

  // Remove muzzle flashes on tiles we currently actively see empty
  intel.flashes = intel.flashes.filter((fl) => {
    if (state.ply - fl.ply > 4) return false;
    if (vis.has(`${fl.r},${fl.c}`)) {
      const occ = getShipAt(state, fl.r, fl.c, enemy);
      return Boolean(occ); // keep only if ship is actually still there
    }
    return true;
  });

  // Age out old torpedoes and pings
  intel.torpedoes = intel.torpedoes.filter((t) => state.ply - t.ply <= 4);
  intel.pings = intel.pings.filter((p) => state.ply - p.ply <= 6);

  // Update ghost positions for enemy ships currently visible
  for (const ship of state.ships) {
    if (ship.owner !== enemy) continue;
    if (!ship.alive) {
      intel.ghosts = intel.ghosts.filter((g) => g.shipId !== ship.id);
      continue;
    }
    if (vis.has(`${ship.r},${ship.c}`)) {
      // Currently seen: update last known position
      const existing = intel.ghosts.find((g) => g.shipId === ship.id);
      if (existing) {
        existing.r = ship.r;
        existing.c = ship.c;
        existing.hp = ship.hp;
        existing.maxHp = ship.maxHp;
        existing.type = ship.type;
        existing.ply = state.ply;
      } else {
        intel.ghosts.push({
          shipId: ship.id,
          type: ship.type,
          r: ship.r,
          c: ship.c,
          hp: ship.hp,
          maxHp: ship.maxHp,
          ply: state.ply,
        });
      }
    } else {
      // If we actively see the ghost's old square and the ship is NOT there, clear the stale ghost!
      intel.ghosts = intel.ghosts.filter((g) => {
        if (g.shipId !== ship.id) return true;
        if (state.ply - g.ply > 5) return false;
        if (vis.has(`${g.r},${g.c}`)) return false;
        return true;
      });
    }
  }
}

export function canShipMove(state, ship) {
  if (!ship || !ship.alive || state.phase !== 'battle') return false;
  if (ship.owner !== state.currentPlayer) return false;
  if (state.turnActions.movedShipId !== null) return false;
  const aliveCount = getAliveShips(state, ship.owner).length;
  if (state.turnActions.firedShipId === ship.id && aliveCount > 1) return false;
  return getLegalMoves(state, ship.id).length > 0;
}

export function canShipFire(state, ship) {
  if (!ship || !ship.alive || state.phase !== 'battle') return false;
  if (ship.owner !== state.currentPlayer) return false;
  if (state.turnActions.firedShipId !== null) return false;
  const aliveCount = getAliveShips(state, ship.owner).length;
  if (state.turnActions.movedShipId === ship.id && aliveCount > 1) return false;
  return getLegalFireTargets(state, ship.id).length > 0;
}

export function getLegalMoves(state, shipId) {
  const ship = getShipById(state, shipId);
  if (!ship || !ship.alive) return [];
  const owner = ship.owner;
  const enemy = opponentOf(owner);
  const vis = getVisionSet(state, owner);
  const moves = [];

  const addSliding = (dirs) => {
    for (const [dr, dc] of dirs) {
      let nr = ship.r + dr;
      let nc = ship.c + dc;
      while (inBounds(nr, nc)) {
        const ally = getShipAt(state, nr, nc, owner);
        if (ally) break; // blocked by own ship

        const foe = getShipAt(state, nr, nc, enemy);
        const foeVisible = foe && vis.has(`${nr},${nc}`);
        if (foeVisible) {
          // Can ram visible enemy, cannot slide past it
          moves.push({ r: nr, c: nc, isRamPreview: true });
          break;
        }
        moves.push({ r: nr, c: nc, isRamPreview: false });
        nr += dr;
        nc += dc;
      }
    }
  };

  if (ship.type === 'flagship') {
    for (const [dr, dc] of ALL_DIRS) {
      const nr = ship.r + dr;
      const nc = ship.c + dc;
      if (!inBounds(nr, nc)) continue;
      if (getShipAt(state, nr, nc, owner)) continue;
      const foe = getShipAt(state, nr, nc, enemy);
      moves.push({ r: nr, c: nc, isRamPreview: Boolean(foe && vis.has(`${nr},${nc}`)) });
    }
  } else if (ship.type === 'carrier') {
    addSliding(ALL_DIRS);
  } else if (ship.type === 'battleship') {
    addSliding(ORTHO_DIRS);
  } else if (ship.type === 'cruiser') {
    addSliding(DIAG_DIRS);
  } else if (ship.type === 'submarine') {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const nr = ship.r + dr;
      const nc = ship.c + dc;
      if (!inBounds(nr, nc)) continue;
      if (getShipAt(state, nr, nc, owner)) continue;
      const foe = getShipAt(state, nr, nc, enemy);
      moves.push({ r: nr, c: nc, isRamPreview: Boolean(foe && vis.has(`${nr},${nc}`)) });
    }
  } else if (ship.type === 'destroyer') {
    const fwd = PLAYER_META[owner].forward;
    for (const dc of [-1, 0, 1]) {
      const nr = ship.r + fwd;
      const nc = ship.c + dc;
      if (!inBounds(nr, nc)) continue;
      if (getShipAt(state, nr, nc, owner)) continue;
      const foe = getShipAt(state, nr, nc, enemy);
      moves.push({ r: nr, c: nc, isRamPreview: Boolean(foe && vis.has(`${nr},${nc}`)) });
    }
  }

  return moves;
}

export function getLegalFireTargets(state, shipId) {
  const ship = getShipById(state, shipId);
  if (!ship || !ship.alive) return [];
  const owner = ship.owner;
  const targets = [];

  const pushIfValid = (r, c) => {
    if (!inBounds(r, c)) return;
    if (r === ship.r && c === ship.c) return;
    // Do not target own ship tile directly
    if (getShipAt(state, r, c, owner)) return;
    targets.push({ r, c });
  };

  if (ship.type === 'flagship') {
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (chebyshev(ship.r, ship.c, r, c) <= 2) pushIfValid(r, c);
      }
    }
  } else if (ship.type === 'carrier') {
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        if (chebyshev(ship.r, ship.c, r, c) <= 5) pushIfValid(r, c);
      }
    }
  } else if (ship.type === 'battleship') {
    for (const [dr, dc] of ORTHO_DIRS) {
      let nr = ship.r + dr;
      let nc = ship.c + dc;
      while (inBounds(nr, nc)) {
        pushIfValid(nr, nc);
        nr += dr;
        nc += dc;
      }
    }
  } else if (ship.type === 'cruiser') {
    for (const [dr, dc] of DIAG_DIRS) {
      let nr = ship.r + dr;
      let nc = ship.c + dc;
      while (inBounds(nr, nc)) {
        pushIfValid(nr, nc);
        nr += dr;
        nc += dc;
      }
    }
  } else if (ship.type === 'submarine') {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      pushIfValid(ship.r + dr, ship.c + dc);
    }
  } else if (ship.type === 'destroyer') {
    const fwd = PLAYER_META[owner].forward;
    for (const step of [1, 2]) {
      const nr = ship.r + fwd * step;
      for (const dc of [-1, 0, 1]) {
        pushIfValid(nr, ship.c + dc);
      }
    }
  }

  return targets;
}

// Preview exact damage cells and recon cells for hovering a fire target
export function getFirePreview(state, shipId, targetR, targetC) {
  const ship = getShipById(state, shipId);
  if (!ship) return { damageCells: [], reconCells: [], placesMine: false };

  const damageCells = [{ r: targetR, c: targetC }];
  const reconCells = [];
  let placesMine = false;

  if (ship.type === 'battleship') {
    const dr = Math.sign(targetR - ship.r);
    const dc = Math.sign(targetC - ship.c);
    const r2 = targetR + dr;
    const c2 = targetC + dc;
    if (inBounds(r2, c2)) {
      damageCells.push({ r: r2, c: c2 });
    }
  } else if (ship.type === 'cruiser') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const nr = targetR + dr;
        const nc = targetC + dc;
        if (inBounds(nr, nc)) reconCells.push({ r: nr, c: nc });
      }
    }
  } else if (ship.type === 'carrier') {
    reconCells.push({ r: targetR, c: targetC });
    for (const [dr, dc] of ORTHO_DIRS) {
      const nr = targetR + dr;
      const nc = targetC + dc;
      if (inBounds(nr, nc)) reconCells.push({ r: nr, c: nc });
    }
  } else if (ship.type === 'destroyer') {
    placesMine = true;
  }

  return { damageCells, reconCells, placesMine };
}

function recordPing(state, viewer, r, c, kind, bearing = null) {
  const intel = state.intel[viewer];
  intel.pings = intel.pings.filter((p) => !(p.r === r && p.c === c));
  intel.pings.push({ r, c, kind, bearing, ply: state.ply });
}

function computeCompassBearing(fromR, fromC, toR, toC) {
  const dr = Math.sign(toR - fromR);
  const dc = Math.sign(toC - fromC);
  const map = {
    '-1,0': '↑',
    '-1,1': '↗',
    '0,1': '→',
    '1,1': '↘',
    '1,0': '↓',
    '1,-1': '↙',
    '0,-1': '←',
    '-1,-1': '↖',
  };
  return map[`${dr},${dc}`] || '•';
}

function sinkShip(state, ship, killerOwner, events) {
  ship.hp = 0;
  ship.alive = false;
  state.wrecks.push({
    r: ship.r,
    c: ship.c,
    owner: ship.owner,
    type: ship.type,
    ply: state.ply,
  });
  if (killerOwner) {
    state.stats[killerOwner].sunk += 1;
  }

  const def = SHIP_TYPES[ship.type];
  const ownerName = PLAYER_META[ship.owner].short;
  addLog(state, 'all', 'sink', `💀 ${def.chessSymbol} ${def.name} (${ownerName}) потоплен на ${coordToLabel(ship.r, ship.c)}!`);
  events.push({ type: 'sink', r: ship.r, c: ship.c, shipType: ship.type, owner: ship.owner });

  // Clean up ghosts for sunken ship
  state.intel.blue.ghosts = state.intel.blue.ghosts.filter((g) => g.shipId !== ship.id);
  state.intel.red.ghosts = state.intel.red.ghosts.filter((g) => g.shipId !== ship.id);

  // Check Flagship victory!
  if (ship.type === 'flagship' && !state.winner) {
    const victor = opponentOf(ship.owner);
    state.winner = victor;
    state.phase = 'gameover';
    state.winReason = `Флагман (${ownerName}) уничтожен на ${coordToLabel(ship.r, ship.c)}!`;
    addLog(state, 'all', 'alert', `🏆 ПОБЕДА: ${PLAYER_META[victor].name}! ${state.winReason}`);
    events.push({ type: 'gameover', winner: victor });
  }
}

export function performMove(state, shipId, targetR, targetC) {
  const ship = getShipById(state, shipId);
  if (!canShipMove(state, ship)) return { ok: false, events: [] };

  const legal = getLegalMoves(state, shipId);
  if (!legal.some((m) => m.r === targetR && m.c === targetC)) {
    return { ok: false, events: [] };
  }

  const owner = ship.owner;
  const enemy = opponentOf(owner);
  const events = [];
  const origR = ship.r;
  const origC = ship.c;
  const def = SHIP_TYPES[ship.type];

  // Clear spotted status on move (will be re-applied if inside vision / mine / ram)
  ship.spottedUntilMove[enemy] = false;
  ship.lastMovedPly = state.ply;

  // Build path cells
  const path = [];
  const isSlider = ['carrier', 'battleship', 'cruiser'].includes(ship.type);
  if (isSlider) {
    const dr = Math.sign(targetR - origR);
    const dc = Math.sign(targetC - origC);
    let cr = origR + dr;
    let cc = origC + dc;
    while (true) {
      path.push({ r: cr, c: cc });
      if (cr === targetR && cc === targetC) break;
      cr += dr;
      cc += dc;
    }
  } else {
    path.push({ r: targetR, c: targetC });
  }

  let prevR = origR;
  let prevC = origC;
  let interrupted = false;

  for (const step of path) {
    // 1. Check enemy mine
    const mine = getMineAt(state, step.r, step.c, enemy);
    if (mine) {
      state.mines = state.mines.filter((m) => m.id !== mine.id);
      ship.r = step.r;
      ship.c = step.c;
      ship.hp -= 1;
      ship.spottedUntilMove[enemy] = true;
      state.stats[enemy].minesHit += 1;

      addLog(
        state,
        'all',
        'mine',
        `💣 ${def.chessSymbol} ${def.name} (${PLAYER_META[owner].short}) подорвался на мине на ${coordToLabel(step.r, step.c)}! (−1 палуба)`
      );
      events.push({
        type: 'mine',
        fromR: origR,
        fromC: origC,
        r: step.r,
        c: step.c,
        shipType: ship.type,
        owner,
      });

      if (ship.hp <= 0) {
        sinkShip(state, ship, enemy, events);
      }
      interrupted = true;
      break;
    }

    // 2. Check enemy ship -> RAM!
    const foe = getShipAt(state, step.r, step.c, enemy);
    if (foe) {
      const foeDef = SHIP_TYPES[foe.type];
      foe.hp -= 2;
      foe.spottedUntilMove[owner] = true;
      ship.spottedUntilMove[enemy] = true;
      state.stats[owner].rams += 1;

      events.push({
        type: 'ram',
        fromR: origR,
        fromC: origC,
        r: step.r,
        c: step.c,
        attackerType: ship.type,
        defenderType: foe.type,
        owner,
      });

      if (foe.hp <= 0) {
        // Clean chess capture!
        ship.r = step.r;
        ship.c = step.c;
        addLog(
          state,
          'all',
          'ram',
          `⚔️ ТАРАН! ${def.chessSymbol} ${def.name} протаранил и потопил ${foeDef.chessSymbol} ${foeDef.name} на ${coordToLabel(step.r, step.c)}!`
        );
        sinkShip(state, foe, owner, events);
      } else {
        // Heavy enemy survives with recoil to rammer!
        ship.r = prevR;
        ship.c = prevC;
        ship.hp -= 1;
        addLog(
          state,
          'all',
          'ram',
          `⚔️ ТАРАН на ${coordToLabel(step.r, step.c)}! ${foeDef.name} получил −2 (осталось ${foe.hp}/${foe.maxHp}), атакующий получил −1 отдачи.`
        );
        if (ship.hp <= 0) {
          sinkShip(state, ship, enemy, events);
        }
      }
      interrupted = true;
      break;
    }

    prevR = step.r;
    prevC = step.c;
  }

  if (!interrupted) {
    ship.r = targetR;
    ship.c = targetC;
    events.push({
      type: 'move',
      fromR: origR,
      fromC: origC,
      r: targetR,
      c: targetC,
      owner,
      shipType: ship.type,
    });
    // Only log exact move coords to the moving player (keep fog of war secret!)
    addLog(
      state,
      owner,
      'move',
      `⚓ ${def.chessSymbol} ${def.name}: манёвр ${coordToLabel(origR, origC)} → ${coordToLabel(targetR, targetC)}`
    );
  }

  state.turnActions.movedShipId = ship.id;

  // Check Destroyer Promotion!
  if (ship.alive && ship.type === 'destroyer' && ship.r === PLAYER_META[owner].promoRow && !state.winner) {
    state.phase = 'promotion';
    state.pendingPromotion = { shipId: ship.id, owner };
    events.push({ type: 'promotion_ready', shipId: ship.id, r: ship.r, c: ship.c });
  }

  updateVisionIntel(state, PLAYERS.BLUE);
  updateVisionIntel(state, PLAYERS.RED);

  // Flagship alert check
  checkFlagshipDanger(state, enemy, events);

  return { ok: true, events };
}

export function applyPromotion(state, newType) {
  if (state.phase !== 'promotion' || !state.pendingPromotion) return false;
  const ship = getShipById(state, state.pendingPromotion.shipId);
  if (!ship || !ship.alive) return false;
  const def = SHIP_TYPES[newType];
  if (!def) return false;

  ship.type = newType;
  ship.maxHp = def.maxHp;
  ship.hp = def.maxHp;
  state.pendingPromotion = null;
  state.phase = 'battle';

  addLog(
    state,
    'all',
    'promo',
    `⭐ ПОВЫШЕНИЕ! Эсминец (${PLAYER_META[ship.owner].short}) на ${coordToLabel(ship.r, ship.c)} стал ${def.chessSymbol} ${def.name}!`
  );
  updateVisionIntel(state, PLAYERS.BLUE);
  updateVisionIntel(state, PLAYERS.RED);
  return true;
}

export function performFire(state, shipId, targetR, targetC) {
  const ship = getShipById(state, shipId);
  if (!canShipFire(state, ship)) return { ok: false, events: [] };

  const legal = getLegalFireTargets(state, shipId);
  if (!legal.some((t) => t.r === targetR && t.c === targetC)) {
    return { ok: false, events: [] };
  }

  const owner = ship.owner;
  const enemy = opponentOf(owner);
  const def = SHIP_TYPES[ship.type];
  const events = [];
  const preview = getFirePreview(state, shipId, targetR, targetC);

  state.stats[owner].shots += 1;

  events.push({
    type: 'projectile',
    fromR: ship.r,
    fromC: ship.c,
    toR: targetR,
    toC: targetC,
    shipType: ship.type,
    owner,
    stealth: def.stealth,
  });

  // Record Muzzle Flash or Torpedo Alert for the enemy!
  if (!def.stealth) {
    const enemyIntel = state.intel[enemy];
    enemyIntel.flashes = enemyIntel.flashes.filter((f) => !(f.r === ship.r && f.c === ship.c));
    enemyIntel.flashes.push({ r: ship.r, c: ship.c, shipType: ship.type, ply: state.ply });
  } else {
    // Submarine stealth torpedo: enemy learns impact tile only (can deduce 8 Knight squares!)
    const enemyIntel = state.intel[enemy];
    enemyIntel.torpedoes.push({ r: targetR, c: targetC, ply: state.ply });
  }

  // Apply Radar Flares (Cruiser 3x3, Carrier + cross)
  if (preview.reconCells.length > 0) {
    const expiresAfterPly = state.ply + 2;
    for (const cell of preview.reconCells) {
      state.flares[owner].push({ r: cell.r, c: cell.c, expiresAfterPly });
    }
    events.push({
      type: 'flare',
      cells: preview.reconCells,
      r: targetR,
      c: targetC,
      owner,
      shipType: ship.type,
    });
  }

  // Resolve Damage across all damageCells (1 for most, 2 for Battleship broadside)
  let anyHit = false;
  const enemyShipsAliveBefore = getAliveShips(state, enemy);
  const endgameFlagshipOnly = enemyShipsAliveBefore.length === 1 && enemyShipsAliveBefore[0].type === 'flagship';

  for (const cell of preview.damageCells) {
    if (state.winner) break;
    const foe = getShipAt(state, cell.r, cell.c, enemy);
    if (foe) {
      anyHit = true;
      state.stats[owner].hits += 1;
      const dmg = def.damage;
      foe.hp -= dmg;
      foe.spottedUntilMove[owner] = true;
      recordPing(state, owner, cell.r, cell.c, 'hit');

      const foeDef = SHIP_TYPES[foe.type];
      events.push({
        type: 'hit',
        r: cell.r,
        c: cell.c,
        damage: dmg,
        sunk: foe.hp <= 0,
        targetType: foe.type,
        attackerType: ship.type,
        owner,
      });

      if (foe.hp <= 0) {
        addLog(
          state,
          'all',
          'hit',
          `💥 ПРЯМОЕ ПОПАДАНИЕ (${coordToLabel(cell.r, cell.c)})! ${def.name} нанёс −${dmg} по ${foeDef.name}!`
        );
        sinkShip(state, foe, owner, events);
      } else {
        addLog(
          state,
          'all',
          'hit',
          `🔥 ПОПАДАНИЕ на ${coordToLabel(cell.r, cell.c)}! ${foeDef.chessSymbol} ${foeDef.name} ранен (−${dmg}, осталось ${foe.hp}/${foe.maxHp}).`
        );
      }
    } else {
      // Miss on this cell!
      // Check if Destroyer sweeps an enemy mine OR places a friendly mine
      let mineAction = null;
      if (ship.type === 'destroyer') {
        const enemyMine = getMineAt(state, cell.r, cell.c, enemy);
        if (enemyMine) {
          state.mines = state.mines.filter((m) => m.id !== enemyMine.id);
          mineAction = 'swept';
          addLog(state, owner, 'mine', `🧹 Эсминец обезвредил вражескую мину на ${coordToLabel(cell.r, cell.c)}!`);
          events.push({ type: 'mine_swept', r: cell.r, c: cell.c, owner });
        } else if (!getMineAt(state, cell.r, cell.c, owner)) {
          const ownMines = state.mines.filter((m) => m.owner === owner);
          if (ownMines.length >= MAX_MINES_PER_PLAYER) {
            const oldest = ownMines.sort((a, b) => a.placedPly - b.placedPly)[0];
            state.mines = state.mines.filter((m) => m.id !== oldest.id);
          }
          state.mines.push({
            id: nextId('mine'),
            owner,
            r: cell.r,
            c: cell.c,
            placedPly: state.ply,
          });
          mineAction = 'placed';
          addLog(state, owner, 'mine', `⚓ Эсминец установил скрытую мину на ${coordToLabel(cell.r, cell.c)}.`);
          events.push({ type: 'mine_placed', r: cell.r, c: cell.c, owner });
        }
      }

      // Compute Battleship Sonar Proximity (Chebyshev distance === 1)
      const hasAdjacentEnemy = getAliveShips(state, enemy).some(
        (e) => chebyshev(cell.r, cell.c, e.r, e.c) === 1
      );
      let bearing = null;
      if (endgameFlagshipOnly && !hasAdjacentEnemy) {
        const flag = enemyShipsAliveBefore[0];
        if (flag && flag.alive) {
          bearing = computeCompassBearing(cell.r, cell.c, flag.r, flag.c);
        }
      }

      const pingKind = hasAdjacentEnemy ? 'contact' : 'clear';
      recordPing(state, owner, cell.r, cell.c, pingKind, bearing);

      events.push({
        type: 'miss',
        r: cell.r,
        c: cell.c,
        contact: hasAdjacentEnemy,
        bearing,
        mineAction,
        owner,
      });
    }
  }

  if (!anyHit) {
    const primaryPing = state.intel[owner].pings.find((p) => p.r === targetR && p.c === targetC);
    if (primaryPing?.kind === 'contact') {
      addLog(
        state,
        owner,
        'contact',
        `📡 ${coordToLabel(targetR, targetC)} — Мимо, но СОНАР: враг в 1 клетке рядом!`
      );
    } else if (primaryPing?.bearing) {
      addLog(
        state,
        owner,
        'contact',
        `🧭 ${coordToLabel(targetR, targetC)} — Чисто 3×3. Пеленг Флагмана: ${primaryPing.bearing}`
      );
    } else {
      addLog(
        state,
        owner,
        'miss',
        `💧 ${coordToLabel(targetR, targetC)} — Промах. Сонар: сектор 3×3 чист.`
      );
    }
    if (def.stealth) {
      addLog(state, enemy, 'alert', `⚠️ Торпедная атака Подлодки по ${coordToLabel(targetR, targetC)}! (Стелс — ищите на ходе Коня)`);
    } else {
      addLog(state, enemy, 'miss', `💥 Вражеский ${def.name} вёл огонь с ${coordToLabel(ship.r, ship.c)} по ${coordToLabel(targetR, targetC)}.`);
    }
  } else if (def.stealth) {
    addLog(state, enemy, 'alert', `⚠️ Бронебойная торпеда Подлодки ударила в ${coordToLabel(targetR, targetC)}!`);
  }

  state.turnActions.firedShipId = ship.id;

  updateVisionIntel(state, PLAYERS.BLUE);
  updateVisionIntel(state, PLAYERS.RED);

  checkFlagshipDanger(state, enemy, events);

  return { ok: true, events };
}

function checkFlagshipDanger(state, targetOwner, events) {
  if (state.winner) return;
  const flag = state.ships.find((s) => s.alive && s.owner === targetOwner && s.type === 'flagship');
  if (!flag) return;
  const attacker = opponentOf(targetOwner);
  const spotted = isEnemyVisibleTo(state, flag, attacker);
  if (spotted || flag.hp === 1) {
    events.push({ type: 'flagship_danger', owner: targetOwner, r: flag.r, c: flag.c, hp: flag.hp });
  }
}

export function isFlagshipInDanger(state, player) {
  const flag = state.ships.find((s) => s.alive && s.owner === player && s.type === 'flagship');
  if (!flag) return false;
  if (flag.hp <= 1) return true;
  return isEnemyVisibleTo(state, flag, opponentOf(player));
}

export function hasAnyActionLeft(state) {
  if (state.phase !== 'battle') return false;
  const ships = getAliveShips(state, state.currentPlayer);
  for (const s of ships) {
    if (canShipMove(state, s) || canShipFire(state, s)) return true;
  }
  return false;
}

export function canEndTurnEarly(state) {
  if (state.phase !== 'battle') return false;
  return state.turnActions.movedShipId !== null || state.turnActions.firedShipId !== null;
}

export function endTurn(state) {
  if (state.phase !== 'battle') return false;

  // Expire flares belonging to current player that have run past their duration
  state.flares[state.currentPlayer] = state.flares[state.currentPlayer].filter(
    (fl) => fl.expiresAfterPly > state.ply
  );

  state.currentPlayer = opponentOf(state.currentPlayer);
  state.ply += 1;
  state.round = Math.ceil(state.ply / 2);
  state.turnActions = { movedShipId: null, firedShipId: null };

  updateVisionIntel(state, PLAYERS.BLUE);
  updateVisionIntel(state, PLAYERS.RED);
  return true;
}
