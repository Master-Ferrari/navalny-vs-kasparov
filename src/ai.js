import {
  BOARD_SIZE,
  PLAYER_META,
  SHIP_TYPES,
  ORTHO_DIRS,
  DIAG_DIRS,
  ALL_DIRS,
  KNIGHT_OFFSETS,
  inBounds,
  chebyshev,
} from './constants.js';
import {
  opponentOf,
  getAliveShips,
  getShipAt,
  getMineAt,
  getVisionSet,
  canShipMove,
  canShipFire,
  getLegalMoves,
  getLegalFireTargets,
  getFirePreview,
  isFlagshipInDanger,
} from './engine.js';

function createMatrix(val = 0) {
  return Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(val));
}

function getTheoreticalReachCells(type, r, c, owner) {
  const cells = [];
  const addRays = (dirs, maxSteps = 4) => {
    for (const [dr, dc] of dirs) {
      for (let step = 1; step <= maxSteps; step++) {
        const nr = r + dr * step;
        const nc = c + dc * step;
        if (!inBounds(nr, nc)) break;
        cells.push({ r: nr, c: nc });
      }
    }
  };
  if (type === 'flagship') addRays(ALL_DIRS, 1);
  else if (type === 'carrier') addRays(ALL_DIRS, 4);
  else if (type === 'battleship') addRays(ORTHO_DIRS, 5);
  else if (type === 'cruiser') addRays(DIAG_DIRS, 5);
  else if (type === 'submarine') {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      if (inBounds(r + dr, c + dc)) cells.push({ r: r + dr, c: c + dc });
    }
  } else if (type === 'destroyer') {
    const fwd = PLAYER_META[owner].forward;
    for (const dc of [-1, 0, 1]) {
      if (inBounds(r + fwd, c + dc)) cells.push({ r: r + fwd, c: c + dc });
    }
  }
  return cells;
}

// Pure fair-play Bayesian heatmap using ONLY what `aiPlayer` can legally see or deduce
export function buildHeatMap(state, aiPlayer) {
  const enemy = opponentOf(aiPlayer);
  const vis = getVisionSet(state, aiPlayer);
  const intel = state.intel[aiPlayer];
  const prob = createMatrix(1.0);
  const enemyHomeRows = PLAYER_META[enemy].deployRows;

  // 1. Prior: slightly favor enemy home half early game
  const earlyFactor = Math.max(0.15, 1 - state.round * 0.08);
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (enemyHomeRows.includes(r)) {
        prob[r][c] += 2.2 * earlyFactor;
      } else if (r === 3 || r === 4) {
        prob[r][c] += 0.8;
      }
    }
  }

  // 2. Active vision overrides uncertainty completely
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (vis.has(`${r},${c}`)) {
        const foe = getShipAt(state, r, c, enemy);
        if (foe) {
          const def = SHIP_TYPES[foe.type];
          const killBonus = foe.hp === 1 ? 35 : 0;
          prob[r][c] = (foe.type === 'flagship' ? 320 : 80 + def.value * 0.7) + killBonus;
        } else {
          prob[r][c] = 0;
        }
      }
    }
  }

  // 3. Apply Sonar Pings (clear 3x3 suppresses; contact boosts 8 neighbors)
  for (const ping of intel.pings) {
    const age = state.ply - ping.ply;
    if (age > 6) continue;
    const decay = Math.max(0.25, 1 - age * 0.16);

    if (ping.kind === 'clear') {
      const suppress = age <= 1 ? 0.06 : age <= 2 ? 0.22 : 0.55;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = ping.r + dr;
          const nc = ping.c + dc;
          if (inBounds(nr, nc) && !vis.has(`${nr},${nc}`)) {
            prob[nr][nc] *= suppress;
          }
        }
      }
      // Endgame compass bearing!
      if (ping.bearing) {
        const dirMap = {
          '↑': [-1, 0], '↗': [-1, 1], '→': [0, 1], '↘': [1, 1],
          '↓': [1, 0], '↙': [1, -1], '←': [0, -1], '↖': [-1, -1],
        };
        const vec = dirMap[ping.bearing];
        if (vec) {
          for (let r = 0; r < BOARD_SIZE; r++) {
            for (let c = 0; c < BOARD_SIZE; c++) {
              if (vis.has(`${r},${c}`)) continue;
              const dr = Math.sign(r - ping.r);
              const dc = Math.sign(c - ping.c);
              if (dr === vec[0] && dc === vec[1]) {
                prob[r][c] += 26 * decay;
              } else {
                prob[r][c] *= 0.25;
              }
            }
          }
        }
      }
    } else if (ping.kind === 'contact') {
      if (!vis.has(`${ping.r},${ping.c}`)) prob[ping.r][ping.c] *= 0.15;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nr = ping.r + dr;
          const nc = ping.c + dc;
          if (inBounds(nr, nc) && !vis.has(`${nr},${nc}`)) {
            prob[nr][nc] += 18 * decay;
          }
        }
      }
    }
  }

  // 4. Enemy Muzzle Flashes (exact square + chess movement spread)
  for (const fl of intel.flashes) {
    const age = state.ply - fl.ply;
    if (age > 4) continue;
    const decay = Math.max(0.25, 1 - age * 0.22);
    const valBoost = fl.shipType === 'flagship' ? 45 : fl.shipType === 'carrier' ? 28 : 18;
    if (!vis.has(`${fl.r},${fl.c}`)) {
      prob[fl.r][fl.c] += (24 + valBoost) * decay;
    }
    // If flash is >= 2 plies old, enemy may have moved along chess lines
    if (age >= 2) {
      const reach = getTheoreticalReachCells(fl.shipType, fl.r, fl.c, enemy);
      for (const cell of reach) {
        if (!vis.has(`${cell.r},${cell.c}`)) {
          prob[cell.r][cell.c] += 6.5 * decay;
        }
      }
    }
  }

  // 5. Enemy Submarine Torpedoes (8 Knight origin tiles!)
  for (const torp of intel.torpedoes) {
    const age = state.ply - torp.ply;
    if (age > 3) continue;
    const decay = Math.max(0.3, 1 - age * 0.25);
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      const nr = torp.r + dr;
      const nc = torp.c + dc;
      if (inBounds(nr, nc) && !vis.has(`${nr},${nc}`)) {
        prob[nr][nc] += 14 * decay;
      }
    }
  }

  // 6. Ghosts (last known enemy ships that slipped into fog)
  for (const g of intel.ghosts) {
    const age = state.ply - g.ply;
    if (age > 4 || vis.has(`${g.r},${g.c}`)) continue;
    const decay = Math.max(0.2, 1 - age * 0.22);
    const mult = g.type === 'flagship' ? 2.6 : 1.0;
    prob[g.r][g.c] += 18 * mult * decay;
    const reach = getTheoreticalReachCells(g.type, g.r, g.c, enemy);
    for (const cell of reach) {
      if (!vis.has(`${cell.r},${cell.c}`)) {
        prob[cell.r][cell.c] += 7.5 * mult * decay;
      }
    }
  }

  return prob;
}

// Estimate danger of standing on (r, c) for `aiPlayer`
function computeTileDanger(state, aiPlayer, r, c, prob) {
  const enemy = opponentOf(aiPlayer);
  const vis = getVisionSet(state, aiPlayer);
  let danger = 0;

  // Exposed by enemy muzzle flash? (If our ship fired from (r, c) last turn)
  const ourFlashesOnUs = state.intel[enemy].flashes.some((f) => f.r === r && f.c === c);
  if (ourFlashesOnUs) danger += 14;

  // Visible enemies that could strike (r, c)
  for (const foe of getAliveShips(state, enemy)) {
    if (!vis.has(`${foe.r},${foe.c}`)) continue;
    const d = chebyshev(foe.r, foe.c, r, c);
    if (foe.type === 'battleship' && (foe.r === r || foe.c === c)) danger += 22;
    if (foe.type === 'cruiser' && Math.abs(foe.r - r) === Math.abs(foe.c - c)) danger += 18;
    if (foe.type === 'carrier' && d <= 5) danger += 16;
    if (foe.type === 'submarine') {
      const dr = Math.abs(foe.r - r);
      const dc = Math.abs(foe.c - c);
      if ((dr === 2 && dc === 1) || (dr === 1 && dc === 2)) danger += 30;
    }
    if (d <= 1) danger += 15;
  }

  // High probability fog nearby
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && !vis.has(`${nr},${nc}`)) {
        danger += Math.min(8, prob[nr][nc] * 0.12);
      }
    }
  }

  return danger;
}

function evaluateFireCandidates(state, aiPlayer, prob) {
  const enemy = opponentOf(aiPlayer);
  const vis = getVisionSet(state, aiPlayer);
  const candidates = [];
  const ships = getAliveShips(state, aiPlayer);

  for (const ship of ships) {
    if (!canShipFire(state, ship)) continue;
    const targets = getLegalFireTargets(state, ship.id);
    const def = SHIP_TYPES[ship.type];

    for (const t of targets) {
      const preview = getFirePreview(state, ship.id, t.r, t.c);
      let score = 0;

      // Damage score across all damaged cells (Crucial for Battleship 2-tile broadside!)
      for (const cell of preview.damageCells) {
        const foe = vis.has(`${cell.r},${cell.c}`) ? getShipAt(state, cell.r, cell.c, enemy) : null;
        if (foe) {
          const foeDef = SHIP_TYPES[foe.type];
          const lethal = foe.hp <= def.damage;
          if (foe.type === 'flagship') {
            score += lethal ? 10000 : 280 * def.damage;
          } else {
            score += (lethal ? foeDef.value * 2.1 : foeDef.value * 0.9) * Math.min(foe.hp, def.damage);
          }
        } else {
          // Fog shot: value proportional to probability heatmap
          score += prob[cell.r][cell.c] * (def.damage === 2 ? 1.35 : 1.0);
        }
      }

      // Recon Flare bonus (Cruiser 3x3 & Carrier + cross)
      if (preview.reconCells.length > 0) {
        let fogUncovered = 0;
        for (const rc of preview.reconCells) {
          if (!vis.has(`${rc.r},${rc.c}`)) {
            fogUncovered += 1 + Math.min(4, prob[rc.r][rc.c] * 0.25);
          }
        }
        score += fogUncovered * 3.8;
      }

      // Destroyer Mine placement bonus in strategic mid-board tiles
      if (ship.type === 'destroyer') {
        const alreadyMine = getMineAt(state, t.r, t.c, aiPlayer);
        if (!alreadyMine && !vis.has(`${t.r},${t.c}`)) {
          score += 11;
        }
        if (t.r >= 2 && t.r <= 5 && t.c >= 1 && t.c <= 6) {
          score += 10; // high-traffic central sea lane
        }
      }

      // Stealth Submarine gets bonus for firing without revealing itself!
      if (def.stealth) {
        score += 7;
      } else if (ship.type === 'flagship') {
        // Avoid revealing our Flagship via muzzle flash unless the shot is truly high-value!
        score -= 24;
      } else if (ship.type === 'carrier') {
        score -= 5;
      }

      // Small penalty if shooting an already-known clear tile with no flare benefit
      if (vis.has(`${t.r},${t.c}`) && !getShipAt(state, t.r, t.c, enemy) && preview.reconCells.length === 0) {
        score -= 35;
      }

      candidates.push({
        kind: 'fire',
        shipId: ship.id,
        r: t.r,
        c: t.c,
        score,
      });
    }
  }

  return candidates;
}

function evaluateMoveCandidates(state, aiPlayer, prob) {
  const enemy = opponentOf(aiPlayer);
  const vis = getVisionSet(state, aiPlayer);
  const candidates = [];
  const ships = getAliveShips(state, aiPlayer);
  const fwd = PLAYER_META[aiPlayer].forward;
  const promoRow = PLAYER_META[aiPlayer].promoRow;
  const endgame = ships.length <= 2;

  // Find highest-probability target cell on heatmap for endgame pursuit
  let bestTargetR = 3.5;
  let bestTargetC = 3.5;
  let bestTargetVal = -1;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      if (prob[r][c] > bestTargetVal) {
        bestTargetVal = prob[r][c];
        bestTargetR = r;
        bestTargetC = c;
      }
    }
  }

  for (const ship of ships) {
    if (!canShipMove(state, ship)) continue;
    const moves = getLegalMoves(state, ship.id);
    const def = SHIP_TYPES[ship.type];
    const currentDanger = computeTileDanger(state, aiPlayer, ship.r, ship.c, prob);

    for (const m of moves) {
      let score = 0;

      // 1. Ramming a visible enemy!
      const foe = vis.has(`${m.r},${m.c}`) ? getShipAt(state, m.r, m.c, enemy) : null;
      if (foe) {
        const foeDef = SHIP_TYPES[foe.type];
        if (foe.type === 'flagship') {
          score += foe.hp <= 2 ? 9500 : 190;
        } else if (foe.hp <= 2) {
          // Clean capture (no recoil!)
          score += foeDef.value * 2.2;
          if (ship.type === 'flagship') score -= 35; // cautious flagship ram
        } else {
          // 3-HP Carrier survives ram -> we take 1 recoil!
          score += ship.hp > 1 ? foeDef.value * 0.9 : foeDef.value - def.value;
        }
      }

      // 2. Safety delta (especially huge for Flagship & Carrier!)
      const destDanger = computeTileDanger(state, aiPlayer, m.r, m.c, prob);
      const safetyWeight = ship.type === 'flagship' ? 3.2 : ship.type === 'carrier' ? 1.4 : 0.7;
      score += (currentDanger - destDanger) * safetyWeight;

      // Bonus for Flagship escaping direct sight or flash exposure
      if (ship.type === 'flagship' && isFlagshipInDanger(state, aiPlayer)) {
        score += (currentDanger - destDanger) * 2.5 + 18;
      }

      // Bonus for dodging after being spotted/flashed
      if (ship.spottedUntilMove[enemy]) {
        score += ship.type === 'flagship' ? 55 : 16;
      }

      // 3. New Fog-of-War exploration value!
      let newVis = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = m.r + dr;
          const nc = m.c + dc;
          if (inBounds(nr, nc) && !vis.has(`${nr},${nc}`)) {
            newVis += 1 + Math.min(3, prob[nr][nc] * 0.15);
          }
        }
      }
      if (ship.type === 'destroyer') {
        const r2 = m.r + fwd * 2;
        for (let dc = -1; dc <= 1; dc++) {
          if (inBounds(r2, m.c + dc) && !vis.has(`${r2},${m.c + dc}`)) {
            newVis += 1.4;
          }
        }
      }
      // Flagship should NOT recklessly scout into fog early, EXCEPT in endgame!
      const scoutWeight = ship.type === 'flagship' ? (endgame ? 2.8 : 0.3) : ship.type === 'destroyer' ? 3.4 : 2.1;
      score += newVis * scoutWeight;

      // 4. Destroyer promotion push!
      if (ship.type === 'destroyer') {
        const distToPromo = Math.abs(promoRow - m.r);
        score += (7 - distToPromo) * 4.5;
        if (m.r === promoRow) score += 85;
      }

      // 5. Offensive positioning: Submarines love being a Knight's jump from high-prob/visible targets!
      if (ship.type === 'submarine') {
        let bestThreat = 0;
        for (const [dr, dc] of KNIGHT_OFFSETS) {
          const tr = m.r + dr;
          const tc = m.c + dc;
          if (inBounds(tr, tc)) {
            bestThreat = Math.max(bestThreat, prob[tr][tc]);
          }
        }
        score += Math.min(48, bestThreat * 0.45);
      }

      // Battleships love aligning rank/file with high-prob/visible targets
      if (ship.type === 'battleship') {
        let lineMax = 0;
        for (const [dr, dc] of ORTHO_DIRS) {
          let nr = m.r + dr;
          let nc = m.c + dc;
          while (inBounds(nr, nc)) {
            lineMax = Math.max(lineMax, prob[nr][nc]);
            nr += dr;
            nc += dc;
          }
        }
        score += Math.min(34, lineMax * 0.32);
      }

      // Cruisers love diagonals with high-prob/visible targets
      if (ship.type === 'cruiser') {
        let diagMax = 0;
        for (const [dr, dc] of DIAG_DIRS) {
          let nr = m.r + dr;
          let nc = m.c + dc;
          while (inBounds(nr, nc)) {
            diagMax = Math.max(diagMax, prob[nr][nc]);
            nr += dr;
            nc += dc;
          }
        }
        score += Math.min(30, diagMax * 0.3);
      }

      // Center control bonus for non-flagship pieces; endgame Flagship hunts!
      if (ship.type !== 'flagship') {
        const centerDist = Math.abs(m.r - 3.5) + Math.abs(m.c - 3.5);
        score += (6 - centerDist) * 1.1;
      } else if (endgame) {
        // Endgame hunter mode: close distance to highest-probability enemy cell!
        const curDist = chebyshev(ship.r, ship.c, bestTargetR, bestTargetC);
        const newDist = chebyshev(m.r, m.c, bestTargetR, bestTargetC);
        score += (curDist - newDist) * 18;
      } else {
        // Flagship prefers staying behind the front line early/mid game
        const homeBack = aiPlayer === 'red' ? 0 : 7;
        score -= Math.abs(m.r - homeBack) * 2.8;
      }

      candidates.push({
        kind: 'move',
        shipId: ship.id,
        r: m.r,
        c: m.c,
        score,
      });
    }
  }

  return candidates;
}

function pickByDifficulty(candidates, difficulty) {
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);

  if (difficulty === 'hard') {
    // Tiny tie-breaking jitter among near-optimal moves so games stay varied
    const top = candidates[0];
    const near = candidates.filter((c) => c.score >= top.score - 2.5).slice(0, 3);
    return near[Math.floor(Math.random() * near.length)];
  }
  if (difficulty === 'medium') {
    const pool = candidates.slice(0, Math.min(3, candidates.length));
    // If there's a killer move (Flagship kill), always take it
    if (candidates[0].score > 5000) return candidates[0];
    const weights = pool.map((c, idx) => Math.max(1, 10 - idx * 3));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weights[i];
      if (r <= 0) return pool[i];
    }
    return pool[0];
  }
  // easy
  if (candidates[0].score > 5000 && Math.random() < 0.75) return candidates[0];
  const pool = candidates.slice(0, Math.min(7, candidates.length));
  return pool[Math.floor(Math.random() * pool.length)];
}

// Decide the single next AI action (called twice per AI turn so Action 2 adapts to Action 1!)
export function chooseNextAiAction(state, aiPlayer) {
  const prob = buildHeatMap(state, aiPlayer);
  const diff = state.difficulty || 'medium';

  const canMoveNow = state.turnActions.movedShipId === null;
  const canFireNow = state.turnActions.firedShipId === null;

  const moveCandidates = canMoveNow ? evaluateMoveCandidates(state, aiPlayer, prob) : [];
  const fireCandidates = canFireNow ? evaluateFireCandidates(state, aiPlayer, prob) : [];

  const bestMove = pickByDifficulty(moveCandidates, diff);
  const bestFire = pickByDifficulty(fireCandidates, diff);

  if (!bestMove && !bestFire) return { kind: 'end_turn' };
  if (!bestMove) return bestFire;
  if (!bestFire) return bestMove;

  // Both available: pick whichever has higher immediate tactical urgency!
  // E.g. Lethal shot > Flagship emergency escape > Recon flare > Positioning
  if (bestFire.score > 5000) return bestFire;
  if (bestMove.score > 5000) return bestMove;
  if (isFlagshipInDanger(state, aiPlayer) && bestMove.score > 25) return bestMove;

  // Slightly favor firing a Cruiser/Carrier flare first to inform the move, or moving a scout first
  return bestFire.score >= bestMove.score ? bestFire : bestMove;
}

export function chooseAiPromotion(state, aiPlayer) {
  const ships = getAliveShips(state, aiPlayer);
  const subs = ships.filter((s) => s.type === 'submarine').length;
  const bbs = ships.filter((s) => s.type === 'battleship').length;
  if (subs < 2) return 'submarine';
  if (bbs < 2) return 'battleship';
  return 'cruiser';
}
