import {
  BOARD_SIZE,
  PLAYERS,
  PLAYER_META,
  SHIP_TYPES,
  PROMOTION_CHOICES,
  MAX_MINES_PER_PLAYER,
  FILES,
  ORTHO_DIRS,
  DIAG_DIRS,
  ALL_DIRS,
  KNIGHT_OFFSETS,
  inBounds,
  coordToLabel,
} from './constants.js';
import { getShipSvg, MINE_SVG, WRECK_SVG } from './icons.js';
import { sound } from './audio.js';
import { FxLayer } from './fx.js';
import {
  opponentOf,
  createGameState,
  applyPreset,
  randomizeDeployment,
  moveDeployShip,
  confirmDeployment,
  getShipById,
  getShipAt,
  getMineAt,
  getAliveShips,
  getVisionSet,
  canShipMove,
  canShipFire,
  getLegalMoves,
  getLegalFireTargets,
  getFirePreview,
  performMove,
  performFire,
  applyPromotion,
  isFlagshipInDanger,
  hasAnyActionLeft,
  canEndTurnEarly,
  endTurn,
} from './engine.js';
import { chooseNextAiAction, chooseAiPromotion } from './ai.js';

// DOM references
const el = {
  boardGrid: document.getElementById('boardGrid'),
  boardFrame: document.getElementById('boardFrame'),
  fxCanvas: document.getElementById('fxCanvas'),
  coordTop: document.getElementById('coordTop'),
  coordBottom: document.getElementById('coordBottom'),
  coordLeft: document.getElementById('coordLeft'),
  coordRight: document.getElementById('coordRight'),
  phaseBadge: document.getElementById('phaseBadge'),
  roundLabel: document.getElementById('roundLabel'),
  actionPills: document.getElementById('actionPills'),
  pillMove: document.getElementById('pillMove'),
  pillFire: document.getElementById('pillFire'),
  pillMoveState: document.getElementById('pillMoveState'),
  pillFireState: document.getElementById('pillFireState'),
  btnEndTurn: document.getElementById('btnEndTurn'),
  flagshipAlert: document.getElementById('flagshipAlert'),
  deployBar: document.getElementById('deployBar'),
  btnStartBattle: document.getElementById('btnStartBattle'),
  btnRandomize: document.getElementById('btnRandomize'),
  inspectorBody: document.getElementById('inspectorBody'),
  intelModeHint: document.getElementById('intelModeHint'),
  mineCounter: document.getElementById('mineCounter'),
  blueCount: document.getElementById('blueCount'),
  redCount: document.getElementById('redCount'),
  blueRoster: document.getElementById('blueRoster'),
  redRoster: document.getElementById('redRoster'),
  combatLog: document.getElementById('combatLog'),
  aiThinkingBadge: document.getElementById('aiThinkingBadge'),
  btnModeAi: document.getElementById('btnModeAi'),
  btnModeHotseat: document.getElementById('btnModeHotseat'),
  selectDifficulty: document.getElementById('selectDifficulty'),
  btnRules: document.getElementById('btnRules'),
  btnMute: document.getElementById('btnMute'),
  btnNewGame: document.getElementById('btnNewGame'),
  rulesModal: document.getElementById('rulesModal'),
  btnCloseRules: document.getElementById('btnCloseRules'),
  btnRulesOk: document.getElementById('btnRulesOk'),
  fleetCodexGrid: document.getElementById('fleetCodexGrid'),
  promoModal: document.getElementById('promoModal'),
  promoChoices: document.getElementById('promoChoices'),
  curtainModal: document.getElementById('curtainModal'),
  curtainTitle: document.getElementById('curtainTitle'),
  curtainDesc: document.getElementById('curtainDesc'),
  btnCurtainReady: document.getElementById('btnCurtainReady'),
  gameoverModal: document.getElementById('gameoverModal'),
  gameoverIcon: document.getElementById('gameoverIcon'),
  gameoverTitle: document.getElementById('gameoverTitle'),
  gameoverReason: document.getElementById('gameoverReason'),
  gameoverStats: document.getElementById('gameoverStats'),
  btnInspectBoard: document.getElementById('btnInspectBoard'),
  btnPlayAgain: document.getElementById('btnPlayAgain'),
};

const fx = new FxLayer(el.fxCanvas);

// App runtime state
let state = createGameState({ mode: 'ai', difficulty: 'medium' });
let selectedShipId = null;
let actionMode = 'move'; // 'move' | 'fire'
let hoverCell = null; // { r, c }
let aiBusy = false;
let curtainPending = false;
let turnTimer = null;

function clearTimers() {
  if (turnTimer) {
    clearTimeout(turnTimer);
    turnTimer = null;
  }
}

function getViewer() {
  if (state.phase === 'deploy') return state.deployPlayer;
  if (state.mode === 'ai') return PLAYERS.BLUE;
  return state.currentPlayer;
}

function isBoardFlipped() {
  if (state.phase === 'gameover') return false;
  return state.mode === 'hotseat' && getViewer() === PLAYERS.RED;
}

function isHumanInputAllowed() {
  if (curtainPending || aiBusy) return false;
  if (state.phase === 'gameover' || state.phase === 'promotion') return false;
  if (state.phase === 'battle' && state.mode === 'ai' && state.currentPlayer !== PLAYERS.BLUE) return false;
  return true;
}

function triggerBoardShake() {
  el.boardFrame.classList.remove('shake');
  void el.boardFrame.offsetWidth;
  el.boardFrame.classList.add('shake');
}

// Render visual & audio feedback for engine events
function playActionEvents(events, viewer) {
  let didShake = false;

  for (const ev of events) {
    if (ev.type === 'move') {
      if (ev.owner === viewer || state.phase === 'gameover') {
        sound.playMove();
        fx.spawnRipple(ev.r, ev.c, { color: '#38bdf8', maxScale: 0.65, rings: 1 });
      }
    } else if (ev.type === 'projectile') {
      sound.playFire(ev.stealth);
      // Never leak hidden stealth submarine origin!
      const showOrigin = ev.owner === viewer || !ev.stealth;
      if (showOrigin) {
        fx.spawnProjectile(ev.fromR, ev.fromC, ev.toR, ev.toC, {
          stealth: ev.stealth,
          owner: ev.owner,
        });
      } else {
        fx.spawnRipple(ev.toR, ev.toC, { color: '#a78bfa', maxScale: 1.0, rings: 2 });
      }
    } else if (ev.type === 'flare') {
      if (ev.owner === viewer) {
        fx.spawnRipple(ev.r, ev.c, { color: '#38bdf8', maxScale: 1.45, rings: 2 });
      }
    } else if (ev.type === 'hit') {
      sound.playHit(ev.sunk);
      fx.spawnExplosion(ev.r, ev.c, { big: ev.sunk || ev.damage >= 2, color: '#fb7185' });
      const label = ev.sunk ? 'ПОТОПЛЕН!' : ev.damage >= 2 ? `−${ev.damage} БРОНЕБОЙ!` : `−${ev.damage} ПОПАДАНИЕ`;
      fx.spawnFloatText(ev.r, ev.c, label, ev.sunk ? '#fde047' : '#fda4af');
      if (!didShake) {
        triggerBoardShake();
        didShake = true;
      }
    } else if (ev.type === 'miss') {
      if (ev.owner === viewer) {
        sound.playSonar(ev.contact);
        fx.spawnRipple(ev.r, ev.c, {
          color: ev.contact ? '#f59e0b' : '#38bdf8',
          maxScale: ev.contact ? 1.15 : 0.85,
          rings: ev.contact ? 2 : 1,
        });
        if (ev.contact) {
          fx.spawnFloatText(ev.r, ev.c, 'КОНТАКТ РЯДОМ!', '#fde68a');
        } else if (ev.bearing) {
          fx.spawnFloatText(ev.r, ev.c, `ПЕЛЕНГ ${ev.bearing}`, '#7dd3fc');
        } else if (ev.mineAction === 'placed') {
          fx.spawnFloatText(ev.r, ev.c, 'МИНА ПОСТАВЛЕНА', '#fbbf24');
        } else if (ev.mineAction === 'swept') {
          fx.spawnFloatText(ev.r, ev.c, 'МИНА СНЯТА!', '#34d399');
        } else {
          fx.spawnFloatText(ev.r, ev.c, 'ЧИСТО 3×3', '#7dd3fc');
        }
      } else {
        // Defender sees splash where enemy fired
        sound.playSonar(false);
        fx.spawnRipple(ev.r, ev.c, { color: '#94a3b8', maxScale: 0.75, rings: 1 });
      }
    } else if (ev.type === 'mine') {
      sound.playMine();
      fx.spawnExplosion(ev.r, ev.c, { big: true, color: '#f59e0b' });
      fx.spawnFloatText(ev.r, ev.c, 'МИНА! −1', '#fde047');
      if (!didShake) {
        triggerBoardShake();
        didShake = true;
      }
    } else if (ev.type === 'ram') {
      sound.playRam();
      fx.spawnExplosion(ev.r, ev.c, { big: true, color: '#fb923c' });
      fx.spawnFloatText(ev.r, ev.c, 'ТАРАН! −2', '#fde68a');
      if (!didShake) {
        triggerBoardShake();
        didShake = true;
      }
    } else if (ev.type === 'flagship_danger' && ev.owner === viewer) {
      sound.playAlert();
    } else if (ev.type === 'gameover') {
      const humanWon = state.mode === 'ai' ? ev.winner === PLAYERS.BLUE : true;
      sound.playVictory(humanWon);
    }
  }
}

// Compute deduction highlight cells when hovering a sonar ping / flash / torpedo
function computeHoverDeduction(viewer) {
  const result = { cells: new Set(), style: 'preview-deduction', note: null };
  if (!hoverCell || state.phase !== 'battle') return result;

  const { r, c } = hoverCell;
  const intel = state.intel[viewer];

  // 1. Hovering a torpedo strike marker -> highlight 8 Knight jump origins!
  const torp = intel.torpedoes.find((t) => t.r === r && t.c === c);
  if (torp) {
    for (const [dr, dc] of KNIGHT_OFFSETS) {
      if (inBounds(r + dr, c + dc)) result.cells.add(`${r + dr},${c + dc}`);
    }
    result.style = 'preview-deduction';
    result.note = `🎯 Торпеда Подлодки (${coordToLabel(r, c)}): подсвечены возможные точки пуска (ход Коня).`;
    return result;
  }

  // 2. Hovering an enemy muzzle flash -> highlight possible chess escape lines!
  const flash = intel.flashes.find((f) => f.r === r && f.c === c);
  if (flash) {
    const def = SHIP_TYPES[flash.shipType];
    const addRays = (dirs, maxSteps = 7) => {
      for (const [dr, dc] of dirs) {
        for (let s = 1; s <= maxSteps; s++) {
          const nr = r + dr * s;
          const nc = c + dc * s;
          if (!inBounds(nr, nc)) break;
          result.cells.add(`${nr},${nc}`);
        }
      }
    };
    if (flash.shipType === 'flagship') addRays(ALL_DIRS, 1);
    else if (flash.shipType === 'carrier') addRays(ALL_DIRS, 7);
    else if (flash.shipType === 'battleship') addRays(ORTHO_DIRS, 7);
    else if (flash.shipType === 'cruiser') addRays(DIAG_DIRS, 7);
    else if (flash.shipType === 'destroyer') {
      const fwd = PLAYER_META[opponentOf(viewer)].forward;
      for (const dc of [-1, 0, 1]) {
        if (inBounds(r + fwd, c + dc)) result.cells.add(`${r + fwd},${c + dc}`);
      }
    }
    result.style = 'preview-deduction-amber';
    result.note = `🔥 Вспышка врага (${def.chessSymbol} ${def.name} на ${coordToLabel(r, c)}): если он ушёл, то по подсвеченным линиям.`;
    return result;
  }

  // 3. Hovering a contact sonar ping -> highlight 8 surrounding cells!
  const ping = intel.pings.find((p) => p.r === r && p.c === c && p.kind === 'contact');
  if (ping) {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        if (inBounds(r + dr, c + dc)) result.cells.add(`${r + dr},${c + dc}`);
      }
    }
    result.style = 'preview-deduction-amber';
    result.note = `📡 Сонар «Контакт рядом» (${coordToLabel(r, c)}): вражеский корабль находился в одной из 8 соседних клеток!`;
    return result;
  }

  return result;
}

function renderCoords(flipped) {
  const files = flipped ? [...FILES].reverse() : FILES;
  const ranks = flipped
    ? [1, 2, 3, 4, 5, 6, 7, 8]
    : [8, 7, 6, 5, 4, 3, 2, 1];

  const fileHtml = files.map((f) => `<span>${f}</span>`).join('');
  const rankHtml = ranks.map((n) => `<span>${n}</span>`).join('');
  el.coordTop.innerHTML = fileHtml;
  el.coordBottom.innerHTML = fileHtml;
  el.coordLeft.innerHTML = rankHtml;
  el.coordRight.innerHTML = rankHtml;
}

function renderHpPips(hp, maxHp) {
  const cls = hp === maxHp ? 'full' : hp === 1 ? 'low' : 'mid';
  let out = '<div class="hp-pips">';
  for (let i = 0; i < maxHp; i++) {
    out += `<span class="hp-pip ${i < hp ? `filled ${cls}` : ''}"></span>`;
  }
  out += '</div>';
  return out;
}

function renderBoard() {
  const viewer = getViewer();
  const enemy = opponentOf(viewer);
  const flipped = isBoardFlipped();
  fx.setFlipped(flipped);
  renderCoords(flipped);

  const revealAll = state.phase === 'gameover';
  const vis = revealAll ? null : getVisionSet(state, viewer);
  const intel = state.intel[viewer];

  const activeFlareSet = new Set(
    (state.flares[viewer] || [])
      .filter((f) => f.expiresAfterPly >= state.ply)
      .map((f) => `${f.r},${f.c}`)
  );

  // Legal moves or fire targets for selected ship
  const selectedShip = selectedShipId ? getShipById(state, selectedShipId) : null;
  const moveMap = new Map();
  const fireSet = new Set();

  if (state.phase === 'battle' && selectedShip && selectedShip.owner === viewer && isHumanInputAllowed()) {
    if (actionMode === 'move' && canShipMove(state, selectedShip)) {
      for (const m of getLegalMoves(state, selectedShip.id)) {
        moveMap.set(`${m.r},${m.c}`, m);
      }
    } else if (actionMode === 'fire' && canShipFire(state, selectedShip)) {
      for (const t of getLegalFireTargets(state, selectedShip.id)) {
        fireSet.add(`${t.r},${t.c}`);
      }
    }
  }

  // Hover Fire Preview
  const previewDmg = new Set();
  const previewRecon = new Set();
  if (
    hoverCell &&
    selectedShip &&
    actionMode === 'fire' &&
    fireSet.has(`${hoverCell.r},${hoverCell.c}`)
  ) {
    const pv = getFirePreview(state, selectedShip.id, hoverCell.r, hoverCell.c);
    for (const d of pv.damageCells) previewDmg.add(`${d.r},${d.c}`);
    for (const rc of pv.reconCells) previewRecon.add(`${rc.r},${rc.c}`);
  }

  // Hover Deduction Helper (when not hovering a fire target)
  const deduction = previewDmg.size === 0 ? computeHoverDeduction(viewer) : { cells: new Set(), style: '', note: null };

  const deployRows = state.phase === 'deploy' ? PLAYER_META[viewer].deployRows : [];

  let html = '';
  for (let vr = 0; vr < BOARD_SIZE; vr++) {
    for (let vc = 0; vc < BOARD_SIZE; vc++) {
      const r = flipped ? BOARD_SIZE - 1 - vr : vr;
      const c = flipped ? BOARD_SIZE - 1 - vc : vc;
      const key = `${r},${c}`;
      const isLight = (r + c) % 2 === 0;

      const isVisible =
        revealAll ||
        (state.phase === 'deploy' ? deployRows.includes(r) : vis.has(key));

      const classes = ['cell', isLight ? 'light' : 'dark'];
      if (state.phase === 'deploy') {
        classes.push(deployRows.includes(r) ? 'deploy-zone' : 'fog');
      } else {
        classes.push(isVisible ? 'visible' : 'fog');
      }

      if (activeFlareSet.has(key) && state.phase === 'battle') classes.push('flare');
      if (selectedShip && selectedShip.r === r && selectedShip.c === c) classes.push('selected');

      const moveInfo = moveMap.get(key);
      if (moveInfo) {
        classes.push(moveInfo.isRamPreview ? 'legal-ram' : 'legal-move');
      }
      if (fireSet.has(key)) classes.push('legal-fire');
      if (previewDmg.has(key)) classes.push('preview-damage');
      else if (previewRecon.has(key)) classes.push('preview-recon');

      if (deduction.cells.has(key)) classes.push(deduction.style);

      let inner = '';

      // 1. Wreckage (subtle background layer)
      const wreck = state.wrecks.find((w) => w.r === r && w.c === c);
      if (wreck) {
        const wColor = wreck.owner === PLAYERS.BLUE ? '#38bdf8' : '#fb7185';
        inner += `<div class="marker-layer" style="color:${wColor}">${WRECK_SVG}</div>`;
      }

      // 2. Friendly mines (always visible to owner; all mines visible at gameover)
      const mine = revealAll
        ? getMineAt(state, r, c)
        : getMineAt(state, r, c, viewer);
      if (mine) {
        inner += `<div class="marker-layer" title="Скрытая мина (${coordToLabel(r, c)})">${MINE_SVG}</div>`;
      }

      // 3. Ships (own ships always visible; enemy ships visible if inside radar or gameover)
      const ship = getShipAt(state, r, c);
      const canSeeShip = ship && (revealAll || ship.owner === viewer || isVisible);

      if (canSeeShip) {
        const def = SHIP_TYPES[ship.type];
        const hasActed =
          state.phase === 'battle' &&
          ship.owner === state.currentPlayer &&
          (state.turnActions.movedShipId === ship.id || state.turnActions.firedShipId === ship.id);
        const spottedGlow = ship.owner !== viewer && ship.spottedUntilMove[viewer];
        inner += `
          <div class="ship-token ${hasActed ? 'acted' : ''} ${spottedGlow ? 'spotted-glow' : ''}">
            <span class="chess-corner">${def.chessSymbol}</span>
            ${getShipSvg(ship.type, ship.owner)}
            ${renderHpPips(ship.hp, ship.maxHp)}
          </div>
        `;
      } else if (state.phase === 'battle') {
        // 4. Ghost last-known enemy ship in fog
        const ghost = intel.ghosts.find((g) => g.r === r && g.c === c);
        if (ghost && !isVisible) {
          inner += `
            <div class="ship-token ghost">
              ${getShipSvg(ghost.type, enemy)}
              ${renderHpPips(ghost.hp, ghost.maxHp)}
            </div>
          `;
        }
      }

      // 5. Intel markers (Sonar Pings, Muzzle Flashes, Torpedo Impacts)
      if (state.phase === 'battle') {
        const ping = intel.pings.find((p) => p.r === r && p.c === c);
        if (ping && !canSeeShip) {
          const age = Math.max(0, Math.floor((state.ply - ping.ply) / 2));
          const ageLabel = age === 0 ? '' : `<span class="age-tag">-${age}</span>`;
          if (ping.kind === 'contact') {
            inner += `<div class="ping-badge ping-contact" title="Сонар: враг в 1 клетке рядом">📡${ageLabel}</div>`;
          } else if (ping.kind === 'clear') {
            const sym = ping.bearing ? ping.bearing : '·';
            inner += `<div class="ping-badge ping-clear" title="${ping.bearing ? `Пеленг Флагмана: ${ping.bearing}` : 'Чисто 3×3'}">${sym}${ageLabel}</div>`;
          }
        }

        const flash = intel.flashes.find((f) => f.r === r && f.c === c);
        if (flash && !canSeeShip) {
          const fDef = SHIP_TYPES[flash.shipType];
          inner += `<div class="flash-badge" title="Вспышка залпа: ${fDef.name}">🔥<span class="age-tag">${fDef.chessSymbol}</span></div>`;
        }

        const torp = intel.torpedoes.find((t) => t.r === r && t.c === c);
        if (torp) {
          inner += `<div class="torpedo-badge" title="Торпеда Подлодки (наведите, чтобы увидеть 8 клеток пуска)">♘!</div>`;
        }
      }

      html += `<div class="${classes.join(' ')}" data-r="${r}" data-c="${c}" role="gridcell" aria-label="${coordToLabel(r, c)}">${inner}</div>`;
    }
  }

  el.boardGrid.innerHTML = html;
  renderInspector(deduction.note);
}

function renderHud() {
  const viewer = getViewer();
  const isDeploy = state.phase === 'deploy';
  const isOver = state.phase === 'gameover';

  el.deployBar.classList.toggle('hidden', !isDeploy);
  el.actionPills.classList.toggle('hidden', isDeploy || isOver);

  if (isDeploy) {
    const pName = PLAYER_META[state.deployPlayer].name;
    el.phaseBadge.textContent = `РАССТАНОВКА • ${pName}`;
    el.phaseBadge.className = `phase-badge ${state.deployPlayer}`;
    el.roundLabel.textContent = state.mode === 'hotseat' ? 'Скрытая фаза' : 'Подготовка флота';
  } else if (isOver) {
    el.phaseBadge.textContent = `ПОБЕДА: ${PLAYER_META[state.winner].short}`;
    el.phaseBadge.className = 'phase-badge gold';
    el.roundLabel.textContent = `Раунд ${state.round}`;
  } else {
    const curMeta = PLAYER_META[state.currentPlayer];
    el.phaseBadge.textContent =
      state.mode === 'ai' && state.currentPlayer === PLAYERS.RED
        ? `ХОД ИИ • ${curMeta.short}`
        : `ВАШ ХОД • ${curMeta.name}`;
    el.phaseBadge.className = `phase-badge ${state.currentPlayer}`;
    el.roundLabel.textContent = `Раунд ${state.round}`;
  }

  // Action pills
  const movedUsed = state.turnActions.movedShipId !== null;
  const firedUsed = state.turnActions.firedShipId !== null;

  el.pillMove.className = `action-pill ${movedUsed ? 'used' : actionMode === 'move' ? 'active-move' : ''}`;
  el.pillMove.disabled = movedUsed || !isHumanInputAllowed();
  el.pillMoveState.textContent = movedUsed ? 'выполнен' : 'готов';

  el.pillFire.className = `action-pill ${firedUsed ? 'used' : actionMode === 'fire' ? 'active-fire' : ''}`;
  el.pillFire.disabled = firedUsed || !isHumanInputAllowed();
  el.pillFireState.textContent = firedUsed ? 'выполнен' : 'готов';

  el.btnEndTurn.disabled = !isHumanInputAllowed() || !canEndTurnEarly(state);

  // Flagship Danger Banner
  const danger = state.phase === 'battle' && isFlagshipInDanger(state, viewer);
  el.flagshipAlert.classList.toggle('hidden', !danger);

  // AI Thinking indicator
  el.aiThinkingBadge.classList.toggle('hidden', !aiBusy);

  // Mine counter for viewer
  const myMines = state.mines.filter((m) => m.owner === viewer).length;
  el.mineCounter.textContent = `Ваши мины: ${myMines}/${MAX_MINES_PER_PLAYER}`;

  // Mode buttons sync
  el.btnModeAi.classList.toggle('active', state.mode === 'ai');
  el.btnModeHotseat.classList.toggle('active', state.mode === 'hotseat');
  el.selectDifficulty.classList.toggle('hidden', state.mode !== 'ai');
  el.selectDifficulty.value = state.difficulty;
}

function renderInspector(deductionNote = null) {
  const viewer = getViewer();
  let ship = selectedShipId ? getShipById(state, selectedShipId) : null;

  // If hovering a visible ship and nothing selected, preview it
  if (!ship && hoverCell) {
    const hovered = getShipAt(state, hoverCell.r, hoverCell.c);
    const vis = state.phase === 'gameover' ? null : getVisionSet(state, viewer);
    if (hovered && (state.phase === 'gameover' || hovered.owner === viewer || (vis && vis.has(`${hovered.r},${hovered.c}`)))) {
      ship = hovered;
    }
  }

  if (deductionNote && (!ship || ship.owner !== viewer)) {
    el.intelModeHint.textContent = 'ДЕДУКЦИЯ СОНАРА';
    el.inspectorBody.innerHTML = `<div class="spec-row" style="border-color:rgba(245,158,11,0.45); color:#fef3c7;">${deductionNote}</div>`;
    return;
  }

  if (!ship || !ship.alive) {
    el.intelModeHint.textContent = state.phase === 'deploy' ? 'РАССТАНОВКА' : 'ВЫБЕРИТЕ КОРАБЛЬ';
    el.inspectorBody.innerHTML = `
      <div class="inspector-empty">
        ${
          state.phase === 'deploy'
            ? 'Нажмите на любой свой корабль, чтобы изучить его вооружение и переставить на другую позицию в вашей зоне.'
            : 'Нажмите на ваш корабль, чтобы выбрать <strong>Манёвр</strong> (шахматный ход) или <strong>Залп</strong> (морская артиллерия).<br><br>Наведите курсор на сонарные метки 📡, вспышки 🔥 или торпеды ♘!, чтобы подсветить зону дедукции!'
        }
      </div>
    `;
    return;
  }

  const def = SHIP_TYPES[ship.type];
  const isOwn = ship.owner === viewer;
  el.intelModeHint.textContent = isOwn
    ? state.phase === 'deploy'
      ? 'ВЫБРАН ДЛЯ ПЕРЕСТАНОВКИ'
      : actionMode === 'move'
        ? 'РЕЖИМ: МАНЁВР'
        : 'РЕЖИМ: ЗАЛП'
    : 'ОБНАРУЖЕННЫЙ ВРАГ';

  let hpBar = '<div class="hp-bar-inline">';
  const hpClass = ship.hp === ship.maxHp ? '' : ship.hp === 1 ? 'crit' : 'warn';
  for (let i = 0; i < ship.maxHp; i++) {
    hpBar += `<span class="hp-seg ${i < ship.hp ? `on ${hpClass}` : ''}"></span>`;
  }
  hpBar += '</div>';

  el.inspectorBody.innerHTML = `
    <div class="inspector-head">
      <div class="inspector-icon">${getShipSvg(ship.type, ship.owner)}</div>
      <div class="inspector-title">
        <h3>${def.chessSymbol} ${def.name} <span class="mini-tag">(${def.chess})</span></h3>
        <div class="inspector-sub">Позиция: <strong>${coordToLabel(ship.r, ship.c)}</strong> • Палубы: <strong>${ship.hp}/${ship.maxHp}</strong></div>
        ${hpBar}
      </div>
    </div>
    <div class="spec-rows">
      <div class="spec-row"><strong>⚓ Манёвр:</strong> ${def.moveDesc}</div>
      <div class="spec-row"><strong>💥 Залп:</strong> ${def.fireDesc}</div>
      <div class="spec-row"><strong>✦ Особенность:</strong> ${def.special}</div>
      ${deductionNote ? `<div class="spec-row" style="border-color:rgba(245,158,11,0.4);">${deductionNote}</div>` : ''}
    </div>
  `;
}

function renderRosters() {
  const renderSide = (owner, container, countEl) => {
    const ships = state.ships.filter((s) => s.owner === owner);
    const alive = ships.filter((s) => s.alive);
    countEl.textContent = `${alive.length}/${ships.length}`;

    // Sort flagship first, then by value descending
    const sorted = [...ships].sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      return SHIP_TYPES[b.type].value - SHIP_TYPES[a.type].value;
    });

    container.innerHTML = sorted
      .map((s) => {
        const def = SHIP_TYPES[s.type];
        const showHp = s.owner === getViewer() || state.phase === 'gameover' || s.spottedUntilMove[getViewer()];
        const hpTxt = s.alive && showHp ? ` ${s.hp}/${s.maxHp}` : '';
        return `<span class="roster-chip ${s.type === 'flagship' ? 'flagship' : ''} ${s.alive ? '' : 'sunk'}" title="${def.name}">${def.chessSymbol}${hpTxt}</span>`;
      })
      .join('');
  };

  renderSide(PLAYERS.BLUE, el.blueRoster, el.blueCount);
  renderSide(PLAYERS.RED, el.redRoster, el.redCount);
}

function renderLog() {
  const viewer = getViewer();
  const visibleEntries = state.log.filter(
    (item) => state.phase === 'gameover' || item.viewer === 'all' || item.viewer === viewer
  );
  el.combatLog.innerHTML = visibleEntries
    .slice(0, 35)
    .map(
      (item) =>
        `<div class="log-entry ${item.kind}"><span class="log-round">[Р${item.round}]</span>${item.text}</div>`
    )
    .join('');
}

function renderAll() {
  renderHud();
  renderBoard();
  renderRosters();
  renderLog();
}

// Show privacy curtain between Hotseat turns
function showCurtain(title, desc, onReady) {
  curtainPending = true;
  el.curtainTitle.textContent = title;
  el.curtainDesc.textContent = desc;
  el.curtainModal.classList.remove('hidden');

  const handler = () => {
    el.btnCurtainReady.removeEventListener('click', handler);
    el.curtainModal.classList.add('hidden');
    curtainPending = false;
    if (onReady) onReady();
    renderAll();
  };
  el.btnCurtainReady.addEventListener('click', handler);
}

function openPromotionModal(owner) {
  el.promoChoices.innerHTML = PROMOTION_CHOICES.map((type) => {
    const def = SHIP_TYPES[type];
    return `
      <button class="promo-btn" data-promo="${type}" type="button">
        ${getShipSvg(type, owner)}
        <span>${def.chessSymbol} ${def.name}</span>
        <small>${def.maxHp} пал. • ${def.chess}</small>
      </button>
    `;
  }).join('');
  el.promoModal.classList.remove('hidden');
}

function openGameoverModal() {
  const w = state.winner;
  const isAi = state.mode === 'ai';
  const humanWon = isAi ? w === PLAYERS.BLUE : true;

  el.gameoverIcon.textContent = humanWon ? '🏆' : '⚓';
  el.gameoverTitle.textContent = isAi
    ? humanWon
      ? 'ПОБЕДА СЕВЕРНОГО ФЛОТА!'
      : 'ПОРАЖЕНИЕ'
    : `ПОБЕДА: ${PLAYER_META[w].name.toUpperCase()}!`;
  el.gameoverReason.textContent = state.winReason;

  const bs = state.stats.blue;
  const rs = state.stats.red;
  const bAcc = bs.shots ? Math.round((bs.hits / bs.shots) * 100) : 0;
  const rAcc = rs.shots ? Math.round((rs.hits / rs.shots) * 100) : 0;

  el.gameoverStats.innerHTML = `
    <div class="stat-box"><div class="stat-val">${state.round}</div><div class="stat-lbl">Раундов в бою</div></div>
    <div class="stat-box"><div class="stat-val">${bs.sunk} : ${rs.sunk}</div><div class="stat-lbl">Потоплено (Синие : Красные)</div></div>
    <div class="stat-box"><div class="stat-val">${bAcc}% / ${rAcc}%</div><div class="stat-lbl">Точность залпов</div></div>
    <div class="stat-box"><div class="stat-val">${bs.rams + rs.rams} / ${bs.minesHit + rs.minesHit}</div><div class="stat-lbl">Таранов / Подрывов на минах</div></div>
  `;

  el.gameoverModal.classList.remove('hidden');
}

function advanceTurn() {
  clearTimers();
  selectedShipId = null;
  hoverCell = null;
  actionMode = 'move';
  endTurn(state);

  if (state.mode === 'hotseat') {
    const nextMeta = PLAYER_META[state.currentPlayer];
    renderAll();
    showCurtain(
      `Ход: ${nextMeta.name}`,
      `Передайте экран командиру эскадры «${nextMeta.name}». Нажмите кнопку, когда будете готовы.`,
      () => {}
    );
    return;
  }

  renderAll();
  if (state.mode === 'ai' && state.currentPlayer === PLAYERS.RED && state.phase === 'battle') {
    runAiTurn();
  }
}

function checkAfterPlayerAction() {
  if (state.phase === 'gameover') {
    renderAll();
    turnTimer = setTimeout(openGameoverModal, 750);
    return;
  }
  if (state.phase === 'promotion') {
    sound.playPromote();
    renderAll();
    openPromotionModal(state.pendingPromotion.owner);
    return;
  }

  // Auto-switch action mode to remaining available action
  if (state.turnActions.movedShipId !== null && state.turnActions.firedShipId === null) {
    actionMode = 'fire';
  } else if (state.turnActions.firedShipId !== null && state.turnActions.movedShipId === null) {
    actionMode = 'move';
  }
  selectedShipId = null;
  renderAll();

  if (!hasAnyActionLeft(state)) {
    turnTimer = setTimeout(() => {
      if (state.phase === 'battle' && !hasAnyActionLeft(state)) {
        advanceTurn();
      }
    }, 460);
  }
}

function runAiTurn() {
  if (aiBusy || state.phase !== 'battle' || state.currentPlayer !== PLAYERS.RED) return;
  aiBusy = true;
  renderHud();

  const executeStep = (stepNum) => {
    if (state.phase !== 'battle' || state.currentPlayer !== PLAYERS.RED) {
      aiBusy = false;
      renderAll();
      return;
    }

    const action = chooseNextAiAction(state, PLAYERS.RED);
    if (!action || action.kind === 'end_turn') {
      aiBusy = false;
      advanceTurn();
      return;
    }

    let res = { ok: false, events: [] };
    if (action.kind === 'move') {
      res = performMove(state, action.shipId, action.r, action.c);
    } else if (action.kind === 'fire') {
      res = performFire(state, action.shipId, action.r, action.c);
    }

    if (res.ok) {
      playActionEvents(res.events, PLAYERS.BLUE);
    }

    if (state.phase === 'promotion' && state.pendingPromotion?.owner === PLAYERS.RED) {
      const choice = chooseAiPromotion(state, PLAYERS.RED);
      applyPromotion(state, choice);
      sound.playPromote();
    }

    renderAll();

    if (state.phase === 'gameover') {
      aiBusy = false;
      renderAll();
      turnTimer = setTimeout(openGameoverModal, 820);
      return;
    }

    if (stepNum < 2 && hasAnyActionLeft(state)) {
      turnTimer = setTimeout(() => executeStep(stepNum + 1), 760);
    } else {
      turnTimer = setTimeout(() => {
        aiBusy = false;
        advanceTurn();
      }, 500);
    }
  };

  turnTimer = setTimeout(() => executeStep(1), 560);
}

// BOARD CLICK HANDLING
function handleCellClick(r, c) {
  if (!isHumanInputAllowed()) return;
  const viewer = getViewer();

  // DEPLOYMENT PHASE
  if (state.phase === 'deploy') {
    const clickedOwn = getShipAt(state, r, c, viewer);
    if (!selectedShipId) {
      if (clickedOwn) {
        selectedShipId = clickedOwn.id;
        sound.playSelect();
        renderAll();
      }
      return;
    }

    if (clickedOwn && clickedOwn.id === selectedShipId) {
      selectedShipId = null;
      renderAll();
      return;
    }

    if (moveDeployShip(state, viewer, selectedShipId, r, c)) {
      sound.playMove();
      selectedShipId = null;
      renderAll();
    } else if (clickedOwn) {
      selectedShipId = clickedOwn.id;
      sound.playSelect();
      renderAll();
    }
    return;
  }

  // BATTLE PHASE
  if (state.phase !== 'battle') return;

  const selectedShip = selectedShipId ? getShipById(state, selectedShipId) : null;

  // 1. If a friendly ship is selected and user clicks a valid Move or Fire target -> EXECUTE!
  if (selectedShip && selectedShip.owner === viewer) {
    if (actionMode === 'move' && canShipMove(state, selectedShip)) {
      const legalMoves = getLegalMoves(state, selectedShip.id);
      if (legalMoves.some((m) => m.r === r && m.c === c)) {
        const res = performMove(state, selectedShip.id, r, c);
        if (res.ok) {
          playActionEvents(res.events, viewer);
          checkAfterPlayerAction();
        }
        return;
      }
    } else if (actionMode === 'fire' && canShipFire(state, selectedShip)) {
      const legalFire = getLegalFireTargets(state, selectedShip.id);
      if (legalFire.some((t) => t.r === r && t.c === c)) {
        const res = performFire(state, selectedShip.id, r, c);
        if (res.ok) {
          playActionEvents(res.events, viewer);
          checkAfterPlayerAction();
        }
        return;
      }
    }
  }

  // 2. Otherwise check if clicking a friendly ship to select it
  const clickedOwn = getShipAt(state, r, c, viewer);
  if (clickedOwn) {
    if (clickedOwn.id === selectedShipId) {
      // Clicking the already-selected ship toggles Move <-> Fire if both are available!
      const canM = canShipMove(state, clickedOwn);
      const canF = canShipFire(state, clickedOwn);
      if (canM && canF) {
        actionMode = actionMode === 'move' ? 'fire' : 'move';
        sound.playSelect();
      } else {
        selectedShipId = null;
      }
      renderAll();
      return;
    }

    selectedShipId = clickedOwn.id;
    const canM = canShipMove(state, clickedOwn);
    const canF = canShipFire(state, clickedOwn);
    if (actionMode === 'move' && !canM && canF) actionMode = 'fire';
    else if (actionMode === 'fire' && !canF && canM) actionMode = 'move';
    sound.playSelect();
    renderAll();
    return;
  }

  // 3. Clicked empty/untargeted cell -> deselect
  if (selectedShipId) {
    selectedShipId = null;
    renderAll();
  }
}

function toggleActionMode(preferred = null) {
  if (!isHumanInputAllowed() || state.phase !== 'battle') return;
  const next = preferred || (actionMode === 'move' ? 'fire' : 'move');
  if (next === 'move' && state.turnActions.movedShipId !== null) return;
  if (next === 'fire' && state.turnActions.firedShipId !== null) return;

  actionMode = next;
  sound.playSelect();

  // If selected ship can't perform the newly chosen mode, deselect it cleanly
  if (selectedShipId) {
    const s = getShipById(state, selectedShipId);
    if (s && ((actionMode === 'move' && !canShipMove(state, s)) || (actionMode === 'fire' && !canShipFire(state, s)))) {
      selectedShipId = null;
    }
  }
  renderAll();
}

function startNewGame({ mode = state.mode, difficulty = state.difficulty } = {}) {
  clearTimers();
  aiBusy = false;
  curtainPending = false;
  selectedShipId = null;
  hoverCell = null;
  actionMode = 'move';
  el.gameoverModal.classList.add('hidden');
  el.promoModal.classList.add('hidden');
  el.curtainModal.classList.add('hidden');
  state = createGameState({ mode, difficulty });
  renderAll();
}

function populateRulesCodex() {
  const order = ['flagship', 'carrier', 'battleship', 'cruiser', 'submarine', 'destroyer'];
  const counts = { flagship: 1, carrier: 1, battleship: 2, cruiser: 2, submarine: 2, destroyer: 2 };
  el.fleetCodexGrid.innerHTML = order
    .map((type) => {
      const d = SHIP_TYPES[type];
      return `
        <div class="codex-item">
          <div class="codex-icon">${getShipSvg(type, PLAYERS.BLUE)}</div>
          <div class="codex-text">
            <h4>${d.chessSymbol} ${d.name} ×${counts[type]} <span class="mini-tag">(${d.chess} • ${d.maxHp} пал.)</span></h4>
            <p><strong>Ход:</strong> ${d.moveDesc}<br><strong>Залп:</strong> ${d.fireDesc}</p>
          </div>
        </div>
      `;
    })
    .join('');
}

// EVENT LISTENERS
el.boardGrid.addEventListener('click', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell) return;
  handleCellClick(Number(cell.dataset.r), Number(cell.dataset.c));
});

el.boardGrid.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  toggleActionMode();
});

el.boardGrid.addEventListener('mousemove', (e) => {
  const cell = e.target.closest('.cell');
  if (!cell) return;
  const r = Number(cell.dataset.r);
  const c = Number(cell.dataset.c);
  if (!hoverCell || hoverCell.r !== r || hoverCell.c !== c) {
    hoverCell = { r, c };
    renderBoard();
  }
});

el.boardGrid.addEventListener('mouseleave', () => {
  if (hoverCell) {
    hoverCell = null;
    renderBoard();
  }
});

el.pillMove.addEventListener('click', () => toggleActionMode('move'));
el.pillFire.addEventListener('click', () => toggleActionMode('fire'));

el.btnEndTurn.addEventListener('click', () => {
  if (!isHumanInputAllowed() || !canEndTurnEarly(state)) return;
  sound.playSelect();
  advanceTurn();
});

document.querySelectorAll('.preset-btn[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (state.phase !== 'deploy') return;
    applyPreset(state, state.deployPlayer, btn.dataset.preset);
    selectedShipId = null;
    sound.playMove();
    renderAll();
  });
});

el.btnRandomize.addEventListener('click', () => {
  if (state.phase !== 'deploy') return;
  randomizeDeployment(state, state.deployPlayer);
  selectedShipId = null;
  sound.playMove();
  renderAll();
});

el.btnStartBattle.addEventListener('click', () => {
  if (state.phase !== 'deploy') return;
  selectedShipId = null;
  sound.playSelect();
  const res = confirmDeployment(state);
  if (res.next === 'pass_deploy_red') {
    renderAll();
    showCurtain(
      'Расстановка: Багровая эскадра',
      'Северный флот скрыт! Передайте экран командиру Багровой эскадры для расстановки кораблей.',
      () => {}
    );
  } else if (res.next === 'pass_battle_blue') {
    renderAll();
    showCurtain(
      'Флоты готовы! Ход Северного флота',
      'Передайте экран командиру Северного флота. Битва начинается!',
      () => {}
    );
  } else {
    renderAll();
  }
});

el.promoChoices.addEventListener('click', (e) => {
  const btn = e.target.closest('.promo-btn');
  if (!btn || state.phase !== 'promotion') return;
  const newType = btn.dataset.promo;
  if (applyPromotion(state, newType)) {
    el.promoModal.classList.add('hidden');
    sound.playPromote();
    checkAfterPlayerAction();
  }
});

el.btnModeAi.addEventListener('click', () => {
  if (state.mode === 'ai') return;
  startNewGame({ mode: 'ai', difficulty: el.selectDifficulty.value });
});

el.btnModeHotseat.addEventListener('click', () => {
  if (state.mode === 'hotseat') return;
  startNewGame({ mode: 'hotseat', difficulty: state.difficulty });
});

el.selectDifficulty.addEventListener('change', () => {
  state.difficulty = el.selectDifficulty.value;
});

el.btnNewGame.addEventListener('click', () => startNewGame());
el.btnPlayAgain.addEventListener('click', () => startNewGame());
el.btnInspectBoard.addEventListener('click', () => {
  el.gameoverModal.classList.add('hidden');
  renderAll();
});

el.btnRules.addEventListener('click', () => el.rulesModal.classList.remove('hidden'));
el.btnCloseRules.addEventListener('click', () => el.rulesModal.classList.add('hidden'));
el.btnRulesOk.addEventListener('click', () => el.rulesModal.classList.add('hidden'));
el.rulesModal.addEventListener('click', (e) => {
  if (e.target === el.rulesModal) el.rulesModal.classList.add('hidden');
});

el.btnMute.addEventListener('click', () => {
  const muted = sound.toggleMute();
  el.btnMute.textContent = muted ? '🔇' : '🔊';
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!el.rulesModal.classList.contains('hidden')) {
      el.rulesModal.classList.add('hidden');
      return;
    }
    if (selectedShipId) {
      selectedShipId = null;
      renderAll();
    }
  } else if (e.key === ' ' || e.key === 'Tab') {
    if (state.phase === 'battle' && isHumanInputAllowed()) {
      e.preventDefault();
      toggleActionMode();
    }
  } else if (e.key === 'Enter') {
    if (state.phase === 'deploy' && !curtainPending) {
      el.btnStartBattle.click();
    } else if (state.phase === 'battle' && isHumanInputAllowed() && canEndTurnEarly(state)) {
      el.btnEndTurn.click();
    }
  } else if ((e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') && state.phase === 'deploy') {
    el.btnRandomize.click();
  }
});

window.addEventListener('resize', () => fx.resize());

// Initialize UI
populateRulesCodex();
renderAll();
fx.resize();
