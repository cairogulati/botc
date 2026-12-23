// Game night: Storyteller picks characters, players draw face-down cards on a
// shared phone, and the Storyteller tracks everything in the grimoire.
// Relies on globals from app.js (allScripts, getCharacter, generateSetup, …).

const GAME_KEY = "botc-game";
const TEAM_SINGULAR = { townsfolk: "Townsfolk", outsider: "Outsider", minion: "Minion", demon: "Demon" };
const DEALT_TEAMS = ["townsfolk", "outsider", "minion", "demon", "unknown"];

// Characters who are shown a different character when they look at their card.
// The Storyteller can pick the character each one is shown, or leave it random.
const DISGUISES = {
  drunk: { teams: ["townsfolk"] },
  lunatic: { teams: ["demon"] },
  marionette: { teams: ["townsfolk", "outsider"] },
};

let game = loadGame();
let grimoireOpen = false;
let dealCard = null;

// Musical Chairs variant: good characters live on the chairs, evil characters
// travel with their player. Characters that don't fit the chair logic.
const MUSICAL_AVOID = [
  "snakecharmer", "pithag", "barber", "philosopher", "cultleader", "amnesiac",
  "lunatic", "marionette", "legion", "riot", "fanggu",
];

function newGame(scriptFile = null, selection = [], musical = false) {
  return {
    phase: "setup",
    script: scriptFile,
    selection,
    musical, // Musical Chairs variant on/off
    chairs: [], // musical: chair i holds { role, shownAs, used, note }
    rounds: [], // musical: seating log, one entry per music round

    players: [],
    bluffs: [],
    fabled: [],
    clock: 0, // 0 = Night 1, 1 = Day 1, 2 = Night 2, …
    nightDone: [],
    disguises: {}, // role id -> character the Storyteller picked before dealing
    gardener: {}, // role id -> pick number (1 = first player to take a card)
    picks: 0, // cards taken so far
    seatedByPick: false, // the circle has been put in pick order
    votes: [],
    executions: {},
  };
}

function makePlayer(role, extra = {}) {
  return {
    id: Math.random().toString(36).slice(2, 10),
    role,
    shownAs: null,
    name: "",
    taken: false,
    pick: null, // 1 = first player to take a card
    dead: false,
    ghostUsed: false,
    alignment: null, // null = the character's team decides
    carried: false, // musical: the character travels with the player (evil team)
    movedAt: null, // musical: clock value of the music round that moved them
    peeked: true, // musical: has seen the character on their current chair
    reminders: [],
    note: "",
    ...extra,
  };
}

// Fill in fields added after a game was saved by an older version.
function normalizeGame(saved) {
  const g = { ...newGame(), ...saved };
  g.players = g.players.map((p) => ({ ...makePlayer(p.role), ...p }));
  return g;
}

function loadGame() {
  try {
    const saved = JSON.parse(localStorage.getItem(GAME_KEY) || "null");
    if (saved && Array.isArray(saved.selection) && Array.isArray(saved.players)) return normalizeGame(saved);
  } catch {
    /* ignore */
  }
  return newGame();
}

function saveGame() {
  try {
    localStorage.setItem(GAME_KEY, JSON.stringify(game));
  } catch {
    /* ignore */
  }
}

function shuffle(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function teamSide(team) {
  return team === "minion" || team === "demon" ? "evil" : "good";
}

function playerSide(p) {
  return p.alignment || teamSide(getCharacter(p.role).team);
}

function isGoodTeam(team) {
  return team === "townsfolk" || team === "outsider" || team === "unknown";
}

// Musical: make every good player the character on the chair they sit on.
// Seat index = chair index; travellers sit past the last chair.
function applyChairs() {
  if (!game.musical) return;
  game.players.forEach((p, i) => {
    const chair = game.chairs[i];
    if (!chair || p.carried || getCharacter(p.role).team === "traveler") return;
    p.role = chair.role;
    p.shownAs = chair.shownAs;
  });
}

function gameScript() {
  const playable = allScripts.filter((s) => s.roles && s.roles.length);
  return (
    playable.find((s) => s.file === game.script) ||
    playable.find((s) => s.current) ||
    playable[0] ||
    null
  );
}

function scriptRoleIds(script) {
  return (script?.roles || []).map((c) => c.id);
}

// ---------- Setup ----------

function expectedSplit(count, ids) {
  const base = PLAYER_SETUP[count];
  if (!base) return null;
  const t = { townsfolk: base.townsfolk, outsider: base.outsiders, minion: base.minions, demon: base.demon };
  const notes = [];
  ids.forEach((id) => {
    const mod = SETUP_MODIFIERS[id];
    if (!mod) return;
    const note = mod.special || mod.note;
    if (note && !notes.includes(note)) notes.push(note);
    if (mod.special) return;
    if (typeof mod.outsider === "number") {
      t.outsider += mod.outsider;
      t.townsfolk -= mod.outsider;
    }
    if (mod.minion) {
      t.minion += mod.minion;
      t.townsfolk -= mod.minion;
    }
    if (mod.noMinions) {
      t.townsfolk += t.minion;
      t.minion = 0;
    }
    if (mod.noDemon) {
      t.townsfolk += t.demon;
      t.demon = 0;
    }
  });
  Object.keys(t).forEach((k) => (t[k] = Math.max(0, t[k])));
  // Musical: every chair needs a good character, including the chairs evil sits on.
  if (game.musical) t.townsfolk += t.minion + t.demon;
  return { target: t, notes };
}

function renderGameSetup() {
  const script = gameScript();
  const select = document.getElementById("game-script");
  const chips = document.getElementById("game-chips");
  const summary = document.getElementById("game-summary");
  const dealBtn = document.getElementById("game-deal-btn");

  const playable = allScripts.filter((s) => s.roles && s.roles.length);
  select.innerHTML = playable
    .map(
      (s) =>
        `<option value="${escapeHtml(s.file)}"${s === script ? " selected" : ""}>${escapeHtml(s.title)}</option>`
    )
    .join("");

  if (!script) {
    chips.innerHTML = '<p class="json-pane-lead">No scripts with grimoire JSON yet.</p>';
    summary.innerHTML = "";
    dealBtn.disabled = true;
    return;
  }
  if (game.script !== script.file) {
    game.script = script.file;
    game.selection = [];
    saveGame();
  }

  const inScript = new Set(scriptRoleIds(script));
  game.selection = game.selection.filter((id) => inScript.has(id));

  const grouped = groupRoles(scriptRoleIds(script));
  const selected = new Set(game.selection);
  chips.innerHTML = DEALT_TEAMS.filter((team) => grouped[team].length)
    .map((team) => {
      const items = grouped[team]
        .map(
          (c) =>
            `<button type="button" class="game-chip game-chip-${team}${selected.has(c.id) ? " selected" : ""}" data-id="${escapeHtml(c.id)}" aria-pressed="${selected.has(c.id)}">${escapeHtml(c.name)}</button>`
        )
        .join("");
      return `<div class="game-chip-group">
        <div class="game-chip-head role-group-${team}">
          <span class="role-group-team">${TEAM_LABELS[team]}</span>
          <span class="game-chip-count" data-team="${team}"></span>
        </div>
        <div class="game-chip-list">${items}</div>
      </div>`;
    })
    .join("");

  chips.querySelectorAll(".game-chip").forEach((btn) => {
    btn.addEventListener("click", () => toggleCharacter(btn.dataset.id));
  });

  const toggle = document.getElementById("game-musical");
  if (toggle) toggle.checked = !!game.musical;
  renderSetupSummary();
}

function toggleMusical(on) {
  game.musical = on;
  if (on) game.gardener = {};
  saveGame();
  renderSetupSummary();
}

function renderSetupSummary() {
  const summary = document.getElementById("game-summary");
  const dealBtn = document.getElementById("game-deal-btn");
  const count = selectedPlayers;
  const split = expectedSplit(count, game.selection);
  const have = { townsfolk: 0, outsider: 0, minion: 0, demon: 0, unknown: 0 };
  game.selection.forEach((id) => {
    const team = getCharacter(id).team;
    have[team in have ? team : "unknown"] += 1;
  });

  document.querySelectorAll(".game-chip-count").forEach((el) => {
    const team = el.dataset.team;
    const want = split?.target[team];
    el.textContent = want === undefined ? `${have[team]}` : `${have[team]} / ${want}`;
    el.classList.toggle("match", want !== undefined && have[team] === want);
  });

  const total = game.selection.length;
  const evil = have.minion + have.demon;
  // Musical: one good character per chair, plus the evil characters on top.
  const good = total - evil;
  const want = game.musical ? count + evil : count;
  const diff = want - total;
  let status;
  if (game.musical && diff > 0) status = `Pick ${diff} more good`;
  else if (game.musical && diff < 0) status = `Remove ${-diff} good`;
  else if (diff > 0) status = `Pick ${diff} more`;
  else if (diff < 0) status = `Remove ${-diff}`;
  else status = "Ready to deal";
  if (split && split.target.demon > 0 && have.demon === 0) status += " · ⚠️ no Demon selected";
  const ready = diff === 0 && (!game.musical || (evil > 0 && evil < count));

  const notes = [...(split?.notes || [])];
  if (game.musical) {
    const avoid = game.selection.filter((id) => MUSICAL_AVOID.includes(id));
    if (avoid.length)
      notes.push(`Not recommended in Musical Chairs: ${avoid.map((id) => getCharacter(id).name).join(", ")}.`);
  }
  const notesHtml = notes.length
    ? `<ul class="game-notes">${notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>`
    : "";

  const line = game.musical
    ? `<strong>${good} / ${count}</strong> chair characters · <strong>${evil}</strong> evil`
    : `<strong>${total} / ${count}</strong> characters selected`;
  summary.innerHTML = `
    <p class="game-summary-line">${line} · <span class="${ready ? "game-ok" : ""}">${status}</span></p>
    ${notesHtml}`;
  dealBtn.disabled = !ready;
  renderDisguisePicker();
  renderGardenerPicker();
}

function toggleCharacter(id) {
  const i = game.selection.indexOf(id);
  if (i >= 0) game.selection.splice(i, 1);
  else game.selection.push(id);
  saveGame();
  document.querySelectorAll(`.game-chip[data-id="${CSS.escape(id)}"]`).forEach((btn) => {
    btn.classList.toggle("selected", i < 0);
    btn.setAttribute("aria-pressed", String(i < 0));
  });
  renderSetupSummary();
}

function randomFillSelection() {
  const script = gameScript();
  if (!script) return;
  const setup = generateSetup(groupRoles(scriptRoleIds(script)), selectedPlayers);
  if (!setup) return;
  game.selection = Object.values(setup.drawn)
    .flat()
    .map((c) => c.id);
  if (game.musical) {
    // Extra Townsfolk for the chairs the evil players sit on.
    const evil = game.selection.filter((id) => !isGoodTeam(getCharacter(id).team)).length;
    const extra = pickUnused(
      scriptRoleIds(script).filter((id) => getCharacter(id).team === "townsfolk" && !MUSICAL_AVOID.includes(id)),
      new Set(game.selection),
      evil
    );
    game.selection.push(...extra);
  }
  saveGame();
  renderGameSetup();
}

function clearSelection() {
  game.selection = [];
  saveGame();
  renderGameSetup();
}

// Characters from the script a disguised role could be shown, minus those taken.
function disguiseCandidates(role, taken) {
  const d = DISGUISES[role];
  if (!d) return [];
  return scriptRoleIds(gameScript())
    .filter((id) => d.teams.includes(getCharacter(id).team) && !taken.has(id))
    .sort((a, b) => getCharacter(a).name.localeCompare(getCharacter(b).name));
}

function disguiseOptionsHtml(role, taken, selected, emptyLabel) {
  return (
    `<option value="">${emptyLabel}</option>` +
    // Keep the current pick listed even if it has since come into play.
    [...(selected && taken.has(selected) ? [selected] : []), ...disguiseCandidates(role, taken)]
      .map(
        (id) =>
          `<option value="${escapeHtml(id)}"${id === selected ? " selected" : ""}>${escapeHtml(getCharacter(id).name)} (${escapeHtml(
            TEAM_SINGULAR[getCharacter(id).team] || ""
          )})</option>`
      )
      .join("")
  );
}

function renderDisguisePicker() {
  const box = document.getElementById("game-disguises");
  const roles = game.selection.filter((id) => DISGUISES[id]);
  box.hidden = !roles.length;
  if (!roles.length) return;

  // Drop picks that are no longer valid (now in play, or role deselected).
  Object.keys(game.disguises).forEach((role) => {
    const pick = game.disguises[role];
    if (!roles.includes(role) || game.selection.includes(pick)) delete game.disguises[role];
  });

  box.innerHTML =
    `<h3>Who do they think they are?</h3>
    <p class="setup-lead">Pick the character they'll see on their card, or leave it random. Only characters not in play are offered.</p>` +
    roles
      .map((role) => {
        const others = Object.entries(game.disguises)
          .filter(([r]) => r !== role)
          .map(([, id]) => id);
        const taken = new Set([...game.selection, ...others]);
        return `<label class="grim-field">
          <span>${escapeHtml(getCharacter(role).name)} sees</span>
          <select class="search-input game-input" data-disguise="${escapeHtml(role)}">${disguiseOptionsHtml(
            role,
            taken,
            game.disguises[role],
            "🎲 Random"
          )}</select>
        </label>`;
      })
      .join("");

  box.querySelectorAll("[data-disguise]").forEach((sel) => {
    sel.addEventListener("change", () => {
      if (sel.value) game.disguises[sel.dataset.disguise] = sel.value;
      else delete game.disguises[sel.dataset.disguise];
      saveGame();
      renderDisguisePicker();
    });
  });
}

// ---------- Gardener: assign characters by the order players pick cards ----------

function ordinal(n) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function renderGardenerPicker() {
  const box = document.getElementById("game-gardener");
  if (!box) return;
  box.hidden = !!game.musical || !game.selection.length;
  if (box.hidden) return;

  const count = selectedPlayers;
  Object.keys(game.gardener).forEach((role) => {
    const n = game.gardener[role];
    if (!game.selection.includes(role) || !(n >= 1 && n <= count)) delete game.gardener[role];
  });
  const assigned = Object.entries(game.gardener).sort((a, b) => a[1] - b[1]);

  const rows = game.selection
    .slice()
    .sort((a, b) => getCharacter(a).name.localeCompare(getCharacter(b).name))
    .map((role) => {
      const mine = game.gardener[role];
      const usedPicks = new Set(Object.entries(game.gardener).filter(([r]) => r !== role).map(([, n]) => n));
      const opts = ['<option value="">Any pick</option>']
        .concat(
          Array.from({ length: count }, (_, i) => i + 1)
            .filter((n) => !usedPicks.has(n))
            .map((n) => `<option value="${n}"${n === mine ? " selected" : ""}>${ordinal(n)} to pick</option>`)
        )
        .join("");
      return `<label class="grim-field">
          <span>${escapeHtml(getCharacter(role).name)}</span>
          <select class="search-input game-input" data-gardener="${escapeHtml(role)}">${opts}</select>
        </label>`;
    })
    .join("");

  const summary = assigned.length
    ? `<p class="setup-lead">${assigned
        .map(([role, n]) => `${ordinal(n)} → <strong>${escapeHtml(getCharacter(role).name)}</strong>`)
        .join(" · ")}</p>`
    : "";

  box.innerHTML = `<details${assigned.length ? " open" : ""}>
      <summary><h3 style="display:inline">🌱 Gardener</h3></summary>
      <p class="setup-lead">Fix a character to the order players take cards: whichever card the 3rd player taps, they get the character set to "3rd to pick". Everyone else stays random.</p>
      ${summary}
      ${rows}
      ${assigned.length ? '<button type="button" class="btn btn-ghost" id="gardener-clear">Clear assignments</button>' : ""}
    </details>`;

  box.querySelectorAll("[data-gardener]").forEach((sel) => {
    sel.addEventListener("change", () => {
      const n = parseInt(sel.value, 10);
      if (n) game.gardener[sel.dataset.gardener] = n;
      else delete game.gardener[sel.dataset.gardener];
      saveGame();
      renderGardenerPicker();
    });
  });
  const clear = document.getElementById("gardener-clear");
  if (clear)
    clear.addEventListener("click", () => {
      game.gardener = {};
      saveGame();
      renderGardenerPicker();
    });
}

// Before a card is revealed, swap face-down cards so the Gardener's
// assignments land on the right pick. Untaken cards are interchangeable.
function applyGardener(seat) {
  const plan = game.gardener || {};
  if (game.musical || !Object.keys(plan).length) return;
  const pick = game.players.filter((p) => p.taken).length + 1;
  const untaken = game.players.map((p, i) => i).filter((i) => !game.players[i].taken);
  const target = Object.keys(plan).find((role) => plan[role] === pick);
  const laterRoles = new Set(Object.keys(plan).filter((role) => plan[role] > pick));
  let j = -1;
  if (target) {
    if (game.players[seat].role === target) return;
    j = untaken.find((i) => game.players[i].role === target);
  } else if (laterRoles.has(game.players[seat].role)) {
    j = untaken.find((i) => i !== seat && !laterRoles.has(game.players[i].role));
  }
  if (j === undefined || j < 0 || j === seat) return;
  [game.players[seat], game.players[j]] = [game.players[j], game.players[seat]];
}

function pickUnused(ids, used, n) {
  return shuffle(ids.filter((id) => !used.has(id))).slice(0, n);
}

function rollBluffs() {
  // Musical Chairs: every good character in play sits on a chair, so a bluff
  // drawn from the unused pile is a character with no chair — a tell, not a
  // bluff. The Demon's cover is whatever chair they are sitting on.
  if (game.musical) {
    game.bluffs = [];
    return;
  }
  const script = gameScript();
  const used = new Set(game.players.flatMap((p) => [p.role, p.shownAs].filter(Boolean)));
  const good = scriptRoleIds(script).filter((id) => ["townsfolk", "outsider"].includes(getCharacter(id).team));
  game.bluffs = pickUnused(good, used, 3);
}

function startDealing() {
  const script = gameScript();
  if (!script) return;

  const used = new Set([...game.selection, ...Object.values(game.disguises)]);
  const disguiseFor = (role) => {
    if (!DISGUISES[role]) return null;
    const shownAs = game.disguises[role] || shuffle(disguiseCandidates(role, used))[0] || null;
    if (shownAs) used.add(shownAs);
    return shownAs;
  };

  if (game.musical) {
    const evil = game.selection.filter((id) => !isGoodTeam(getCharacter(id).team));
    const good = game.selection.filter((id) => isGoodTeam(getCharacter(id).team));
    if (good.length !== selectedPlayers || !evil.length || evil.length >= good.length) return;
    game.chairs = shuffle(good).map((role) => ({ role, shownAs: disguiseFor(role), used: false, note: "" }));
    const evilSeats = shuffle(game.chairs.map((_, i) => i)).slice(0, evil.length);
    const evilRoles = shuffle(evil);
    game.players = game.chairs.map((chair, i) => {
      const k = evilSeats.indexOf(i);
      return k >= 0
        ? makePlayer(evilRoles[k], { shownAs: disguiseFor(evilRoles[k]), carried: true })
        : makePlayer(chair.role, { shownAs: chair.shownAs });
    });
    game.rounds = [];
  } else {
    if (game.selection.length !== selectedPlayers) return;
    game.chairs = [];
    game.players = shuffle(game.selection).map((role) => makePlayer(role, { shownAs: disguiseFor(role) }));
  }
  rollBluffs();
  game.phase = "deal";
  grimoireOpen = false;
  saveGame();
  renderGame();
}

// ---------- Dealing ----------

function renderDeal() {
  const grid = document.getElementById("deal-grid");
  const progress = document.getElementById("deal-progress");
  const taken = game.players.filter((p) => p.taken).length;
  const toPeek = game.players.filter((p) => p.taken && !p.peeked).length;
  progress.textContent =
    taken < game.players.length
      ? `${taken} of ${game.players.length} cards taken`
      : toPeek
        ? `🎵 ${toPeek} player${toPeek === 1 ? "" : "s"} still need to check their new chair`
        : `All ${taken} cards taken`;
  document.getElementById("deal-lead").textContent = game.musical
    ? "Musical Chairs: card numbers are chair numbers. Sit in your chair's seat, tap your card and check your character in secret."
    : "Pass the phone clockwise round the table. Each player taps a card, enters their name and checks their character in secret. The order cards are picked becomes the seating order.";

  grid.innerHTML = game.players
    .map((p, i) => {
      const fresh = p.taken && !p.peeked;
      const label = !p.taken ? "Tap to draw" : fresh ? `${escapeHtml(p.name)}<br>🎵 Check your chair` : escapeHtml(p.name);
      return `
      <button type="button" class="deal-card${p.taken ? " taken" : ""}${fresh ? " fresh" : ""}${p.dead ? " dead" : ""}" data-seat="${i}">
        <span class="deal-card-num">${i + 1}</span>
        <span class="deal-card-name">${label}</span>
      </button>`;
    })
    .join("");

  grid.querySelectorAll(".deal-card").forEach((btn) => {
    btn.addEventListener("click", () => openDealCard(parseInt(btn.dataset.seat, 10)));
  });
}

function openDealCard(seat) {
  dealCard = seat;
  const p = game.players[seat];
  const modal = document.getElementById("deal-modal");
  document.getElementById("deal-card-title").textContent = `${game.musical && game.chairs[seat] ? "Chair" : "Card"} ${seat + 1}`;
  const nameInput = document.getElementById("deal-name");
  nameInput.value = p.name || "";

  showDealStep(p.taken ? "taken" : "name");
  if (p.taken) {
    document.getElementById("deal-taken-name").textContent = p.name;
  }
  modal.classList.add("show");
  document.body.style.overflow = "hidden";
  if (!p.taken) setTimeout(() => nameInput.focus(), 50);
  updateRevealButton();
}

function showDealStep(step) {
  ["name", "taken", "reveal"].forEach((s) => {
    document.getElementById(`deal-step-${s}`).hidden = s !== step;
  });
}

function updateRevealButton() {
  document.getElementById("deal-reveal-btn").disabled = !document.getElementById("deal-name").value.trim();
}

function revealDealCard() {
  if (!game.players[dealCard].taken) applyGardener(dealCard);
  const p = game.players[dealCard];
  if (!p.taken) {
    const name = document.getElementById("deal-name").value.trim();
    if (!name) return;
    p.name = name;
    p.taken = true;
    p.pick = ++game.picks;
    saveGame();
  }
  p.peeked = true;
  saveGame();
  const shown = getCharacter(p.shownAs || p.role);
  const side = teamSide(shown.team);
  const chairEl = document.getElementById("deal-reveal-chair");
  const chair = game.musical ? game.chairs[dealCard] : null;
  const claimEl = document.getElementById("deal-reveal-claim");
  if (chair && p.carried) {
    const bluff = getCharacter(chair.shownAs || chair.role);
    document.getElementById("deal-claim-num").textContent = dealCard + 1;
    document.getElementById("deal-claim-role").textContent = bluff.name;
    claimEl.hidden = false;
    chairEl.hidden = true;
  } else if (chair) {
    chairEl.textContent = `🎵 Chair ${dealCard + 1}. Change chairs, change character.`;
    chairEl.hidden = false;
    claimEl.hidden = true;
  } else {
    chairEl.hidden = true;
    claimEl.hidden = true;
  }
  document.getElementById("deal-reveal-hello").textContent = `${p.name}, you are the`;
  document.getElementById("deal-reveal-role").textContent = shown.name;
  const teamEl = document.getElementById("deal-reveal-team");
  teamEl.textContent = `${TEAM_SINGULAR[shown.team] || "Character"} · ${side === "evil" ? "Evil" : "Good"} team`;
  teamEl.className = `badge ${side === "evil" ? "badge-evil" : "badge-good"}`;
  document.getElementById("deal-reveal-ability").textContent = shown.ability || "";
  document.getElementById("deal-reveal").className = `deal-reveal deal-reveal-${side}`;
  showDealStep("reveal");
}

function closeDealCard() {
  document.getElementById("deal-modal").classList.remove("show");
  document.body.style.overflow = "";
  dealCard = null;
  seatByPickOrder();
  renderDeal();
}

// Once every card is taken, seat the circle in the order the cards were picked
// (the phone goes clockwise round the table). Musical Chairs keeps chair order.
// Runs once, so "Rearrange seats" changes made afterwards stick.
function seatByPickOrder() {
  if (game.musical || game.seatedByPick || !game.players.length) return;
  if (!game.players.every((p) => p.taken)) return;
  const order = (p) => (p.pick == null ? Infinity : p.pick);
  game.players = game.players.map((p, i) => ({ p, i })).sort((a, b) => order(a.p) - order(b.p) || a.i - b.i).map((x) => x.p);
  game.seatedByPick = true;
  saveGame();
}

// ---------- Page ----------

function renderGame() {
  const inSetup = game.phase !== "deal";
  document.getElementById("game-setup").hidden = !inSetup;
  document.getElementById("game-deal").hidden = inSetup || grimoireOpen;
  document.getElementById("game-grimoire").hidden = inSetup || !grimoireOpen;

  if (inSetup) renderGameSetup();
  else if (grimoireOpen) renderGrimoire();
  else renderDeal();
}

function backToSetup() {
  if (!confirm("Go back to character selection? Everyone's cards will be cleared.")) return;
  const gardener = game.gardener;
  game = newGame(game.script, game.selection, game.musical);
  game.gardener = gardener;
  grimoireOpen = false;
  saveGame();
  renderGame();
}

function newGameFromScratch() {
  if (!confirm("Start a new game? The current grimoire will be cleared.")) return;
  game = newGame(game.script, [], game.musical);
  grimoireOpen = false;
  saveGame();
  renderGame();
}

// Called from the random setup in the script viewer.
function useDrawnSetupForGame() {
  if (!lastDrawnSetup || !activeScript) return;
  if (game.phase === "deal" && !confirm("A game is in progress. Replace it with this setup?")) return;
  const ids = Object.values(lastDrawnSetup.drawn)
    .flat()
    .map((c) => c.id);
  game = newGame(activeScript.file, ids, game.musical);
  grimoireOpen = false;
  saveGame();
  closeScriptModal();
  show("game");
  renderGame();
}

function initGame() {
  document.getElementById("game-script").addEventListener("change", (e) => {
    game.script = e.target.value;
    game.selection = [];
    saveGame();
    renderGameSetup();
  });
  document.getElementById("deal-name").addEventListener("input", updateRevealButton);
  document.getElementById("deal-name").addEventListener("keydown", (e) => {
    if (e.key === "Enter") revealDealCard();
  });
  document.addEventListener("players-changed", () => {
    if (game.phase !== "deal" && allScripts.length) renderSetupSummary();
  });
  document.addEventListener("scripts-loaded", renderGame);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dealCard !== null) closeDealCard();
  });
}

initGame();
