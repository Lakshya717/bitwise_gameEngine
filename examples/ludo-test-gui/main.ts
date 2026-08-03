import {
  GameRuntime,
  MathRandomProvider,
  type GameSnapshot,
  type Observation,
} from '../../src/framework/index.js';
import {
  EXIT_INDEX,
  LUDO_ACTION,
  LUDO_COLORS,
  LudoEngine,
  START_INDEX,
  STAR_INDICES,
  TRACK_LENGTH,
  type LudoColor,
} from '../../src/games/ludo/index.js';

const COLOR_ROW: Record<LudoColor, number> = {
  red: 0,
  green: 1,
  yellow: 2,
  blue: 3,
};

const runtime = new GameRuntime({
  engine: new LudoEngine({ random: new MathRandomProvider() }),
  gameId: 'temp-gui',
});

const controls = document.getElementById('controls')!;
const gridEl = document.getElementById('grid')!;
const yardsEl = document.getElementById('yards')!;
const homesEl = document.getElementById('homes')!;
const logEl = document.getElementById('log')!;

function log(msg: string): void {
  const line = document.createElement('div');
  line.textContent = `${new Date().toLocaleTimeString()}  ${msg}`;
  logEl.prepend(line);
}

function buildEmptyGrid(): void {
  gridEl.innerHTML = '';
  for (let row = 0; row < 4; row++) {
    const rowEl = document.createElement('div');
    rowEl.className = 'row';
    rowEl.dataset['row'] = String(row);
    for (let col = 0; col < TRACK_LENGTH; col++) {
      const cell = document.createElement('div');
      cell.className = 'cell';
      cell.dataset['col'] = String(col);
      cell.title = `row ${row}, col ${col}`;

      const color = LUDO_COLORS[row]!;
      if (EXIT_INDEX[color] === col) {
        cell.classList.add('special', 'exit');
      } else if (START_INDEX.red === col) {
        cell.classList.add('special', 'start-red');
      } else if (START_INDEX.green === col) {
        cell.classList.add('special', 'start-green');
      } else if (START_INDEX.yellow === col) {
        cell.classList.add('special', 'start-yellow');
      } else if (START_INDEX.blue === col) {
        cell.classList.add('special', 'start-blue');
      } else if (STAR_INDICES.includes(col)) {
        cell.classList.add('special', 'star');
      }

      rowEl.appendChild(cell);
    }
    gridEl.appendChild(rowEl);
  }
}

type TokenView = {
  id: string;
  color: string;
  position:
    | { kind: 'yard' }
    | { kind: 'track'; index: number }
    | { kind: 'home'; step: number }
    | { kind: 'finished' };
};

type LegalMove = { tokenId: string };

function render(snap: GameSnapshot): void {
  const tokens = (snap.game['tokens'] ?? []) as TokenView[];
  const legal = new Set(
    ((snap.game['legalMoves'] ?? []) as LegalMove[]).map((m) => m.tokenId),
  );

  // Clear token dots
  gridEl.querySelectorAll('.token-dot').forEach((n) => n.remove());

  for (const token of tokens) {
    if (token.position.kind !== 'track') continue;
    const row = COLOR_ROW[token.color as LudoColor];
    const rowEl = gridEl.children[row] as HTMLElement | undefined;
    const cell = rowEl?.children[token.position.index] as HTMLElement | undefined;
    if (!cell) continue;
    const dot = document.createElement('div');
    dot.className = `token-dot ${token.color}`;
    if (legal.has(token.id)) {
      dot.classList.add('legal');
      dot.title = `Move ${token.id}`;
      dot.addEventListener('click', () => moveToken(token.id));
    }
    cell.appendChild(dot);
  }

  yardsEl.innerHTML = '<h3>Yards</h3>';
  homesEl.innerHTML = '<h3>Home stretches</h3>';

  for (const color of LUDO_COLORS) {
    const yardTokens = tokens.filter(
      (t) => t.color === color && t.position.kind === 'yard',
    );
    const homeTokens = tokens.filter(
      (t) =>
        t.color === color &&
        (t.position.kind === 'home' || t.position.kind === 'finished'),
    );

    const yBlock = document.createElement('div');
    yBlock.className = 'yard-block';
    yBlock.innerHTML = `<strong>${color}</strong> `;
    for (const t of yardTokens) {
      yBlock.appendChild(chip(t, legal.has(t.id)));
    }
    if (yardTokens.length === 0) {
      yBlock.append('—');
    }
    yardsEl.appendChild(yBlock);

    const hBlock = document.createElement('div');
    hBlock.className = 'home-block';
    hBlock.innerHTML = `<strong>${color}</strong> `;
    for (const t of homeTokens) {
      const label =
        t.position.kind === 'finished'
          ? `${t.id} ✓`
          : `${t.id} @${(t.position as { step: number }).step}`;
      hBlock.appendChild(chip(t, legal.has(t.id), label));
    }
    if (homeTokens.length === 0) {
      hBlock.append('—');
    }
    homesEl.appendChild(hBlock);
  }

  renderControls(snap);
}

function chip(token: TokenView, isLegal: boolean, label?: string): HTMLElement {
  const el = document.createElement('span');
  el.className = 'token-chip' + (isLegal ? ' legal' : '');
  el.innerHTML = `<span class="swatch" style="background:var(--${token.color})"></span>${label ?? token.id}`;
  if (isLegal) {
    el.addEventListener('click', () => moveToken(token.id));
  }
  return el;
}

function renderControls(snap: GameSnapshot): void {
  const diceFace = snap.game['diceFace'] as number | null;
  controls.innerHTML = '';

  const stats = document.createElement('div');
  stats.className = 'stat';
  stats.innerHTML = `
    <div>Focus: <strong>${snap.focusPlayerId}</strong></div>
    <div>Phase: <strong>${snap.phaseId}</strong></div>
    <div>Turn #: <strong>${snap.turnIndex}</strong></div>
    <div>Dice: <strong>${diceFace ?? '—'}</strong></div>
    <div>Seq: <strong>${snap.lastSequence}</strong></div>
    <div>Terminal: <strong>${snap.terminal}</strong></div>
    <div>Winners: <strong>${snap.winners.join(', ') || '—'}</strong></div>
  `;
  controls.appendChild(stats);

  if (!runtime.isStarted()) {
    const startBtn = document.createElement('button');
    startBtn.className = 'primary';
    startBtn.textContent = 'Start game';
    startBtn.addEventListener('click', () => {
      const snap = runtime.start();
      log('Game started');
      render(snap);
    });
    controls.appendChild(startBtn);
    return;
  }

  const rollBtn = document.createElement('button');
  rollBtn.className = 'primary';
  rollBtn.textContent = 'Roll dice';
  rollBtn.disabled = snap.phaseId !== 'roll' || snap.terminal;
  rollBtn.addEventListener('click', () => {
    const result = runtime.submitAction({ type: LUDO_ACTION.rollDice });
    if (!result.ok) {
      log(`Roll rejected: ${result.error}`);
      return;
    }
    log(`Rolled ${String(result.value.game['diceFace'])}`);
    render(result.value);
  });
  controls.appendChild(rollBtn);

  const legal = (snap.game['legalMoves'] ?? []) as LegalMove[];
  if (snap.phaseId === 'move' && legal.length > 0) {
    const hint = document.createElement('div');
    hint.className = 'stat';
    hint.textContent = 'Click a highlighted token to move.';
    controls.appendChild(hint);
  }

  const reloadBtn = document.createElement('button');
  reloadBtn.textContent = 'Reload page (new game)';
  reloadBtn.addEventListener('click', () => location.reload());
  controls.appendChild(reloadBtn);
}

function moveToken(tokenId: string): void {
  const result = runtime.submitAction({
    type: LUDO_ACTION.moveToken,
    payload: { tokenId },
  });
  if (!result.ok) {
    log(`Move rejected: ${result.error}`);
    return;
  }
  log(`Moved ${tokenId}`);
  render(result.value);
}

runtime.subscribe((obs: Observation) => {
  if (obs.appendedEvents.length > 0) {
    for (const e of obs.appendedEvents) {
      if (e.type.startsWith('ludo.')) {
        log(`event ${e.type} #${e.sequence}`);
      }
    }
  }
});

buildEmptyGrid();
renderControls({
  schemaVersion: 1,
  gameId: 'temp-gui',
  gameType: 'ludo.classic',
  focusPlayerId: 'red',
  phaseId: 'roll',
  turnIndex: 0,
  lastSequence: -1,
  terminal: false,
  winners: [],
  players: [],
  eliminatedPlayerIds: [],
  disconnectHolds: [],
  game: { tokens: [], legalMoves: [], diceFace: null },
});
log('Ready — press Start game');
