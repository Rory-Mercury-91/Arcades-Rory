// Petit Bac : catégories au choix, tirage de lettre, puis tout le monde écrit et vote.
// Les catégories ajoutées à la main sont gardées pour tous les téléphones.
const Bac = (function () {
  const CATALOG = [
    { id: "prenom", label: "Prénom", detail: "Garçon ou fille", pick: true },
    { id: "metier", label: "Métier", detail: "", pick: true },
    { id: "objet", label: "Objet", detail: "Du quotidien", pick: true },
    { id: "fruit", label: "Fruit ou légume", detail: "", pick: true },
    { id: "fleur", label: "Fleur ou arbre", detail: "", pick: true },
    { id: "animal", label: "Animal", detail: "Mammifère, oiseau, insecte ou poisson", pick: true },
    { id: "lieu", label: "Lieu", detail: "Pays, ville ou capitale", pick: true },
    { id: "eau", label: "Mer ou fleuve", detail: "Océan, mer, fleuve ou rivière", pick: true },
    { id: "titre", label: "Titre", detail: "Film, série, dessin animé ou émission", pick: true },
    { id: "celebrite", label: "Célébrité", detail: "", pick: false },
    { id: "marque", label: "Marque", detail: "", pick: false },
    { id: "sport", label: "Sport", detail: "", pick: false },
    { id: "couleur", label: "Couleur", detail: "", pick: false },
    { id: "plat", label: "Plat", detail: "Recette, dessert ou spécialité", pick: false },
    { id: "perso", label: "Personnage", detail: "Livre, BD, jeu ou manga", pick: false },
    { id: "vetement", label: "Vêtement", detail: "", pick: false }
  ];
  const LETTERS = "ABCDEFGHIJLMNOPQRSTUVZ";
  const LETTER_MEMORY = 10;
  const LETTER_KEY = "arcade-bac-letters";
  const STOP_MS = 60000;
  const MIN_CATS = 3;
  const MAX_CATS = 12;
  const CATEGORIES = CATALOG.filter((item) => item.pick);

  function blanks(count, fill) {
    const list = [];
    for (let index = 0; index < count; index += 1) list.push(typeof fill === "function" ? fill(index) : fill);
    return list;
  }

  function emptyRow(count) {
    return blanks(Math.max(MIN_CATS, Number(count) || CATEGORIES.length), "");
  }

  function clip(text) {
    return String(text || "").replace(/\s+/g, " ").trim().slice(0, 48);
  }

  function fold(text) {
    return String(text || "")
      .replace(/œ/gi, "oe")
      .replace(/æ/gi, "ae")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/['’`´]/g, " ")
      .replace(/[-_/.,]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function stem(text) {
    return fold(text).replace(/^(le|la|les|un|une|des|de|l|d) /, "");
  }

  function wordKey(text) {
    let value = stem(text);
    if (value.length > 3 && value.slice(-3) === "aux") value = value.slice(0, -3) + "al";
    else if (value.length > 1 && value.slice(-1) === "x") value = value.slice(0, -1);
    else if (value.length > 1 && value.slice(-1) === "s" && value.slice(-2) !== "ss") value = value.slice(0, -1);
    return value;
  }

  function startsWithLetter(text, letter) {
    const value = stem(text);
    const expected = fold(letter).charAt(0);
    return Boolean(value && expected && value.charAt(0) === expected);
  }

  // La lettre de la manche est déjà dans la case. Seule, elle ne vaut pas un mot.
  function playedText(text, letter) {
    const value = clip(text);
    const expected = fold(letter).charAt(0);
    if (!value || (expected && stem(value) === expected)) return "";
    return value;
  }

  function shownAnswer(text, letter) {
    const value = playedText(text, letter);
    if (value) return value;
    return String(letter || "").toUpperCase().charAt(0);
  }

  function voteKey(cat, text) {
    return cat + ":" + wordKey(text);
  }

  function normalizeCategories(list) {
    const seen = {};
    const out = [];
    (Array.isArray(list) ? list : []).forEach((item, index) => {
      if (out.length >= MAX_CATS) return;
      const raw = item && typeof item === "object" ? item : { label: item };
      const label = clip(raw.label).slice(0, 32);
      if (!label) return;
      const key = fold(label);
      if (seen[key]) return;
      seen[key] = true;
      const id = String(raw.id || ("cat-" + (index + 1))).replace(/[^a-z0-9-]/gi, "").slice(0, 24) || ("cat-" + (index + 1));
      out.push({ id, label, detail: clip(raw.detail || "").slice(0, 64) });
    });
    if (out.length >= MIN_CATS) return out;
    return CATEGORIES.map((item) => ({ id: item.id, label: item.label, detail: item.detail || "" }));
  }

  function catsOf(state) {
    return normalizeCategories(state && state.categories);
  }

  function catCount(state) {
    return catsOf(state).length;
  }

  function readRow(list, count) {
    const size = Math.max(MIN_CATS, Number(count) || CATEGORIES.length);
    const row = emptyRow(size);
    if (!Array.isArray(list)) return row;
    for (let index = 0; index < size; index += 1) row[index] = clip(list[index]);
    return row;
  }

  function filled(row, count) {
    return readRow(row, count).every((word) => word !== "");
  }

  function readyToStop(row, letter, count) {
    return readRow(row, count).every((word) => {
      const text = playedText(word, letter);
      return text !== "" && startsWithLetter(text, letter);
    });
  }

  function cleanLetters(list) {
    const seen = {};
    const out = [];
    (Array.isArray(list) ? list : []).forEach((item) => {
      const token = String(item || "").toUpperCase().charAt(0);
      if (!token || LETTERS.indexOf(token) < 0 || seen[token]) return;
      seen[token] = true;
      out.push(token);
    });
    return out;
  }

  function loadRecent() {
    try {
      return cleanLetters(JSON.parse(localStorage.getItem(LETTER_KEY) || "[]")).slice(-LETTER_MEMORY);
    } catch (error) {
      return [];
    }
  }

  function rememberLetter(letter) {
    const token = cleanLetters([letter])[0];
    if (!token) return loadRecent();
    const next = loadRecent().filter((item) => item !== token).concat(token).slice(-LETTER_MEMORY);
    try { localStorage.setItem(LETTER_KEY, JSON.stringify(next)); } catch (error) { /* stockage refusé */ }
    return next;
  }

  function letterPool(used, recent) {
    const match = cleanLetters(used);
    const rest = LETTERS.split("").filter((letter) => match.indexOf(letter) < 0);
    if (!rest.length) return LETTERS.split("");
    const avoided = recent === undefined ? loadRecent() : cleanLetters(recent);
    const fresh = rest.filter((letter) => avoided.indexOf(letter) < 0);
    return fresh.length ? fresh : rest;
  }

  function pickLetter(used, recent) {
    const pool = letterPool(used, recent);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function openSpin(state, spinner) {
    const count = state.names.length;
    state.spinner = ((Number(spinner) || 0) % count + count) % count;
    state.letter = "";
    state.letterMarks = {};
    state.letterVoted = blanks(count, false);
    state.stopAt = null;
    state.phase = "spin";
    state.turn = state.spinner;
    state.winner = null;
  }

  function halt(state, seat, letter, recent) {
    if (!state || state.phase !== "spin") return "Ce n'est plus le moment de tirer la lettre.";
    if (!seatOk(state, seat) || seat !== state.spinner) return "C'est à un autre joueur de tirer la lettre.";
    const token = String(letter || "").toUpperCase().charAt(0);
    if (letterPool(state.used, recent).indexOf(token) < 0) return "Cette lettre n'est pas dans le tirage.";
    state.letter = token;
    state.phase = "letter";
    state.letterMarks = {};
    state.letterVoted = state.names.map((_, index) => index === state.spinner);
    state.turn = nextPending(state.letterVoted, state.spinner);
    return "";
  }

  function letterVote(state, seat, mark) {
    if (!state || state.phase !== "letter") return "Ce n'est plus le moment de valider la lettre.";
    if (!seatOk(state, seat)) return "Joueur inconnu.";
    if (seat === state.spinner) return "Tu as déjà tiré la lettre.";
    if (state.letterVoted[seat]) return "Ton vote sur la lettre est déjà validé.";
    const choice = mark === "n" || mark === "x" ? "n" : (mark === "y" || mark === "v" ? "y" : "");
    if (!choice) return "Vote Oui ou Non.";
    state.letterMarks[seat] = choice;
    state.letterVoted[seat] = true;
    state.turn = nextPending(state.letterVoted, seat);
    if (!allTrue(state.letterVoted)) return "";
    let yes = 0;
    let no = 0;
    state.names.forEach((_, index) => {
      if (index === state.spinner) return;
      if (state.letterMarks[index] === "y") yes += 1;
      else if (state.letterMarks[index] === "n") no += 1;
    });
    if (no > yes) {
      openSpin(state, state.spinner + 1);
      return "";
    }
    state.used = state.used.concat(state.letter);
    state.phase = "write";
    state.turn = 0;
    state.submitted = state.names.map(() => false);
    return "";
  }

  function allTrue(list) {
    return (list || []).every(Boolean);
  }

  function createGame(names, rounds, categories) {
    const people = (names || []).map((name, index) => String(name || "").trim() || ("Joueur " + (index + 1)));
    const count = Math.max(2, Math.min(5, people.length || 2));
    while (people.length < count) people.push("Joueur " + (people.length + 1));
    const taken = people.slice(0, count);
    const cats = normalizeCategories(categories);
    const spinner = Math.floor(Math.random() * count);
    return {
      names: taken,
      categories: cats,
      scores: blanks(count, 0),
      gained: blanks(count, 0),
      answers: blanks(count, function () { return emptyRow(cats.length); }),
      ballots: blanks(count, function () { return {}; }),
      submitted: blanks(count, false),
      voted: blanks(count, false),
      marks: blanks(count, function () { return blanks(cats.length, null); }),
      letter: "",
      used: [],
      spinner,
      letterMarks: {},
      letterVoted: blanks(count, false),
      round: 1,
      rounds: 1,
      stopAt: null,
      phase: "spin",
      turn: spinner,
      winner: null
    };
  }

  function seatOk(state, seat) {
    return Number.isInteger(seat) && seat >= 0 && seat < state.names.length;
  }

  function saveAnswers(state, seat, answers) {
    if (!state || state.phase !== "write") return "Ce n'est plus le moment d'écrire.";
    if (!seatOk(state, seat)) return "Joueur inconnu.";
    if (state.submitted[seat]) return "Tes réponses sont déjà validées.";
    state.answers[seat] = readRow(answers, catCount(state)).map((word) => playedText(word, state.letter));
    return "";
  }

  function nextPending(flags, seat) {
    const after = flags.findIndex((done, index) => !done && index > seat);
    if (after >= 0) return after;
    const wrap = flags.findIndex((done) => !done);
    return wrap >= 0 ? wrap : seat;
  }

  function maybeCloseWrite(state, now) {
    if (state.phase !== "write") return false;
    const due = state.stopAt && now >= state.stopAt;
    if (!due && !allTrue(state.submitted)) return false;
    state.submitted = state.names.map(() => true);
    state.stopAt = null;
    state.phase = "vote";
    state.turn = 0;
    state.ballots = state.names.map(function () { return {}; });
    state.voted = state.names.map(() => false);
    return true;
  }

  function draft(state, seat, answers) {
    return saveAnswers(state, seat, answers);
  }

  function submit(state, seat, answers, now) {
    const error = saveAnswers(state, seat, answers);
    if (error) return error;
    state.submitted[seat] = true;
    state.turn = nextPending(state.submitted, seat);
    maybeCloseWrite(state, now || Date.now());
    return "";
  }

  function stop(state, seat, answers, now) {
    const error = saveAnswers(state, seat, answers);
    if (error) return error;
    if (!readyToStop(state.answers[seat], state.letter, catCount(state))) {
      return "Remplis chaque case par un mot qui commence par la lettre pour crier stop.";
    }
    state.submitted[seat] = true;
    const at = now || Date.now();
    if (!state.stopAt) state.stopAt = at + STOP_MS;
    state.turn = nextPending(state.submitted, seat);
    maybeCloseWrite(state, at);
    return "";
  }

  function tick(state, now) {
    if (!state || state.phase !== "write") return "";
    maybeCloseWrite(state, now || Date.now());
    return "";
  }

  function sameWord(state, seat, cat, key) {
    const text = playedText((state.answers[seat] || [])[cat], state.letter);
    return Boolean(text && startsWithLetter(text, state.letter) && wordKey(text) === key);
  }

  function cleanBallot(state, seat, ballot) {
    const clean = {};
    const raw = ballot && typeof ballot === "object" ? ballot : {};
    Object.keys(raw).forEach((key) => {
      const rawKey = String(key);
      const cut = rawKey.indexOf(":");
      if (cut < 1) return;
      const cat = Number(rawKey.slice(0, cut));
      const word = rawKey.slice(cut + 1);
      if (!Number.isInteger(cat) || cat < 0 || cat >= catCount(state) || !word) return;
      const mark = raw[key];
      if (mark !== "v" && mark !== "x") return;
      const others = state.names.some((_, other) => other !== seat && sameWord(state, other, cat, word));
      if (!others) return;
      clean[cat + ":" + word] = mark;
    });
    return clean;
  }

  function tally(state) {
    const count = state.names.length;
    const points = blanks(count, 0);
    const size = catCount(state);
    const marks = blanks(count, function () { return blanks(size, null); });
    for (let cat = 0; cat < size; cat += 1) {
      const accepted = [];
      for (let seat = 0; seat < count; seat += 1) {
        const text = playedText(state.answers[seat][cat], state.letter);
        if (!text) {
          accepted[seat] = false;
          marks[seat][cat] = { text: "", points: 0, accepted: false, key: "", reason: "empty" };
          continue;
        }
        const key = wordKey(text);
        if (!startsWithLetter(text, state.letter)) {
          accepted[seat] = false;
          marks[seat][cat] = { text, points: 0, accepted: false, key, reason: "letter" };
          continue;
        }
        let yes = 0;
        let no = 0;
        for (let other = 0; other < count; other += 1) {
          if (sameWord(state, other, cat, key)) continue;
          const vote = (state.ballots[other] || {})[cat + ":" + key];
          if (vote === "v") yes += 1;
          else if (vote === "x") no += 1;
        }
        accepted[seat] = !(no > yes);
        marks[seat][cat] = {
          text,
          points: 0,
          accepted: accepted[seat],
          key,
          reason: accepted[seat] ? "" : "votes"
        };
      }
      const ok = [];
      for (let seat = 0; seat < count; seat += 1) {
        if (accepted[seat]) ok.push(seat);
      }
      if (ok.length === 1) {
        marks[ok[0]][cat].points = 15;
        points[ok[0]] += 15;
        continue;
      }
      const groups = {};
      ok.forEach((seat) => {
        const key = marks[seat][cat].key || ("#" + seat);
        if (!groups[key]) groups[key] = [];
        groups[key].push(seat);
      });
      Object.keys(groups).forEach((key) => {
        const gain = groups[key].length >= 2 ? 5 : 10;
        groups[key].forEach((seat) => {
          marks[seat][cat].points = gain;
          points[seat] += gain;
        });
      });
    }
    return { points, marks };
  }

  function closeVotes(state) {
    const result = tally(state);
    state.gained = result.points;
    state.marks = result.marks;
    state.scores = state.scores.map((score, index) => Number(score || 0) + result.points[index]);
    state.phase = "done";
    const best = Math.max.apply(null, state.scores);
    const tops = state.scores.filter((score) => score === best);
    state.winner = tops.length === 1 ? state.scores.indexOf(best) : -1;
  }

  function vote(state, seat, ballot) {
    if (!state || state.phase !== "vote") return "Ce n'est plus le moment de voter.";
    if (!seatOk(state, seat)) return "Joueur inconnu.";
    if (state.voted[seat]) return "Tes votes sont déjà validés.";
    state.ballots[seat] = cleanBallot(state, seat, ballot);
    state.voted[seat] = true;
    state.turn = nextPending(state.voted, seat);
    if (allTrue(state.voted)) closeVotes(state);
    return "";
  }

  function nextRound(state) {
    if (!state || state.phase !== "show") return "La manche n'est pas terminée.";
    const size = catCount(state);
    state.round += 1;
    state.answers = state.names.map(function () { return emptyRow(size); });
    state.ballots = state.names.map(function () { return {}; });
    state.submitted = state.names.map(() => false);
    state.voted = state.names.map(() => false);
    state.marks = state.names.map(function () { return blanks(size, null); });
    state.gained = state.names.map(() => 0);
    openSpin(state, state.spinner + 1);
    return "";
  }

  return {
    CATALOG, CATEGORIES, LETTERS, LETTER_MEMORY, STOP_MS, MIN_CATS, MAX_CATS,
    fold, stem, wordKey, startsWithLetter, playedText, shownAnswer, voteKey, clip, readRow, filled, readyToStop,
    normalizeCategories, catCount, cleanLetters, letterPool, pickLetter, loadRecent, rememberLetter, createGame,
    draft, submit, stop, tick, vote, nextRound, tally, halt, letterVote
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = Bac;

if (typeof document !== "undefined") {
  const sheet = document.getElementById("sheet");
  const status = document.getElementById("status");
  let count = 2;
  const SAVED_KEY = "arcade-bac-saved";
  let picked = Bac.CATALOG.filter((item) => item.pick).map((item) => ({ id: item.id, label: item.label, detail: item.detail || "" }));
  let extras = [];
  let saved = [];
  let savedStamp = 0;
  let savingCat = false;
  let catNote = "";
  let local = null;
  let spinTimer = 0;
  let spinIndex = 0;
  let lockUntil = 0;
  let remote = null;
  let net = null;
  let draft = null;
  let ballot = {};
  let sheetKey = "";
  let clock = 0;
  let saveTimer = 0;
  let wasDone = false;
  let noted = false;
  let roundId = "";
  let rememberedUsed = "";

  function bacSettings() {
    const players = local ? local.names.length : (remote && remote.config && remote.config.humans ? Number(remote.config.humans) : count);
    const online = Boolean(remote);
    return [
      ["Joueurs", String(players), "De 2 à 5 joueurs. En ligne, chacun écrit sur son téléphone."],
      ["Catégories", String((local && local.categories) ? local.categories.length : (remote && remote.config && remote.config.categories ? remote.config.categories.length : picked.length)), "On les choisit à la création, de 3 à 12. Une catégorie ajoutée est proposée sur tous les téléphones."],
      ["Manche", "À la suite", "Une lettre, une manche. À la fin, Nouvelle manche relance avec les mêmes joueurs. Le score général reste sur ce téléphone."],
      ["Points", "0 · 5 · 10 · 15", "Vide, lettre seule, mauvaise lettre ou refusé : 0. Mot partagé : 5. Mot unique : 10. Seul à avoir répondu : 15."],
      ["Votes", "Un vote par mot", "Même mot, un seul vote. On ignore les abstentions. Plus de X que de V : le mot tombe. À égalité, il passe."],
      ["Table", online ? "En ligne · " + remote.code : "Sur ce téléphone", "Sur ce téléphone, on se passe l'écran. En ligne, STOP laisse une minute aux autres."]
    ];
  }

  function leaveTable() {
    match.release(net, remote);
    remote = null;
    local = null;
  }

  const match = Arcade.mountMatch({
    title: "Petit Bac",
    game: "bac",
    board: "play",
    settings: bacSettings,
    rules: bacRules,
    guide: bacSteps,
    onReset() { leaveTable(); },
    onLeave() { leaveTable(); },
    onLocal() { startLocal(); },
    onOnline(name) {
      net.create(name, { humans: count, rounds: 1, categories: chosenCategories() }).catch((error) => {
        document.getElementById("create-error").textContent = error.message;
      });
    },
    onStart() {
      net.act("start", {}).catch((error) => { document.getElementById("lobby-note").textContent = error.message; });
    },
    currentRemote() { return remote; },
    optionsHtml: `<p class="lead">Joueurs</p>
      <div class="stepper">
        <button type="button" id="count-less" aria-label="Moins de joueurs">−</button>
        <strong id="count-value">2</strong>
        <button type="button" id="count-more" aria-label="Plus de joueurs">+</button>
      </div>
      <p class="lead">Catégories</p>
      <p class="hint" id="cat-hint">Décoche ce que tu ne veux pas. 3 à 12 cases. Une catégorie ajoutée est proposée sur tous les téléphones.</p>
      <div id="cat-box" class="bac-cats"></div>
      <div class="bac-cat-add">
        <input id="cat-new" maxlength="32" autocomplete="off" placeholder="Autre catégorie">
        <button type="button" id="cat-add">Ajouter</button>
      </div>`,
    localHtml: `<div id="name-box" class="stack"></div>`,
    onlineHtml: `<p class="lead">Chacun écrit sur son téléphone. Les catégories sont celles de la table. Un joueur arrête la lettre, les autres disent Oui ou Non.</p>`
  });

  const shell = match.shell;
  const show = match.show;

  function chosenCategories() {
    return Bac.normalizeCategories(picked.concat(extras));
  }

  function cleanSaved(list) {
    const seen = {};
    const out = [];
    (Array.isArray(list) ? list : []).forEach((item) => {
      if (!item || typeof item !== "object") return;
      const label = Bac.clip(item.label).slice(0, 32);
      const key = Bac.fold(label);
      if (!label || !key || seen[key]) return;
      if (Bac.CATALOG.some((cat) => Bac.fold(cat.label) === key)) return;
      const id = String(item.id || "").replace(/[^a-z0-9-]/gi, "").slice(0, 24);
      if (!id) return;
      seen[key] = true;
      out.push({ id, label, detail: "" });
    });
    return out;
  }

  function readSavedCache() {
    try {
      return cleanSaved(JSON.parse(localStorage.getItem(SAVED_KEY) || "[]"));
    } catch (error) {
      return [];
    }
  }

  function applySaved(list) {
    if (!Array.isArray(list)) return;
    saved = cleanSaved(list);
    const known = {};
    saved.forEach((item) => { known[Bac.fold(item.label)] = item; });
    Bac.CATALOG.forEach((item) => { known[Bac.fold(item.label)] = item; });
    extras = extras.filter((item) => {
      const match = known[Bac.fold(item.label)];
      if (!match) return true;
      if (!picked.some((cat) => cat.id === match.id || Bac.fold(cat.label) === Bac.fold(match.label))) {
        picked.push({ id: match.id, label: match.label, detail: match.detail || "" });
      }
      return false;
    });
    try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); } catch (error) { /* stockage refusé */ }
  }

  function listedCategories() {
    const seen = {};
    const list = [];
    Bac.CATALOG.forEach((item) => {
      seen[Bac.fold(item.label)] = true;
      list.push({ id: item.id, label: item.label, detail: item.detail || "" });
    });
    saved.forEach((item) => {
      const key = Bac.fold(item.label);
      if (!key || seen[key]) return;
      seen[key] = true;
      list.push(item);
    });
    return list;
  }

  function knownCategory(label) {
    const key = Bac.fold(label);
    const catalog = Bac.CATALOG.find((item) => Bac.fold(item.label) === key);
    if (catalog) return { id: catalog.id, label: catalog.label, detail: catalog.detail || "" };
    return saved.find((item) => Bac.fold(item.label) === key) || extras.find((item) => Bac.fold(item.label) === key) || null;
  }

  function selectListed(item) {
    if (!item) return false;
    if (picked.some((cat) => cat.id === item.id || Bac.fold(cat.label) === Bac.fold(item.label))) return true;
    if (extras.some((cat) => cat.id === item.id || Bac.fold(cat.label) === Bac.fold(item.label))) return true;
    if (chosenCategories().length >= Bac.MAX_CATS) return false;
    picked.push({ id: item.id, label: item.label, detail: item.detail || "" });
    return true;
  }

  function rememberLocalExtra(label) {
    const key = Bac.fold(label);
    const existing = extras.find((cat) => Bac.fold(cat.label) === key);
    if (existing) return existing;
    if (chosenCategories().length >= Bac.MAX_CATS) return null;
    const item = { id: "custom-" + Date.now(), label, detail: "" };
    extras.push(item);
    return item;
  }

  function paintCats() {
    const box = document.getElementById("cat-box");
    if (!box) return;
    box.replaceChildren();
    const selected = chosenCategories();
    const selectedIds = {};
    selected.forEach((item) => { selectedIds[item.id] = true; });
    listedCategories().forEach((item) => {
      const label = document.createElement("label");
      label.className = "bac-cat" + (selectedIds[item.id] ? " is-on" : "");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(selectedIds[item.id]);
      input.dataset.cat = item.id;
      input.setAttribute("aria-label", item.label);
      input.onchange = () => {
        catNote = "";
        if (input.checked) {
          if (!picked.some((cat) => cat.id === item.id)) {
            picked.push({ id: item.id, label: item.label, detail: item.detail || "" });
          }
        } else {
          picked = picked.filter((cat) => cat.id !== item.id);
          extras = extras.filter((cat) => cat.id !== item.id);
        }
        if (chosenCategories().length < Bac.MIN_CATS) {
          if (!picked.some((cat) => cat.id === item.id)) {
            picked.push({ id: item.id, label: item.label, detail: item.detail || "" });
          }
          input.checked = true;
        }
        paintCats();
      };
      const text = document.createElement("span");
      text.textContent = item.label;
      label.append(input, text);
      box.append(label);
    });
    extras.forEach((item) => {
      const label = document.createElement("label");
      label.className = "bac-cat is-on is-extra";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = true;
      input.setAttribute("aria-label", "Retirer " + item.label);
      input.onchange = () => {
        catNote = "";
        extras = extras.filter((cat) => cat.id !== item.id);
        paintCats();
      };
      const text = document.createElement("span");
      text.textContent = item.label;
      label.append(input, text);
      box.append(label);
    });
    const hint = document.getElementById("cat-hint");
    if (hint) {
      hint.textContent = selected.length + " catégories · 3 à 12. Une catégorie ajoutée est proposée sur tous les téléphones."
        + (catNote ? " " + catNote : "");
    }
  }

  function paintNames() {
    const box = document.getElementById("name-box");
    const current = [...box.querySelectorAll("input")].map((input) => input.value);
    box.replaceChildren();
    for (let index = 1; index < count; index += 1) {
      const label = document.createElement("label");
      label.className = "field";
      label.append(document.createTextNode("Joueur " + (index + 1)));
      const input = document.createElement("input");
      input.maxLength = 24;
      input.autocomplete = "name";
      input.placeholder = "Joueur " + (index + 1);
      input.value = current[index - 1] || "";
      label.append(input);
      box.append(label);
    }
  }

  function playerNames() {
    const names = [Arcade.playerName() || "Joueur 1"];
    document.querySelectorAll("#name-box input").forEach((input, index) => {
      names.push(input.value.trim() || ("Joueur " + (index + 2)));
    });
    return names;
  }

  function bacRules() {
    return [
      ["Catégories", "On les choisit à la création, de 3 à 12. Décoche ce que tu ne veux pas, ou ajoute une catégorie. Elle reste proposée sur tous les téléphones."],
      ["Lettre", "Un joueur est tiré au sort. Les lettres défilent, il appuie sur Stop. Les autres votent Oui ou Non. Si Non l'emporte, un autre joueur retire. Les lettres déjà tirées, et les dernières de ce téléphone, reviennent plus tard. À la fin, Nouvelle manche relance une lettre avec les mêmes joueurs."],
      ["Écriture", "Tout le monde cherche en même temps. La lettre est déjà dans chaque case : seule, elle compte comme vide. Valider mes réponses envoie la feuille, même incomplète. STOP, si tout commence par la lettre, laisse une minute aux autres."],
      ["Mots", "Chaque mot commence par la lettre, articles mis à part. On ignore accents, majuscules et pluriel. Chat vaut chats, pas chaton ni chatte. L'orthographe doit être juste : sinon on refuse."],
      ["Votes", "Un vote par mot distinct. V accepte, X refuse, Abs s'abstient. L'abstention ne compte pas. Plus de refus que de validations : le mot tombe. À égalité, il passe. Une mauvaise lettre est refusée sans vote."],
      ["Points", "Vide (y compris la lettre seule), mauvaise lettre ou refusé : 0. Deux joueurs ou plus avec le même mot : 5. Mot que personne d'autre n'a : 10. Seul à avoir une réponse valide dans la colonne : 15."]
    ];
  }

  function bacSteps() {
    return [
      ...Arcade.gateTour((mode) => match.setWhere(mode), {
        title: "Petit Bac",
        text: "De 2 à 5 joueurs. Tu choisis les catégories. Un joueur arrête la lettre, les autres disent Oui ou Non.",
        target: () => document.getElementById("step-create")
      }, "En ligne, les autres rejoignent avec le code. L'invitation s'affiche après la création."),
      Object.assign(Arcade.chromeStep(), { page: "play" }),
      {
        page: "play",
        title: "La lettre",
        render: Arcade.pictured("Les lettres défilent. Stop fige une lettre, puis les autres disent Oui ou Non. Tous les mots commencent par celle-ci.", `<p class="coach-code">M</p>`),
        target: () => document.getElementById("letter")
      },
      {
        page: "play",
        title: "La feuille",
        render: Arcade.pictured("Une catégorie, une case. En bas, tu envoies tes réponses, même incomplètes.", `<p class="coach-go">Valider mes réponses</p>`),
        target: () => document.getElementById("sheet")
      },
      {
        page: "play",
        title: "STOP",
        render: Arcade.pictured(
          "Si chaque mot commence par la lettre, STOP laisse une minute aux autres. Sur ce téléphone, on se passe l'écran : pas de STOP.",
          `<p class="coach-go">STOP</p>`
        ),
        target: () => {
          const stop = document.getElementById("stop");
          if (stop && !stop.hidden) return stop;
          return document.getElementById("submit") || document.getElementById("actions");
        }
      },
      {
        page: "play",
        title: "Les votes",
        render: Arcade.pictured(
          "Un vote par mot, même s'il est écrit plusieurs fois. V accepte, X refuse, Abs s'abstient. Une mauvaise lettre est déjà refusée.",
          `<div class="coach-pair"><div class="sample"><span class="coach-token">V</span><span>Valider</span></div><div class="sample"><span class="coach-token is-mark">X</span><span>Refuser</span></div><div class="sample"><span class="coach-token">Abs</span><span>Abstention</span></div></div>`
        ),
        target: () => document.getElementById("sheet")
      },
      {
        page: "play",
        title: "Les points",
        render: Arcade.pictured(
          "Vide, mauvaise lettre ou refusé : 0. Mot partagé : 5. Unique : 10. Seul à avoir répondu dans la colonne : 15.",
          `<div class="coach-scores"><div><span>Partagé</span><strong>5</strong></div><div><span>Unique</span><strong>10</strong></div><div><span>Seul</span><strong>15</strong></div></div>`
        ),
        target: () => document.getElementById("scores")
      },
      Arcade.lobbyStep()
    ];
  }

  function showStatus(text) {
    status.textContent = text || "";
    status.hidden = !status.textContent;
  }

  function ranking(model) {
    return model.names.map((name, index) => ({ name, score: Number(model.scores[index]) || 0, index }))
      .sort((left, right) => right.score - left.score || left.index - right.index)
      .map((item) => item.name + " " + item.score)
      .join(" · ");
  }

  function podiumHtml(model) {
    const people = model.names.map((name, index) => ({
      index,
      name: name || ("Joueur " + (index + 1)),
      total: Number(model.scores[index]) || 0
    }));
    const ranked = people.slice().sort((left, right) => right.total - left.total || left.index - right.index);
    const winner = ranked.find((person) => person.index === Number(model.winner));
    const lead = winner && Number(model.winner) >= 0 ? winner.name + " gagne." : "Égalité.";
    const places = ranked.slice(0, Math.min(3, ranked.length));
    const order = places.length === 2 ? [places[1], places[0]] : [places[1], places[0], places[2]].filter(Boolean);
    const stand = order.map((person) => {
      const place = ranked.indexOf(person) + 1;
      return `<div class="place place-${place}"><span class="rank">${place}</span><span class="who">${Arcade.escapeHtml(person.name)}</span><span class="pts">${person.total}</span></div>`;
    }).join("");
    const list = ranked.map((person, index) => {
      return `<li>${index + 1}. ${Arcade.escapeHtml(person.name)} · ${person.total} pts</li>`;
    }).join("");
    return `<p>${Arcade.escapeHtml(lead)}</p><div class="podium ${places.length === 2 ? "is-duo" : "is-trio"}">${stand}</div><ul class="lobby-list">${list}</ul>`;
  }

  function results(model) {
    const best = Math.max.apply(null, model.scores.map((score) => Number(score) || 0));
    return model.names.map((name, index) => {
      const score = Number(model.scores[index]) || 0;
      let result = "loss";
      if (score === best) result = model.scores.filter((value) => Number(value) === best).length > 1 ? "draw" : "win";
      return { name, result };
    });
  }

  function noteEnd(model) {
    const done = model.phase === "done";
    Arcade.announceOnce("bac", done, done ? podiumHtml(model) : "");
    const again = document.getElementById("end-again");
    if (again) again.textContent = "Nouvelle manche";
    if (!done) {
      wasDone = false;
      noted = false;
      return;
    }
    if (local) {
      if (noted) return;
      noted = true;
      Arcade.recordStats("bac", results(model));
      match.totals.remember(model.names, model.scores, roundId);
      shell.paintStats();
      match.totals.paint(document.getElementById("round-totals"), model.names, model.scores, false);
      return;
    }
    if (wasDone) return;
    wasDone = true;
    const mine = results(model).find((person, index) => index === remote.you);
    if (mine) Arcade.recordStats("bac", [mine]);
    const stamp = remote.code + ":" + model.scores.join(",") + ":" + model.round;
    match.totals.remember(model.names, model.scores, stamp);
    shell.paintStats();
    match.totals.paint(document.getElementById("round-totals"), model.names, model.scores, false);
  }

  function currentSeat(model) {
    if (local) return model.turn;
    return remote ? remote.you : 0;
  }

  function remain(model, now) {
    if (!model.stopAt) return 0;
    return Math.max(0, Math.ceil((model.stopAt - now) / 1000));
  }

  function statusText(model) {
    const seat = currentSeat(model);
    const who = model.names[seat] || "Joueur";
    if (model.phase === "done") {
      const lead = model.winner >= 0 ? model.names[model.winner] + " gagne. " : "Égalité. ";
      return lead + ranking(model);
    }
    if (model.phase === "show") {
      return "Manche " + model.round + " · " + ranking(model);
    }
    if (model.phase === "spin") {
      const spinner = model.names[model.spinner] || "Un joueur";
      if (local) return spinner + " arrête la lettre.";
      if (seat === model.spinner) return "Les lettres défilent. Appuie sur Stop.";
      return spinner + " tire la lettre.";
    }
    if (model.phase === "letter") {
      const spinner = model.names[model.spinner] || "Un joueur";
      if (seat === model.spinner) return "Lettre " + model.letter + ". Les autres votent.";
      if (local) return who + " : la lettre " + model.letter + " convient-elle ?";
      if (model.letterVoted && model.letterVoted[seat]) return "En attente des autres votes sur la lettre.";
      return "Lettre " + model.letter + ". Elle convient ?";
    }
    if (model.phase === "vote") {
      if (local) return who + " vote. V accepte, X refuse, Abs s'abstient.";
      if (model.voted[seat]) return "En attente des autres votes.";
      return "V accepte, X refuse, Abs s'abstient.";
    }
    if (model.stopAt) {
      const left = remain(model, Date.now());
      return left ? "STOP. Encore " + left + " s." : "On arrête.";
    }
    if (local) return who + " écrit. Lettre " + model.letter + ".";
    if (model.submitted[seat]) return "En attente des autres joueurs.";
    const ready = (model.submitted || []).filter(Boolean).length;
    return ready ? ready + " / " + model.names.length + " ont validé." : "Remplis la feuille, puis valide.";
  }

  function liveAnswers(model) {
    const seat = currentSeat(model);
    if (draft && draft.round === model.round && draft.letter === model.letter && draft.seat === seat) {
      return draft.row.slice();
    }
    const size = Bac.catCount(model);
    if (local) return Bac.readRow(model.answers[seat] || [], size);
    return Bac.readRow(model.mine || [], size);
  }

  function keepDraft(model) {
    const seat = currentSeat(model);
    if (model.phase !== "write" || model.submitted[seat]) {
      draft = null;
      return;
    }
    draft = { round: model.round, letter: model.letter, seat, row: liveAnswers(model) };
  }

  function queueDraft() {
    if (!remote || !net || !draft) return;
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      net.act("draft", { answers: draft.row }).catch(() => {});
    }, 450);
  }

  function markButtons(shown) {
    ["spin-stop", "submit", "stop", "ballot", "next", "again"].forEach((id) => {
      document.getElementById(id).hidden = shown.indexOf(id) < 0;
    });
  }

  function paintScores(model) {
    const seat = currentSeat(model);
    const showGain = model.phase === "show" || model.phase === "done";
    Arcade.paintSeats(document.getElementById("scores"), model.names.map((name, index) => ({
      name,
      score: Number(model.scores[index]) || 0,
      gain: showGain ? Number(model.gained[index]) || 0 : 0,
      active: model.phase === "spin" ? index === model.spinner
        : model.phase === "letter" ? index === seat && !(model.letterVoted && model.letterVoted[index])
        : model.phase === "write" || model.phase === "vote" ? index === seat && !(model.phase === "write" ? model.submitted[index] : model.voted[index]) : false
    })));
  }

  function voteValue(cat, key) {
    const token = cat + ":" + key;
    if (Object.prototype.hasOwnProperty.call(ballot, token)) return ballot[token];
    return "";
  }

  function modelCats(model) {
    return Bac.normalizeCategories(model && model.categories);
  }

  function categoryHead(category) {
    const title = document.createElement("span");
    title.className = "bac-label";
    title.append(document.createTextNode(category.label));
    if (category.detail) {
      const detail = document.createElement("span");
      detail.className = "bac-detail";
      detail.textContent = category.detail;
      title.append(detail);
    }
    return title;
  }

  function markLetterInput(input, letter) {
    const text = input.value.trim();
    const bad = text !== "" && !Bac.startsWithLetter(text, letter);
    input.classList.toggle("is-off", bad);
    input.setAttribute("aria-invalid", bad ? "true" : "false");
  }

  function paintWrite(model) {
    const seat = currentSeat(model);
    const locked = Boolean(model.submitted[seat]);
    const row = liveAnswers(model);
    sheet.replaceChildren();
    modelCats(model).forEach((category, cat) => {
      const label = document.createElement("label");
      label.className = "bac-row";
      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 48;
      input.autocomplete = "off";
      input.spellcheck = true;
      input.dataset.cat = String(cat);
      input.setAttribute("aria-label", category.detail ? category.label + ", " + category.detail : category.label);
      input.value = Bac.shownAnswer(row[cat], model.letter);
      input.disabled = locked;
      markLetterInput(input, model.letter);
      label.append(categoryHead(category), input);
      sheet.append(label);
    });
  }

  function voteGroups(model, cat) {
    const groups = [];
    const indexByKey = {};
    model.names.forEach((name, seat) => {
      const text = Bac.playedText((model.answers[seat] || [])[cat], model.letter);
      if (!text) {
        if (indexByKey[""] != null) {
          groups[indexByKey[""]].seats.push(seat);
          groups[indexByKey[""]].names.push(name);
          return;
        }
        indexByKey[""] = groups.length;
        groups.push({ seats: [seat], names: [name], text: "", key: "", auto: "empty" });
        return;
      }
      if (!Bac.startsWithLetter(text, model.letter)) {
        groups.push({ seats: [seat], names: [name], text, key: Bac.wordKey(text), auto: "letter" });
        return;
      }
      const key = Bac.wordKey(text);
      if (indexByKey[key] != null) {
        const group = groups[indexByKey[key]];
        group.seats.push(seat);
        group.names.push(name);
        if (group.text !== text) group.text += " · " + text;
        return;
      }
      indexByKey[key] = groups.length;
      groups.push({ seats: [seat], names: [name], text, key, auto: "" });
    });
    return groups;
  }

  function paintVote(model) {
    const me = currentSeat(model);
    const locked = Boolean(model.voted[me]);
    sheet.replaceChildren();
    modelCats(model).forEach((category, cat) => {
      const row = document.createElement("div");
      row.className = "bac-row";
      const list = document.createElement("ul");
      list.className = "bac-answers";
      voteGroups(model, cat).forEach((group) => {
        const item = document.createElement("li");
        const prop = document.createElement("div");
        prop.className = "bac-prop";
        const who = document.createElement("span");
        who.className = "bac-who";
        who.textContent = group.names.map((name, index) => group.seats[index] === me ? "Toi" : name).join(", ");
        const word = document.createElement("span");
        word.className = "bac-word";
        word.textContent = group.text || "vide";
        if (group.auto) word.classList.add("is-out");
        prop.append(who, word);
        if (group.auto === "letter") {
          const why = document.createElement("span");
          why.className = "bac-why";
          why.textContent = "Mauvaise lettre";
          prop.append(why);
        }
        item.append(prop);
        const mine = group.seats.indexOf(me) >= 0;
        if (!group.auto && !mine && !locked) {
          const votes = document.createElement("div");
          votes.className = "bac-vote";
          votes.setAttribute("role", "group");
          votes.setAttribute("aria-label", "Vote sur " + group.text);
          [
            { mark: "v", label: "Valider" },
            { mark: "x", label: "Refuser" },
            { mark: "", label: "Abstention" }
          ].forEach((choice) => {
            const button = document.createElement("button");
            button.type = "button";
            button.dataset.vote = choice.mark;
            button.dataset.cat = String(cat);
            button.dataset.key = group.key;
            button.setAttribute("aria-label", choice.label);
            button.textContent = choice.mark === "v" ? "V" : (choice.mark === "x" ? "X" : "Abs");
            if (voteValue(cat, group.key) === choice.mark) button.classList.add("is-on");
            votes.append(button);
          });
          item.append(votes);
        }
        list.append(item);
      });
      row.append(categoryHead(category), list);
      sheet.append(row);
    });
  }

  function rejectLabel(reason) {
    if (reason === "letter") return "Mauvaise lettre";
    if (reason === "votes") return "Refusé";
    if (reason === "empty") return "Vide";
    return "";
  }

  function paintShow(model) {
    sheet.replaceChildren();
    modelCats(model).forEach((category, cat) => {
      const row = document.createElement("div");
      row.className = "bac-row";
      const list = document.createElement("ul");
      list.className = "bac-answers";
      model.names.forEach((name, seat) => {
        const mark = ((model.marks || [])[seat] || [])[cat] || { text: "", points: 0, accepted: false, reason: "empty" };
        const item = document.createElement("li");
        const prop = document.createElement("div");
        prop.className = "bac-prop";
        const who = document.createElement("span");
        who.className = "bac-who";
        who.textContent = name;
        const word = document.createElement("span");
        word.className = "bac-word" + (mark.accepted ? "" : " is-out");
        word.textContent = mark.text || "vide";
        prop.append(who, word);
        if (!mark.accepted) {
          const why = document.createElement("span");
          why.className = "bac-why";
          why.textContent = rejectLabel(mark.reason);
          prop.append(why);
        }
        const pts = document.createElement("span");
        pts.className = "bac-pts";
        pts.textContent = String(Number(mark.points) || 0);
        item.append(prop, pts);
        list.append(item);
      });
      row.append(categoryHead(category), list);
      sheet.append(row);
    });
  }

  function viewFromRemote(state) {
    const view = state.view || {};
    const step = view.step || (state.phase === "play" ? "write" : state.phase);
    return {
      names: state.names || [],
      scores: view.scores || [],
      gained: view.gained || [],
      answers: Array.isArray(view.answers) ? view.answers : [],
      mine: view.mine || [],
      submitted: view.submitted || [],
      voted: view.voted || [],
      marks: view.marks || [],
      letter: view.letter || "",
      used: view.used || [],
      categories: view.categories || (state.config && state.config.categories) || [],
      spinner: Number.isInteger(view.spinner) ? view.spinner : 0,
      letterMarks: view.letterMarks || {},
      letterVoted: view.letterVoted || [],
      round: Number(view.round) || 1,
      rounds: 1,
      stopAt: view.stopAt == null ? null : Number(view.stopAt),
      phase: step === "play" ? "write" : step,
      turn: state.you,
      winner: state.winner,
      you: state.you
    };
  }

  function syncBallot(model) {
    if (model.phase !== "vote") {
      ballot = {};
      return;
    }
    const mine = (model.ballots && model.ballots[currentSeat(model)]) || {};
    if (remote && remote.view && remote.view.ballot) {
      ballot = Object.assign({}, remote.view.ballot, ballot);
      return;
    }
    if (!Object.keys(ballot).length) ballot = Object.assign({}, mine);
  }

  function paintSpin(model) {
    const seat = currentSeat(model);
    sheet.replaceChildren();
    const note = document.createElement("p");
    note.className = "lead";
    if (seat === model.spinner) {
      note.textContent = "Les lettres défilent. Stop quand tu veux.";
    } else {
      note.textContent = (model.names[model.spinner] || "Un joueur") + " tire la lettre.";
    }
    sheet.append(note);
  }

  function paintLetter(model) {
    const seat = currentSeat(model);
    sheet.replaceChildren();
    const note = document.createElement("p");
    note.className = "lead";
    const canVote = seat !== model.spinner && !(model.letterVoted && model.letterVoted[seat]);
    if (seat === model.spinner) {
      note.textContent = "Les autres disent si la lettre convient.";
    } else if (!canVote) {
      note.textContent = "En attente des autres votes.";
    } else {
      note.textContent = "Cette lettre convient-elle pour la manche ?";
    }
    sheet.append(note);
    if (canVote) {
      const votes = document.createElement("div");
      votes.className = "bac-letter-vote";
      [
        { mark: "y", label: "Oui", on: true },
        { mark: "n", label: "Non", on: false }
      ].forEach((choice) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.letter = choice.mark;
        button.className = choice.on ? "primary" : "";
        button.textContent = choice.label;
        votes.append(button);
      });
      sheet.append(votes);
    }
  }

  function paintActions(model) {
    const seat = currentSeat(model);
    const online = Boolean(remote);
    if (model.phase === "spin") {
      markButtons(seat === model.spinner ? ["spin-stop"] : []);
      return;
    }
    if (model.phase === "letter") {
      markButtons([]);
      return;
    }
    if (model.phase === "write") {
      const done = Boolean(model.submitted[seat]);
      markButtons(done ? [] : (online ? ["submit", "stop"] : ["submit"]));
      document.getElementById("submit").disabled = done;
      document.getElementById("stop").disabled = done;
      return;
    }
    if (model.phase === "vote") {
      markButtons(model.voted[seat] ? [] : ["ballot"]);
      return;
    }
    if (model.phase === "show") {
      markButtons(["next"]);
      return;
    }
    markButtons(["again"]);
  }

  function rememberUsed(model) {
    const used = Bac.cleanLetters(model && model.used);
    const key = used.join("");
    if (!key) {
      rememberedUsed = "";
      return;
    }
    if (key === rememberedUsed) return;
    const prev = rememberedUsed.split("").filter(Boolean);
    rememberedUsed = key;
    used.forEach((letter) => {
      if (prev.indexOf(letter) < 0) Bac.rememberLetter(letter);
    });
  }

  function render() {
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model) return;
    rememberUsed(model);
    show("play");
    const spinning = model.phase === "spin" && currentSeat(model) === model.spinner;
    document.getElementById("letter").hidden = model.phase === "done" || (model.phase === "spin" && !spinning);
    if (!spinning) document.getElementById("letter").textContent = model.letter || "";
    document.getElementById("letter").classList.toggle("is-spin", spinning);
    document.getElementById("round-note").textContent = model.phase === "done"
      ? ranking(model)
      : (model.letter ? ("Lettre " + model.letter) : "Tirage de la lettre");
    paintScores(model);
    match.totals.paint(document.getElementById("round-totals"), model.names, model.scores, model.phase !== "done");
    const seat = currentSeat(model);
    const key = [model.phase, model.letter, model.round, seat, model.spinner, model.submitted && model.submitted.join(""), model.voted && model.voted.join(""), model.letterVoted && model.letterVoted.join(""), model.stopAt || ""].join("|");
    if (key !== sheetKey) {
      sheetKey = key;
      if (model.phase === "spin") paintSpin(model);
      else if (model.phase === "letter") paintLetter(model);
      else if (model.phase === "write") paintWrite(model);
      else if (model.phase === "vote") {
        syncBallot(model);
        paintVote(model);
      } else paintShow(model);
    }
    paintActions(model);
    showStatus(statusText(model));
    noteEnd(model);
    if (model.phase === "spin" || model.phase === "write") Arcade.guideOn("bac-tutorial", bacSteps, "play");
    if (spinning) {
      if (!spinTimer) {
        const pool = Bac.letterPool(model.used);
        spinIndex = 0;
        document.getElementById("letter").textContent = pool[0];
        spinTimer = window.setInterval(() => {
          const live = local || (remote ? viewFromRemote(remote) : null);
          if (!live || live.phase !== "spin" || currentSeat(live) !== live.spinner) {
            window.clearInterval(spinTimer);
            spinTimer = 0;
            return;
          }
          spinIndex = (spinIndex + 1) % pool.length;
          document.getElementById("letter").textContent = pool[spinIndex];
        }, 70);
      }
    } else if (spinTimer) {
      window.clearInterval(spinTimer);
      spinTimer = 0;
    }
    if (model.phase === "write" && model.stopAt) {
      if (!clock) clock = window.setInterval(() => {
        const live = local || (remote ? viewFromRemote(remote) : null);
        if (!live || live.phase !== "write" || !live.stopAt) {
          window.clearInterval(clock);
          clock = 0;
          return;
        }
        showStatus(statusText(live));
        if (Date.now() >= live.stopAt) {
          window.clearInterval(clock);
          clock = 0;
          if (local) {
            Bac.tick(local, Date.now());
            afterLocal();
          } else if (net) {
            const row = liveAnswers(live);
            const already = live.submitted[currentSeat(live)];
            net.act(already ? "tick" : "submit", { answers: row }).catch((error) => { showStatus(error.message); });
          }
        }
      }, 250);
    } else if (clock) {
      window.clearInterval(clock);
      clock = 0;
    }
  }

  function afterLocal() {
    if (local.phase === "write" || local.phase === "vote") keepDraft(local);
    render();
  }

  function startLocal() {
    local = Bac.createGame(playerNames(), 1, chosenCategories());
    remote = null;
    draft = null;
    ballot = {};
    sheetKey = "";
    wasDone = false;
    noted = false;
    roundId = String(Date.now());
    shell.setOnline(false);
    render();
  }

  function sendWrite(action) {
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "write") return;
    const row = liveAnswers(model);
    if (local) {
      const error = action === "stop" ? Bac.stop(local, currentSeat(local), row) : Bac.submit(local, currentSeat(local), row);
      if (error) {
        showStatus(error);
        return;
      }
      draft = null;
      afterLocal();
      return;
    }
    if (!remote) return;
    net.act(action, { answers: row }).catch((error) => { showStatus(error.message); });
  }

  sheet.addEventListener("focusin", (event) => {
    const input = event.target.closest("input[data-cat]");
    if (!input || input.disabled) return;
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "write") return;
    if (Bac.playedText(input.value, model.letter) !== "") return;
    const end = input.value.length;
    window.setTimeout(() => {
      if (document.activeElement !== input) return;
      try { input.setSelectionRange(end, end); } catch (error) { /* le curseur reste où il est */ }
    }, 0);
  });

  sheet.addEventListener("input", (event) => {
    const input = event.target.closest("input[data-cat]");
    if (!input) return;
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "write") return;
    const row = liveAnswers(model);
    row[Number(input.dataset.cat)] = input.value;
    draft = {
      round: model.round,
      letter: model.letter,
      seat: currentSeat(model),
      row: Bac.readRow(row, Bac.catCount(model)).map((word) => Bac.playedText(word, model.letter))
    };
    markLetterInput(input, model.letter);
    if (local) local.answers[currentSeat(local)] = draft.row.slice();
    else queueDraft();
  });

  sheet.addEventListener("click", (event) => {
    const letterBtn = event.target.closest("button[data-letter]");
    if (letterBtn) {
      sendLetter(letterBtn.dataset.letter);
      return;
    }
    const button = event.target.closest("button[data-vote]");
    if (!button) return;
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "vote") return;
    const key = button.dataset.cat + ":" + button.dataset.key;
    ballot[key] = button.dataset.vote;
    paintVote(model);
  });

  function sendVote() {
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "vote") return;
    if (local) {
      const error = Bac.vote(local, currentSeat(local), ballot);
      if (error) {
        showStatus(error);
        return;
      }
      ballot = {};
      afterLocal();
      return;
    }
    net.act("vote", { ballot }).catch((error) => { showStatus(error.message); });
  }

  function sendHalt() {
    if (Date.now() < lockUntil) return;
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "spin") return;
    const letter = document.getElementById("letter").textContent || Bac.letterPool(model.used)[0];
    if (local) {
      const error = Bac.halt(local, currentSeat(local), letter);
      if (error) {
        showStatus(error);
        return;
      }
      lockUntil = Date.now() + 450;
      afterLocal();
      return;
    }
    if (!remote) return;
    lockUntil = Date.now() + 450;
    net.act("halt", { letter }).catch((error) => { showStatus(error.message); });
  }

  function sendLetter(mark) {
    if (Date.now() < lockUntil) return;
    const model = local || (remote ? viewFromRemote(remote) : null);
    if (!model || model.phase !== "letter") return;
    if (local) {
      const error = Bac.letterVote(local, currentSeat(local), mark);
      if (error) {
        showStatus(error);
        return;
      }
      afterLocal();
      return;
    }
    net.act("letter", { mark }).catch((error) => { showStatus(error.message); });
  }

  document.getElementById("spin-stop").onclick = sendHalt;
  document.getElementById("submit").onclick = () => sendWrite("submit");
  document.getElementById("stop").onclick = () => sendWrite("stop");
  document.getElementById("ballot").onclick = sendVote;
  document.getElementById("next").onclick = () => {
    if (local) {
      const error = Bac.nextRound(local);
      if (error) {
        showStatus(error);
        return;
      }
      draft = null;
      ballot = {};
      sheetKey = "";
      afterLocal();
      return;
    }
    net.act("next", {}).catch((error) => { showStatus(error.message); });
  };
  document.getElementById("again").onclick = () => {
    if (remote) net.act("again", {}).catch((error) => { showStatus(error.message); });
    else if (local) startLocal();
  };
  document.getElementById("count-less").onclick = () => {
    count = Math.max(2, count - 1);
    document.getElementById("count-value").textContent = String(count);
    paintNames();
  };
  document.getElementById("count-more").onclick = () => {
    count = Math.min(5, count + 1);
    document.getElementById("count-value").textContent = String(count);
    paintNames();
  };
  async function addCategory() {
    const input = document.getElementById("cat-new");
    const button = document.getElementById("cat-add");
    const label = Bac.clip(input.value).slice(0, 32);
    input.value = "";
    if (!label || savingCat) return;
    const known = knownCategory(label);
    if (known) {
      catNote = selectListed(known) ? "" : "Douze catégories sont déjà cochées.";
      paintCats();
      return;
    }
    if (!Arcade.onlineOk()) {
      const item = rememberLocalExtra(label);
      catNote = item ? "Gardée sur ce téléphone seulement." : "Douze catégories sont déjà cochées.";
      paintCats();
      return;
    }
    savingCat = true;
    if (button) button.disabled = true;
    try {
      const data = await Arcade.rpc("arcade_bac_cat_add", { p_label: label });
      savedStamp += 1;
      applySaved(data.categories);
      const item = knownCategory(label);
      const selected = item ? selectListed(item) : Boolean(rememberLocalExtra(label));
      catNote = selected
        ? "Enregistrée pour tous les téléphones."
        : "Enregistrée pour tous les téléphones. Douze catégories sont déjà cochées.";
    } catch (error) {
      const message = String(error && error.message || "");
      if (/pleine/i.test(message)) {
        catNote = "La liste partagée est pleine.";
      } else {
        const item = rememberLocalExtra(label);
        catNote = item
          ? "Pas enregistrée pour les autres téléphones. Elle reste pour cette partie."
          : "Douze catégories sont déjà cochées.";
      }
    } finally {
      savingCat = false;
      if (button) button.disabled = false;
      paintCats();
    }
  }

  async function loadSavedCats() {
    if (!Arcade.onlineOk()) return;
    const stamp = savedStamp;
    try {
      const data = await Arcade.rpc("arcade_bac_cats", {});
      if (stamp !== savedStamp) return;
      applySaved(data.categories);
      paintCats();
    } catch (error) {
      if (stamp !== savedStamp) return;
    }
  }

  document.getElementById("cat-add").onclick = () => {
    addCategory();
  };
  document.getElementById("cat-new").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      document.getElementById("cat-add").click();
    }
  });

  function paintLobby(state) {
    const humans = state.config && state.config.humans ? Number(state.config.humans) : 2;
    const ready = (state.names || []).length >= humans;
    const cats = state.config && Array.isArray(state.config.categories) ? state.config.categories.length : 0;
    match.fillLobby(state, {
      role: humans + " joueurs" + (cats ? ", " + cats + " catégories." : "."),
      note: ready ? "Tout le monde est là." : "En attente des autres joueurs.",
      ready,
      host: state.you === 0
    });
  }

  net = Arcade.room("bac", (state) => {
    local = null;
    remote = state;
    shell.setOnline(true, state.code);
    if (state.phase === "lobby") {
      wasDone = false;
      draft = null;
      ballot = {};
      sheetKey = "";
      Arcade.announceOnce("bac", false, "");
      paintLobby(state);
      return;
    }
    const model = viewFromRemote(state);
    if (model.phase !== "write") draft = null;
    if (model.phase !== "vote") ballot = {};
    if (model.phase !== "spin" && spinTimer) {
      window.clearInterval(spinTimer);
      spinTimer = 0;
    }
    else if (state.view && state.view.ballot) ballot = Object.assign({}, state.view.ballot, ballot);
    render();
  }, match.noteError);

  saved = readSavedCache();
  paintNames();
  paintCats();
  loadSavedCats();
  match.setWhere("online");
  shell.paintStats();
  if (Arcade.onlineOk()) net.resume();
}
