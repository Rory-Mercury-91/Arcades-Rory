function mineTotal(boardSize) {
  if (boardSize <= 9) return 10;
  if (boardSize === 12) return 22;
  return 40;
}

function neighbors(boardSize, index) {
  const row = Math.floor(index / boardSize);
  const col = index % boardSize;
  const list = [];
  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (!dr && !dc) continue;
      const nextRow = row + dr;
      const nextCol = col + dc;
      if (nextRow >= 0 && nextCol >= 0 && nextRow < boardSize && nextCol < boardSize) list.push(nextRow * boardSize + nextCol);
    }
  }
  return list;
}

function placeMines(boardSize, safeIndex) {
  const bag = [];
  for (let index = 0; index < boardSize * boardSize; index += 1) {
    if (index !== safeIndex) bag.push(index);
  }
  for (let index = bag.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    const cell = bag[index];
    bag[index] = bag[swap];
    bag[swap] = cell;
  }
  return new Set(bag.slice(0, mineTotal(boardSize)));
}

function openCell(state, index) {
  if (state.revealed.has(index) || state.flags.has(index)) return "repeat";
  if (!state.mines) state.mines = placeMines(state.size, index);
  if (state.mines.has(index)) {
    state.revealed.set(index, -1);
    return "mine";
  }
  const queue = [index];
  while (queue.length) {
    const current = queue.pop();
    if (state.revealed.has(current) || state.mines.has(current) || state.flags.has(current)) continue;
    const near = neighbors(state.size, current);
    const count = near.filter((id) => state.mines.has(id)).length;
    state.revealed.set(current, count);
    if (count === 0) {
      near.forEach((id) => {
        if (!state.revealed.has(id) && !state.flags.has(id)) queue.push(id);
      });
    }
  }
  return "safe";
}

function cleared(state) {
  let safe = 0;
  state.revealed.forEach((value) => { if (value >= 0) safe += 1; });
  return safe >= state.size * state.size - mineTotal(state.size);
}

function botIndex(state) {
  const safe = [];
  const danger = new Set();
  state.revealed.forEach((value, index) => {
    if (value < 0) return;
    const near = neighbors(state.size, index);
    const hidden = near.filter((id) => !state.revealed.has(id) && !state.flags.has(id));
    const bombs = near.filter((id) => state.revealed.get(id) === -1).length;
    if (hidden.length && value === bombs) safe.push(...hidden);
    if (hidden.length && value - bombs === hidden.length) hidden.forEach((id) => danger.add(id));
  });
  const open = [...new Set(safe)].filter((id) => !state.revealed.has(id) && !state.flags.has(id));
  if (open.length) return open[0];
  const pool = [];
  for (let index = 0; index < state.size * state.size; index += 1) {
    if (!state.revealed.has(index) && !state.flags.has(index) && !danger.has(index)) pool.push(index);
  }
  if (!pool.length) {
    for (let index = 0; index < state.size * state.size; index += 1) {
      if (!state.revealed.has(index) && !state.flags.has(index)) pool.push(index);
    }
  }
  if (!pool.length) return null;
  return pool[Math.floor(Math.random() * pool.length)];
}

let size = 9;
let players = 2;
let bots = 0;
let botTimer = 0;
let tool = "open";
let local = null;
let remote = null;
let net = null;
const grid = document.getElementById("grid");
const status = document.getElementById("status");

function minesSettings() {
  const online = Boolean(remote);
  const boardSize = local ? local.size : (online && remote.config ? Number(remote.config.size) || size : size);
  const botCount = local && local.bots ? Object.keys(local.bots).length : bots;
  const mode = local
    ? (local.mode === "bot" ? "Contre l'ordinateur" : local.names.length + " joueurs" + (botCount ? " · " + botCount + " ordinateur" + (botCount > 1 ? "s" : "") : ""))
    : (online ? "En ligne" : "Pas encore lancée");
  return [
    ["Grille", boardSize + " × " + boardSize, mineTotal(boardSize) + " mines, placées au hasard au premier coup."],
    ["Partie", mode, "Contre l'ordinateur, ou de 2 à 4 places, avec des ordinateurs en plus. Une mine élimine. Le dernier restant gagne."],
    ["Table", online ? "En ligne · " + remote.code : "Sur ce téléphone", "Sur ce téléphone : sans connexion. En ligne : les autres rejoignent avec le code, puis tu lances."]
  ];
}

function leaveTable() {
  window.clearTimeout(botTimer);
  match.release(net, remote);
  remote = null;
  local = null;
}

function isBotSeat(seat) {
  return Boolean(local && local.bots && local.bots[seat]);
}

function paintPlayers() {
  players = Math.max(2, Math.min(4, players));
  bots = Math.max(0, Math.min(4 - players, bots));
  document.getElementById("players-value").textContent = String(players);
  document.getElementById("online-players-value").textContent = String(players);
  const botNode = document.getElementById("bots-value");
  const hint = document.getElementById("bots-hint");
  if (botNode) botNode.textContent = String(bots);
  if (hint) {
    hint.textContent = bots
      ? players + " joueurs et " + bots + " ordinateur" + (bots > 1 ? "s" : "") + " · " + (players + bots) + " places."
      : "Pour étoffer une table à deux, ajoute 1 ordinateur.";
  }
}

function paintSize() {
  document.getElementById("size-note").textContent = size + " × " + size + ", " + mineTotal(size) + " mines.";
}

function paintNames(rival) {
  const box = document.getElementById("name-box");
  const who = rival == null ? match.rival : rival;
  const count = who === "bot" ? 1 : players;
  const previous = [...box.querySelectorAll("input")].map((input) => input.value);
  box.replaceChildren();
  for (let index = 1; index < count; index += 1) {
    const label = document.createElement("label");
    label.className = "field";
    label.append(document.createTextNode("Joueur " + (index + 1)));
    const input = document.createElement("input");
    input.maxLength = 24;
    input.autocomplete = "off";
    input.placeholder = "Joueur " + (index + 1);
    input.value = previous[index - 1] || "";
    label.append(input);
    box.append(label);
  }
}

const match = Arcade.mountMatch({
  title: "Démineur",
  game: "mines",
  board: "play",
  settings: minesSettings,
  rules() {
    return [
      ["Cases", "Le chiffre compte les mines autour. Une mine élimine le joueur."],
      ["Marquer", "Ouvrir découvre une case et passe le tour. Marquer pose une croix, sans passer le tour."],
      ["Manche", "À la fin, Nouvelle manche relance avec les mêmes joueurs. Les résultats restent dans Évolution, sur ce téléphone."]
    ];
  },
  guide: minesSteps,
  onReset() { leaveTable(); },
  onLeave() { leaveTable(); },
  onLocal() { startLocal(); },
  onOnline(name) {
    net.create(name, { bot: false, size, humans: players }).catch((error) => {
      document.getElementById("create-error").textContent = error.message;
    });
  },
  onStart() {
    net.act("start", {}).catch((error) => { document.getElementById("lobby-note").textContent = error.message; });
  },
  currentRemote() { return remote; },
  syncWhere(mode, rival) {
    document.getElementById("count-box").classList.toggle("hidden", rival === "bot");
    paintNames(rival);
  },
  optionsHtml: `<p class="lead">Taille de la grille</p>
    <div class="choice" id="sizes">
      <button type="button" data-size="8">8</button>
      <button type="button" data-size="9" class="is-on">9</button>
      <button type="button" data-size="12">12</button>
      <button type="button" data-size="16">16</button>
    </div>
    <p class="status" id="size-note">9 × 9, 10 mines.</p>`,
  localHtml: `<div class="choice" id="rival">
      <button type="button" data-rival="bot" class="is-on">Contre l'ordinateur</button>
      <button type="button" data-rival="multi">À plusieurs</button>
    </div>
    <div id="count-box" class="hidden">
      <p class="lead">Joueurs</p>
      <div class="stepper">
        <button type="button" id="players-less" aria-label="Retirer un joueur">−</button>
        <strong id="players-value">2</strong>
        <button type="button" id="players-more" aria-label="Ajouter un joueur">+</button>
      </div>
      <p class="lead">Ordinateurs</p>
      <div class="stepper">
        <button type="button" id="bots-less" aria-label="Retirer un ordinateur">−</button>
        <strong id="bots-value">0</strong>
        <button type="button" id="bots-more" aria-label="Ajouter un ordinateur">+</button>
      </div>
      <p class="hint" id="bots-hint">Pour étoffer une table à deux, ajoute 1 ordinateur.</p>
    </div>
    <div id="name-box" class="stack"></div>`,
  onlineHtml: `<p class="lead">Joueurs</p>
    <div class="stepper">
      <button type="button" id="online-players-less" aria-label="Retirer un joueur">−</button>
      <strong id="online-players-value">2</strong>
      <button type="button" id="online-players-more" aria-label="Ajouter un joueur">+</button>
    </div>
    <p class="lead">De 2 à 4. L'invitation s'affiche après la création. Tu lances quand tout le monde est là.</p>`
});

const shell = match.shell;
const show = match.show;

function cellFace(value, flagged, showMine) {
  if (value != null && value >= 0) return { cls: "mine open", label: value ? String(value) : "" };
  if (value === -1 || showMine) return { cls: "mine bomb", label: "×" };
  if (flagged) return { cls: "mine flag", label: "X" };
  return { cls: "mine", label: "" };
}

function paintGrid(boardSize, revealed, flags, mineList, over) {
  grid.style.gridTemplateColumns = `repeat(${boardSize}, 1fr)`;
  const flagSet = flags instanceof Set ? flags : new Set((flags || []).map(Number));
  const mineSet = mineList instanceof Set ? mineList : new Set((mineList || []).map(Number));
  let html = "";
  for (let index = 0; index < boardSize * boardSize; index += 1) {
    let value = null;
    if (revealed instanceof Map) value = revealed.has(index) ? revealed.get(index) : null;
    else if (revealed && Object.prototype.hasOwnProperty.call(revealed, String(index))) value = revealed[String(index)];
    const showMine = Boolean(over) && mineSet.has(index) && (value == null || value < 0);
    const face = cellFace(value, flagSet.has(index), showMine);
    html += `<button type="button" class="${face.cls}" data-i="${index}">${face.label}</button>`;
  }
  grid.innerHTML = html;
}

function localText() {
  if (local.over === "win") return (local.names[local.winner] || "Quelqu'un") + " gagne.";
  if (local.over === "empty") return "Plus aucun joueur.";
  if (local.over === "clear") return "Grille découverte.";
  const extra = isBotSeat(local.turn) ? " (ordinateur)" : "";
  return "Au tour de " + local.names[local.turn] + extra + ".";
}

function paintLocal() {
  const over = Boolean(local.over);
  paintGrid(local.size, local.revealed, local.flags, over && local.mines ? local.mines : [], over);
  status.textContent = localText();
  Arcade.announceOnce("mines", over, `<p>${Arcade.escapeHtml(localText())}</p>`);
  maybeGuide();
}

function nextAlive(state) {
  for (let step = 1; step <= state.names.length; step += 1) {
    const seat = (state.turn + step) % state.names.length;
    if (state.alive[seat]) return seat;
  }
  return state.turn;
}

function finishIfNeeded() {
  const alive = local.alive.map((on, seat) => (on ? seat : -1)).filter((seat) => seat >= 0);
  if (cleared(local)) {
    local.over = "clear";
    return;
  }
  if (alive.length === 1) {
    local.over = "win";
    local.winner = alive[0];
  } else if (alive.length === 0) local.over = "empty";
}

function toggleLocalFlag(index) {
  if (!local || local.over || local.revealed.has(index)) return;
  if (isBotSeat(local.turn)) return;
  if (local.flags.has(index)) local.flags.delete(index);
  else local.flags.add(index);
  paintLocal();
}

function applyMineOpen(index) {
  const result = openCell(local, index);
  if (result === "repeat") return false;
  if (result === "mine") {
    local.alive[local.turn] = false;
    finishIfNeeded();
    if (!local.over) local.turn = nextAlive(local);
  } else {
    finishIfNeeded();
    if (!local.over) local.turn = nextAlive(local);
  }
  return true;
}

function scheduleMineBot() {
  window.clearTimeout(botTimer);
  if (!local || local.over || !isBotSeat(local.turn)) return;
  botTimer = window.setTimeout(() => {
    const choice = botIndex(local);
    if (choice == null) {
      finishIfNeeded();
      if (!local.over) local.turn = nextAlive(local);
    } else applyMineOpen(choice);
    paintLocal();
    scheduleMineBot();
  }, 420);
}

function clickLocal(index) {
  if (!local || local.over || local.revealed.has(index)) return;
  if (isBotSeat(local.turn)) return;
  if (tool === "flag") {
    toggleLocalFlag(index);
    return;
  }
  if (!applyMineOpen(index)) return;
  paintLocal();
  scheduleMineBot();
}

function readNames() {
  return [...document.querySelectorAll("#name-box input")].map((input) => input.value.trim());
}

function startLocal() {
  Arcade.dismissEnd();
  window.clearTimeout(botTimer);
  remote = null;
  shell.setOnline(false);
  const typed = readNames();
  const versus = match.rival === "bot";
  const humanCount = versus ? 1 : players;
  const botCount = versus ? 1 : bots;
  const mine = Arcade.playerName() || (versus ? "Toi" : "Joueur 1");
  const names = [mine].concat(
    Array.from({ length: humanCount - 1 }, (_, index) => typed[index] || "Joueur " + (index + 2))
  );
  for (let index = 0; index < botCount; index += 1) {
    names.push(botCount === 1 ? "Ordi" : "Ordi " + (index + 1));
  }
  const botSeats = {};
  for (let seat = humanCount; seat < names.length; seat += 1) botSeats[seat] = true;
  local = {
    mode: versus ? "bot" : "multi",
    bots: botSeats,
    size,
    mines: null,
    revealed: new Map(),
    flags: new Set(),
    names,
    alive: names.map(() => true),
    turn: 0,
    over: "",
    winner: 0
  };
  show("play");
  paintLocal();
}

function minesSteps() {
  return [
    ...Arcade.gateTour((mode) => match.setWhere(mode), {
      title: "Démineur",
        text: "Choisis la taille de la grille. Seul contre l'ordinateur, ou chacun son tour, avec des ordinateurs en plus si tu veux.",
      target: () => document.getElementById("step-create")
    }, "En ligne, de 2 à 4 joueurs. L'invitation s'affiche après la création. Tu lances quand tout le monde est là."),
    Object.assign(Arcade.chromeStep(), { page: "play" }),
    {
      page: "play",
      title: "La grille",
      render: Arcade.pictured(
        "Touche une case pour la découvrir. Le chiffre compte les mines autour. Une mine élimine.",
        `<div class="coach-mine"><span>1</span><span>2</span><span class="is-bomb">*</span><span></span><span>1</span><span></span><span></span><span></span><span></span></div>`
      ),
      target: () => document.getElementById("grid")
    },
    {
      page: "play",
      title: "Marquer",
      render(copy) {
        copy.replaceChildren();
        const note = document.createElement("p");
        note.textContent = "Ouvrir découvre la case et passe le tour. Marquer pose une croix, sans passer le tour.";
        const pair = document.createElement("div");
        pair.className = "coach-pair";
        pair.innerHTML = `<div class="sample"><span class="coach-token">2</span><span>Ouverte</span></div><div class="sample"><span class="coach-token is-mark">X</span><span>Marquée</span></div>`;
        copy.append(note, pair);
      },
      target: () => document.getElementById("tool")
    },
    Arcade.lobbyStep()
  ];
}

function maybeGuide() {
  const playing = local ? !local.over : Boolean(remote && remote.phase === "play");
  Arcade.playGuide("mines-tutorial", minesSteps, playing);
}

function paintLobby(state) {
  const names = state.names || [];
  const cap = Number(state.config && state.config.humans) || 2;
  const boardSize = Number(state.config && state.config.size) || size;
  const ready = names.length >= cap;
  match.fillLobby(state, {
    role: "Grille " + boardSize + " × " + boardSize + ", " + mineTotal(boardSize) + " mines.",
    note: ready ? "Tout le monde est là." : "En attente : " + names.length + " / " + cap + ".",
    ready,
    host: state.you === 0
  });
}

function remoteText(state) {
  const names = state.names || [];
  const view = state.view || {};
  const eliminated = (view.eliminated || []).map(Number);
  if (state.phase === "done" && state.winner === -2) return "Plus aucun joueur.";
  if (state.phase === "done" && state.winner != null && state.winner >= 0) return (names[state.winner] || "Joueur") + " gagne.";
  if (state.phase === "done") return "Grille découverte.";
  const turn = "Au tour de " + (names[state.turn] || "?") + ".";
  if (eliminated.indexOf(state.you) >= 0) return "Tu es éliminé. " + turn;
  return turn;
}

function paintRemote(state) {
  const view = state.view || {};
  const over = state.phase === "done";
  paintGrid(view.size || 9, view.revealed || {}, view.flags || [], over ? view.mines || [] : [], over);
  status.textContent = remoteText(state);
}

net = Arcade.room("mines", (state) => {
  local = null;
  remote = state;
  shell.setOnline(true, state.code);
  if (state.phase === "lobby") {
    Arcade.announceOnce("mines", false, "");
    paintLobby(state);
    return;
  }
  show("play");
  paintRemote(state);
  Arcade.announceOnce("mines", state.phase === "done", `<p>${Arcade.escapeHtml(remoteText(state))}</p>`);
  maybeGuide();
}, match.noteError);

function shiftPlayers(delta) {
  players = Math.max(2, Math.min(4, players + delta));
  paintPlayers();
  paintNames();
}

function shiftBots(delta) {
  bots += delta;
  paintPlayers();
}

match.bindChoice("sizes", (button) => {
  size = Number(button.dataset.size);
  paintSize();
});
match.bindChoice("tool", (button) => { tool = button.dataset.tool; });
document.getElementById("players-less").onclick = () => shiftPlayers(-1);
document.getElementById("players-more").onclick = () => shiftPlayers(1);
document.getElementById("bots-less").onclick = () => shiftBots(-1);
document.getElementById("bots-more").onclick = () => shiftBots(1);
document.getElementById("online-players-less").onclick = () => shiftPlayers(-1);
document.getElementById("online-players-more").onclick = () => shiftPlayers(1);
grid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-i]");
  if (!button) return;
  const index = Number(button.dataset.i);
  if (local) clickLocal(index);
  else if (remote && remote.phase === "play" && remote.you === remote.turn) {
    const action = tool === "flag" ? "flag" : "open";
    net.act(action, { i: index }).catch((error) => { status.textContent = error.message; });
  }
});
document.getElementById("again").onclick = () => {
  if (remote) net.act("again", {}).catch((error) => { status.textContent = error.message; });
  else if (local) startLocal();
};
paintPlayers();
paintSize();
if (Arcade.onlineOk()) net.resume();
