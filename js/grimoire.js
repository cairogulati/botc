// Storyteller grimoire: seating circle with reminder tokens, day/night clock,
// night order, nominations & votes, travellers, Fabled and jinxes.
// Relies on globals from app.js and game.js (game, saveGame, getCharacter, …).

const SPECIAL_STEPS = {
  dusk: {
    name: "Dusk",
    text: "Check that all eyes are closed. Some Travellers & Fabled act.",
  },
  minioninfo: {
    name: "Minion info",
    text: "Wake all Minions. Show the THIS IS THE DEMON token and point to the Demon. Show the THESE ARE YOUR MINIONS token and point to the other Minions.",
  },
  demoninfo: {
    name: "Demon info",
    text: "Wake the Demon. Show the THESE ARE YOUR MINIONS token and point to all Minions. Show the THESE CHARACTERS ARE NOT IN PLAY token and the 3 bluffs.",
  },
  dawn: {
    name: "Dawn",
    text: "Wait a few seconds. Call for eyes open.",
  },
};

let grimTab = "circle";
let grimSelected = null; // player id
let swapMode = false;
let swapFirst = null;
let armedReminder = null; // reminder picked from the tray, waiting for a player tap
let townSquare = false;
let voteDraft = null;
let musicDraft = null; // musical: { seats: { chairIndex: playerId } } while recording a music round
let nightSheet = { firstNight: [], otherNight: [] };
let jinxData = {};
let grimDataPromise = null;

function loadGrimoireData() {
  if (!grimDataPromise) {
    const get = (url) =>
      fetch(url)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
    grimDataPromise = Promise.all([get("data/nightsheet.json"), get("data/jinxes.json")]).then(([n, j]) => {
      if (n) nightSheet = n;
      if (j) jinxData = j;
    });
  }
  return grimDataPromise;
}

function playerById(id) {
  return game.players.find((p) => p.id === id) || null;
}

function playerLabel(p) {
  return p.name || `Card ${game.players.indexOf(p) + 1}`;
}

function clockInfo() {
  const night = game.clock % 2 === 0;
  const number = Math.floor(game.clock / 2) + 1;
  return { night, number, label: `${night ? "🌙 Night" : "☀️ Day"} ${number}` };
}

function aliveCount() {
  return game.players.filter((p) => !p.dead).length;
}

function votesNeeded() {
  return Math.ceil(aliveCount() / 2);
}

// ---------- Open / close ----------

function openGrimoire() {
  if (!confirm("Storyteller only — make sure no players can see the screen.")) return;
  seatByPickOrder();
  grimoireOpen = true;
  townSquare = false;
  grimSelected = null;
  loadGrimoireData().then(renderGrimoire);
  renderGame();
}

function closeGrimoire() {
  grimoireOpen = false;
  grimSelected = null;
  swapMode = false;
  renderGame();
}

function setGrimTab(tab) {
  grimTab = tab;
  renderGrimoire();
}

function showTownSquare() {
  townSquare = true;
  armedReminder = null;
  grimSelected = null;
  swapMode = false;
  renderGrimoire();
}

function leaveTownSquare() {
  if (!confirm("Back to the grimoire? Characters will be visible again.")) return;
  townSquare = false;
  renderGrimoire();
}


// Reminders that only cover one day or one night, cleared when the clock moves
// past them. Keyed by character, because the same word means different things:
// the Poisoner's "Poisoned" lasts a day, No Dashii's and Vigormortis's do not.
// Anything not listed here is never removed automatically.
const EXPIRES_AT_DUSK = {   // placed at night, spent by the end of the next day
  poisoner: ["Poisoned"],
  witch: ["Cursed"],
  cerenovus: ["Mad"],
  harpy: ["Mad", "2nd"],
  minstrel: ["Everyone Is Drunk"],
  innkeeper: ["Drunk"],
  sailor: ["Drunk"],
  goon: ["Drunk"],
  organgrinder: ["Drunk"],
};
const EXPIRES_AT_DAWN = {   // covers one night, or one day the night has now read
  monk: ["Safe"],
  innkeeper: ["Safe"],
  alhadikhia: ["1", "2", "3"],
  undertaker: ["Died Today"],
  godfather: ["Died Today"],
  zombuul: ["Died Today"],
  flowergirl: ["Demon Voted", "Demon Not Voted"],
  towncrier: ["Minion Nominated", "Minions Not Nominated"],
  barber: ["Haircuts Tonight"],
  hatter: ["Tea Party Tonight"],
};

let lastExpiry = null; // { removed: [{ pid, reminder }], labels: [] } for undo

function expireReminders(intoNight) {
  const table = intoNight ? EXPIRES_AT_DUSK : EXPIRES_AT_DAWN;
  const removed = [];
  game.players.forEach((p) => {
    p.reminders = (p.reminders || []).filter((r) => {
      const gone = r.from && (table[r.from] || []).includes(r.text);
      if (gone) removed.push({ pid: p.id, reminder: r });
      return !gone;
    });
  });
  lastExpiry = removed.length
    ? { removed, labels: [...new Set(removed.map((x) => x.reminder.text))] }
    : null;
}

function undoExpiry() {
  if (!lastExpiry) return;
  lastExpiry.removed.forEach(({ pid, reminder }) => {
    const p = playerById(pid);
    if (p) p.reminders.push(reminder);
  });
  lastExpiry = null;
  saveGame();
  renderGrimoire();
}

function stepClock(delta) {
  const next = Math.max(0, game.clock + delta);
  if (next === game.clock) return;
  const forward = next > game.clock;
  game.clock = next;
  game.nightDone = [];
  voteDraft = null;
  if (forward) expireReminders(next % 2 === 0);
  else lastExpiry = null;
  saveGame();
  renderGrimoire();
}

// ---------- Render ----------

function renderGrimoire() {
  const clock = clockInfo();
  document.getElementById("grim-clock-label").textContent = clock.label;
  document.getElementById("grim-tabs").hidden = townSquare;
  document.getElementById("grim-town-banner").hidden = !townSquare;
  document.getElementById("grim-footer").hidden = townSquare;

  const tab = townSquare ? "circle" : grimTab;
  document.querySelectorAll("[data-grim-tab]").forEach((b) => b.classList.toggle("active", b.dataset.grimTab === tab));
  ["circle", "night", "votes", "info"].forEach((t) => {
    document.getElementById(`grim-pane-${t}`).hidden = t !== tab;
  });
  document.getElementById("grim-tools").hidden = townSquare;

  if (tab === "circle") renderCircle();
  else if (tab === "night") renderNightOrder();
  else if (tab === "votes") renderVotes();
  else renderInfo();
}

function renderCircle() {
  const circle = document.getElementById("grim-circle");
  const n = game.players.length;
  const size = n > 15 ? 50 : n > 12 ? 56 : n > 8 ? 64 : 74;
  circle.style.setProperty("--token", `${size}px`);

  document.getElementById("grim-swap-btn").classList.toggle("active", swapMode);
  document.getElementById("grim-swap-hint").hidden = !swapMode;
  document.getElementById("grim-swap-hint").textContent = game.musical
    ? "Tap two players to swap their chairs. Good players take on their new chair's character. Tap “Rearrange seats” again when done."
    : "Tap two players to swap their seats. Tap “Rearrange seats” again when done.";
  document.getElementById("grim-music-btn").hidden = !game.musical;

  circle.innerHTML = game.players
    .map((p, i) => {
      const c = getCharacter(p.role);
      const angle = (i / n) * 2 * Math.PI - Math.PI / 2;
      const pos = (r) => `left:${50 + r * Math.cos(angle)}%;top:${50 + r * Math.sin(angle)}%`;
      const classes = [
        "grim-token",
        townSquare ? "grim-token-public" : `grim-token-${playerSide(p)}`,
        c.team === "traveler" ? "grim-token-traveler" : "",
        p.dead ? "dead" : "",
        grimSelected === p.id || swapFirst === p.id ? "selected" : "",
      ].join(" ");
      const ghost = p.dead
        ? `<span class="grim-token-ghost" title="${p.ghostUsed ? "Ghost vote used" : "Ghost vote available"}">${p.ghostUsed ? "✕" : "👻"}</span>`
        : "";
      const reminders = townSquare
        ? ""
        : p.reminders
            .map((r, k) => {
              // Up to 4 per ring, fanned out sideways, rings moving inwards.
              const ring = Math.floor(k / 4);
              const inRing = Math.min(4, p.reminders.length - ring * 4);
              const radius = 22 - ring * 8;
              const a = angle + ((k % 4) - (inRing - 1) / 2) * (9 / radius);
              const style = `left:${50 + radius * Math.cos(a)}%;top:${50 + radius * Math.sin(a)}%`;
              const team = r.from ? teamSide(getCharacter(r.from).team) : "custom";
              const from = r.from ? getCharacter(r.from).name : "Custom";
              return `<button type="button" class="grim-rem-token grim-rem-${team}" style="${style}" data-pid="${p.id}" data-rem="${k}" title="${escapeHtml(from)}: ${escapeHtml(r.text)} (tap to remove)">${escapeHtml(r.text)}</button>`;
            })
            .join("");
      const chair = game.musical ? game.chairs[i] : null;
      const chairTag = chair ? `<span class="grim-token-chair">${i + 1}</span>` : "";
      const sittingOn =
        chair && p.carried && !townSquare
          ? `<span class="grim-token-on">on ${escapeHtml(getCharacter(chair.role).name)}</span>`
          : "";
      return `
        <button type="button" class="${classes}" data-id="${p.id}" style="${pos(41)}">
          ${chairTag}
          ${townSquare ? (p.dead ? "💀" : "") : `<span class="grim-token-role">${escapeHtml(c.name)}</span>${sittingOn}`}
          ${ghost}
          <span class="grim-token-name">${escapeHtml(playerLabel(p))}</span>
        </button>${reminders}`;
    })
    .join("");

  const alive = aliveCount();
  const ghosts = game.players.filter((p) => p.dead && !p.ghostUsed).length;
  document.getElementById("grim-center").innerHTML = `
    <span><strong>${alive}</strong> alive</span>
    <span><strong>${ghosts}</strong> ghost vote${ghosts === 1 ? "" : "s"}</span>
    <span><strong>${votesNeeded()}</strong> to execute</span>`;

  circle.querySelectorAll(".grim-token").forEach((btn) => {
    btn.addEventListener("click", () => onTokenClick(btn.dataset.id));
  });
  circle.querySelectorAll(".grim-rem-token").forEach((btn) => {
    btn.addEventListener("click", () => {
      const p = playerById(btn.dataset.pid);
      if (!p) return;
      p.reminders.splice(parseInt(btn.dataset.rem, 10), 1);
      saveGame();
      renderCircle();
    });
  });

  renderExpiryBar();
  renderReminderTray();
  renderSeatPanel();
  renderMusicPanel();
}

function onTokenClick(id) {
  if (townSquare) return;
  if (armedReminder) {
    const p = playerById(id);
    if (p) p.reminders.push(armedReminder);
    armedReminder = null;
    saveGame();
    renderCircle();
    return;
  }
  if (swapMode) {
    if (!swapFirst) {
      swapFirst = id;
    } else {
      const a = game.players.findIndex((p) => p.id === swapFirst);
      const b = game.players.findIndex((p) => p.id === id);
      if (a >= 0 && b >= 0 && a !== b) {
        [game.players[a], game.players[b]] = [game.players[b], game.players[a]];
        if (game.musical) {
          [game.players[a], game.players[b]].forEach((p) => {
            if (!p.carried && game.chairs[a] && game.chairs[b]) {
              p.movedAt = game.clock;
              p.peeked = false;
            }
          });
          applyChairs();
        }
        saveGame();
      }
      swapFirst = null;
    }
    renderCircle();
    return;
  }
  grimSelected = grimSelected === id ? null : id;
  renderCircle();
}

function renderExpiryBar() {
  const bar = document.getElementById("grim-expiry");
  if (!bar) return;
  if (!lastExpiry || townSquare) {
    bar.hidden = true;
    bar.innerHTML = "";
    return;
  }
  const n = lastExpiry.removed.length;
  bar.hidden = false;
  bar.innerHTML = `<span>Cleared ${n} reminder${n === 1 ? "" : "s"}: ${escapeHtml(lastExpiry.labels.join(", "))}</span>
    <button type="button" class="btn btn-ghost" id="grim-expiry-undo">Undo</button>`;
  bar.querySelector("#grim-expiry-undo").addEventListener("click", undoExpiry);
}

function renderReminderTray() {
  const tray = document.getElementById("grim-tray");
  const hint = document.getElementById("grim-tray-hint");
  tray.hidden = townSquare;
  hint.hidden = townSquare;
  if (townSquare) return;

  const options = reminderOptions();
  tray.innerHTML =
    options
      .map((o, i) => {
        const armed = armedReminder && armedReminder.from === o.from && armedReminder.text === o.text;
        return `<button type="button" class="grim-tray-token grim-rem-${teamSide(getCharacter(o.from).team)}${armed ? " armed" : ""}" data-opt="${i}" title="${escapeHtml(getCharacter(o.from).name)}">
          <span class="grim-tray-text">${escapeHtml(o.text)}</span>
          <span class="grim-tray-from">${escapeHtml(getCharacter(o.from).name)}</span>
        </button>`;
      })
      .join("") +
    `<button type="button" class="grim-tray-token grim-rem-custom${armedReminder && !armedReminder.from ? " armed" : ""}" data-opt="custom">
      <span class="grim-tray-text">＋</span><span class="grim-tray-from">Custom</span>
    </button>`;

  hint.textContent = armedReminder
    ? `Tap a player to place “${armedReminder.text}”. Tap the token again to cancel.`
    : "Tap a reminder, then tap a player. Tap a placed reminder to remove it.";
  hint.classList.toggle("armed", !!armedReminder);

  tray.querySelectorAll("[data-opt]").forEach((btn) => {
    btn.addEventListener("click", () => {
      let pick;
      if (btn.dataset.opt === "custom") {
        if (armedReminder && !armedReminder.from) {
          armedReminder = null;
          renderReminderTray();
          return;
        }
        const text = (prompt("Reminder text") || "").trim().slice(0, 16);
        if (!text) return;
        pick = { from: null, text };
      } else {
        pick = options[parseInt(btn.dataset.opt, 10)];
      }
      const same = armedReminder && armedReminder.from === pick.from && armedReminder.text === pick.text;
      armedReminder = same ? null : pick;
      swapMode = false;
      swapFirst = null;
      renderCircle();
    });
  });
}

function toggleSwapMode() {
  armedReminder = null;
  swapMode = !swapMode;
  swapFirst = null;
  grimSelected = null;
  renderCircle();
}

function inPlayIds() {
  return [...new Set(game.players.map((p) => p.role))];
}

function reminderOptions() {
  const out = [];
  [...inPlayIds(), ...game.fabled].forEach((id) => {
    const c = getCharacter(id);
    [...(c.reminders || []), ...(c.remindersGlobal || [])].forEach((text) => {
      if (!out.some((o) => o.from === id && o.text === text)) out.push({ from: id, text });
    });
  });
  return out.sort((a, b) => getCharacter(a.from).name.localeCompare(getCharacter(b.from).name));
}

function roleOptionsHtml(selected) {
  const script = gameScript();
  const ids = scriptRoleIds(script);
  const travelers = Object.keys(characters).filter((id) => characters[id].team === "traveler");
  const grouped = groupRoles([...new Set([...ids, ...travelers, selected])]);
  return ["townsfolk", "outsider", "minion", "demon", "traveler", "unknown"]
    .filter((t) => grouped[t].length)
    .map(
      (t) =>
        `<optgroup label="${TEAM_LABELS[t]}">${grouped[t]
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((c) => `<option value="${escapeHtml(c.id)}"${c.id === selected ? " selected" : ""}>${escapeHtml(c.name)}</option>`)
          .join("")}</optgroup>`
    )
    .join("");
}

function renderSeatPanel() {
  const panel = document.getElementById("grim-seat");
  const p = playerById(grimSelected);
  if (!p || townSquare) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const c = getCharacter(p.role);
  const side = playerSide(p);
  const seat = game.players.indexOf(p);
  const chair = game.musical ? game.chairs[seat] : null;
  const chairHtml = chair
    ? `<div class="grim-seat-chair">
        <p><strong>🎵 Chair ${seat + 1}: ${escapeHtml(getCharacter(chair.role).name)}</strong>${
          p.carried ? " · dormant while this evil player sits here" : ""
        }${chair.shownAs ? ` · shows as ${escapeHtml(getCharacter(chair.shownAs).name)}` : ""}</p>
        <div class="btn-row">
          <button type="button" class="btn ${chair.used ? "btn-primary" : "btn-ghost"}" data-act="chairused">${
            chair.used ? "Chair ability used" : "Chair ability unused"
          }</button>
          <button type="button" class="btn btn-ghost" data-act="carried">${
            p.carried ? "Character travels with player" : "Character stays on chair"
          }</button>
        </div>
        <label class="grim-field">
          <span>Chair notes</span>
          <input type="text" id="grim-chair-note" class="search-input game-input" value="${escapeHtml(chair.note || "")}" placeholder="Slayer shot day 2…" autocomplete="off">
        </label>
      </div>`
    : "";

  panel.innerHTML = `
    <div class="grim-seat-head">
      <h3>${escapeHtml(playerLabel(p))}</h3>
      <button type="button" class="modal-close" data-act="close" aria-label="Close">✕</button>
    </div>
    ${c.ability ? `<p class="grim-seat-ability">${escapeHtml(c.ability)}</p>` : ""}
    ${
      DISGUISES[p.role]
        ? `<label class="grim-field grim-seat-disguise-pick">
            <span>Thinks they are</span>
            <select id="grim-seat-disguise" class="search-input game-input">${disguiseOptionsHtml(
              p.role,
              new Set([...inPlayIds(), ...game.players.filter((x) => x !== p).map((x) => x.shownAs)]),
              p.shownAs,
              "— Not chosen —"
            )}</select>
          </label>`
        : ""
    }
    ${chairHtml}
    ${jinxesFor(p.role).length ? `<p class="grim-seat-jinx">⚠️ Jinx: ${jinxesFor(p.role).map((j) => escapeHtml(j)).join(" ")}</p>` : ""}

    <div class="btn-row grim-seat-toggles">
      <button type="button" class="btn ${p.dead ? "btn-primary" : "btn-ghost"}" data-act="dead">${p.dead ? "💀 Dead" : "Alive"}</button>
      <button type="button" class="btn btn-ghost" data-act="ghost"${p.dead ? "" : " disabled"}>${p.ghostUsed ? "Ghost vote used" : "Ghost vote ready"}</button>
      <button type="button" class="btn btn-ghost grim-align-${side}" data-act="align">${side === "evil" ? "Evil" : "Good"}${p.alignment ? " *" : ""}</button>
    </div>

    <label class="grim-field">
      <span>Name</span>
      <input type="text" id="grim-seat-name" class="search-input game-input" value="${escapeHtml(p.name)}" autocomplete="off">
    </label>
    <label class="grim-field">
      <span>Character</span>
      <select id="grim-seat-role" class="search-input game-input">${roleOptionsHtml(p.role)}</select>
    </label>
    <label class="grim-field">
      <span>Notes</span>
      <textarea id="grim-seat-note" class="search-input game-input" rows="3" placeholder="Poisoned night 2, told they're the Chef…">${escapeHtml(p.note)}</textarea>
    </label>
    <button type="button" class="btn btn-ghost grim-remove" data-act="remove">Remove from game</button>`;

  const rerender = () => {
    saveGame();
    renderCircle();
  };
  panel.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.act;
      if (act === "close") grimSelected = null;
      if (act === "dead") {
        p.dead = !p.dead;
        if (!p.dead) p.ghostUsed = false;
      }
      if (act === "ghost") p.ghostUsed = !p.ghostUsed;
      if (act === "chairused") chair.used = !chair.used;
      if (act === "carried") {
        p.carried = !p.carried;
        // A good character picked up from the chair becomes the player's own.
        applyChairs();
      }
      if (act === "align") {
        const natural = teamSide(getCharacter(p.role).team);
        p.alignment = playerSide(p) === "good" ? "evil" : "good";
        if (p.alignment === natural) p.alignment = null;
      }
      if (act === "remove") {
        if (!confirm(`Remove ${playerLabel(p)} from the game?`)) return;
        if (chair) game.chairs.splice(seat, 1);
        game.players = game.players.filter((x) => x !== p);
        grimSelected = null;
      }
      rerender();
    });
  });
  const disguiseSel = panel.querySelector("#grim-seat-disguise");
  if (disguiseSel) {
    disguiseSel.addEventListener("change", (e) => {
      p.shownAs = e.target.value || null;
      if (chair && !p.carried) chair.shownAs = p.shownAs;
      rerender();
    });
  }
  panel.querySelector("#grim-seat-name").addEventListener("change", (e) => {
    p.name = e.target.value.trim();
    rerender();
  });
  panel.querySelector("#grim-seat-role").addEventListener("change", (e) => {
    p.role = e.target.value;
    if (!DISGUISES[p.role]) p.shownAs = null;
    p.alignment = null;
    // Musical: changing a good player's character changes their chair's character.
    if (chair && !p.carried) {
      chair.role = p.role;
      chair.shownAs = p.shownAs;
    }
    rerender();
  });
  const chairNote = panel.querySelector("#grim-chair-note");
  if (chairNote) {
    chairNote.addEventListener("input", (e) => {
      chair.note = e.target.value;
      saveGame();
    });
  }
  panel.querySelector("#grim-seat-note").addEventListener("input", (e) => {
    p.note = e.target.value;
    saveGame();
  });
}

function addTraveller() {
  const name = (prompt("Traveller's name") || "").trim();
  if (!name) return;
  const scriptTravellers = scriptRoleIds(gameScript()).filter((id) => getCharacter(id).team === "traveler");
  const all = Object.keys(characters).filter((id) => characters[id].team === "traveler");
  const role = scriptTravellers[0] || all[0] || "unknown";
  const p = makePlayer(role, { name, taken: true });
  game.players.push(p);
  grimSelected = p.id;
  saveGame();
  renderCircle();
  document.getElementById("grim-seat").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------- Musical Chairs: music round ----------

// Chairs that take part in a music round: living players on a chair (not travellers).
function musicChairs() {
  return game.chairs
    .map((_, i) => i)
    .filter((i) => {
      const p = game.players[i];
      return p && !p.dead && getCharacter(p.role).team !== "traveler";
    });
}

function openMusicRound() {
  armedReminder = null;
  swapMode = false;
  grimSelected = null;
  const seats = {};
  musicChairs().forEach((i) => (seats[i] = game.players[i].id));
  musicDraft = { seats };
  renderCircle();
  document.getElementById("grim-music").scrollIntoView({ behavior: "smooth", block: "start" });
}

function shuffleMusicDraft() {
  const chairs = musicChairs();
  const people = chairs.map((i) => game.players[i].id);
  // A plain shuffle: a player may draw the chair they were already in. Forcing
  // a derangement would tell the room "nobody is who they were" every single
  // round, which is a free deduction good should not get.
  const order = shuffle(people);
  chairs.forEach((i, k) => (musicDraft.seats[i] = order[k]));
  renderMusicPanel();
}

function applyMusicRound() {
  const chairs = musicChairs();
  const picked = chairs.map((i) => musicDraft.seats[i]);
  if (picked.some((id) => !id) || new Set(picked).size !== picked.length) return;
  const next = game.players.slice();
  chairs.forEach((i) => {
    const p = playerById(musicDraft.seats[i]);
    if (game.players[i] !== p) {
      p.movedAt = game.clock;
      p.peeked = false; // evil players check too: they learn their new chair's bluff
    }
    next[i] = p;
  });
  game.players = next;
  applyChairs();
  game.rounds.push({
    clock: game.clock,
    label: clockInfo().label,
    seats: game.chairs.map((chair, i) => {
      const p = game.players[i];
      return { chair: i + 1, name: playerLabel(p), role: p.role, carried: p.carried, dead: p.dead };
    }),
  });
  musicDraft = null;
  saveGame();
  const moved = game.players.filter((p) => !p.peeked).length;
  alert(`Seating saved. ${moved} player${moved === 1 ? "" : "s"} changed chairs. Pass the phone round so everyone marked 🎵 can check their new chair.`);
  closeGrimoire();
}

function renderMusicPanel() {
  const panel = document.getElementById("grim-music");
  if (!musicDraft || townSquare || !game.musical) {
    panel.hidden = true;
    return;
  }
  panel.hidden = false;
  const chairs = musicChairs();
  const movers = chairs.map((i) => game.players[i]);
  const picked = chairs.map((i) => musicDraft.seats[i]);
  const dupes = new Set(picked.filter((id, k) => id && picked.indexOf(id) !== k));
  const ready = picked.every(Boolean) && !dupes.size;
  const clock = clockInfo();

  const rows = chairs
    .map((i) => {
      const id = musicDraft.seats[i];
      const stayed = id && id === game.players[i].id;
      const opts =
        `<option value="">— Who sat here? —</option>` +
        movers
          .map((p) => `<option value="${p.id}"${p.id === id ? " selected" : ""}>${escapeHtml(playerLabel(p))}</option>`)
          .join("");
      return `<label class="grim-field music-row${dupes.has(id) ? " clash" : ""}">
        <span>Chair ${i + 1} · ${escapeHtml(getCharacter(game.chairs[i].role).name)}${stayed ? " · same player" : ""}</span>
        <select class="search-input game-input" data-music-chair="${i}">${opts}</select>
      </label>`;
    })
    .join("");

  panel.innerHTML = `
    <div class="grim-seat-head">
      <h3>🎵 Music round</h3>
      <button type="button" class="modal-close" data-music="cancel" aria-label="Close">✕</button>
    </div>
    <p class="setup-lead">Shuffle the seats, then let each player tap their own name on the deal screen to find their new chair and character. Dead players stay put. You can also record a physical scramble by hand below.${
      clock.night ? " ⚠️ It's night: music rounds normally happen at dusk." : ""
    }</p>
    <div class="btn-row">
      <button type="button" class="btn btn-ghost" data-music="shuffle">🎲 Shuffle the seats</button>
    </div>
    ${rows}
    ${dupes.size ? '<p class="grim-seat-jinx">Someone is in two chairs. Fix the highlighted rows.</p>' : ""}
    <div class="btn-row">
      <button type="button" class="btn btn-primary" data-music="apply"${ready ? "" : " disabled"}>Save seating</button>
      <button type="button" class="btn btn-ghost" data-music="cancel">Cancel</button>
    </div>`;

  panel.querySelectorAll("[data-music-chair]").forEach((sel) => {
    sel.addEventListener("change", () => {
      musicDraft.seats[sel.dataset.musicChair] = sel.value;
      renderMusicPanel();
    });
  });
  panel.querySelectorAll("[data-music]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.music;
      if (act === "cancel") {
        musicDraft = null;
        renderMusicPanel();
      }
      if (act === "shuffle") shuffleMusicDraft();
      if (act === "apply") applyMusicRound();
    });
  });
}

// Musical: players who moved at the last dusk and whose new character only acts
// on the first night ("You start knowing…") get that info tonight.
function newToChairSteps() {
  if (!game.musical) return [];
  const order = nightSheet.firstNight || [];
  return game.players
    .filter((p) => !p.carried && !p.dead && p.movedAt === game.clock - 1)
    .map((p) => {
      const id = p.shownAs || p.role;
      const c = getCharacter(id);
      if (!c.firstNightReminder || c.otherNightReminder) return null;
      return {
        id: `new-${p.id}`,
        roleId: id,
        rank: order.indexOf(id),
        name: `${c.name} · new to chair ${game.players.indexOf(p) + 1}`,
        text: `🎵 New to this chair: give their first-night info. ${cleanReminder(c.firstNightReminder)}`,
        actors: [p],
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.rank - b.rank);
}

// ---------- Night order ----------

function renderNightOrder() {
  const pane = document.getElementById("grim-night-list");
  const clock = clockInfo();
  if (!clock.night) {
    pane.innerHTML = `<div class="empty-state"><p>It's day ${clock.number}. Move the clock to Night ${clock.number + 1} to see the wake order.</p></div>`;
    return;
  }
  const first = clock.number === 1;
  // A script may ship its own night order (homebrew characters aren't in the official one).
  const script = gameScript();
  const own = first ? script?.firstNight : script?.otherNight;
  const order = own && own.length ? own : first ? nightSheet.firstNight : nightSheet.otherNight;
  const steps = [];

  order.forEach((id) => {
    if (SPECIAL_STEPS[id]) {
      if ((id === "minioninfo" || id === "demoninfo") && (!first || game.players.length < 7)) return;
      let text = SPECIAL_STEPS[id].text;
      if (id === "demoninfo") {
        if (game.musical) {
          text =
            "Wake the Demon. Show the THESE ARE YOUR MINIONS token and point to all Minions. " +
            "No bluffs: their cover is whatever chair they are sitting on, and it changes every music round.";
        } else if (game.bluffs.length) {
          text += ` Bluffs: ${game.bluffs.map((b) => getCharacter(b).name).join(", ")}.`;
        }
      }
      steps.push({ id, name: SPECIAL_STEPS[id].name, text, actors: [], special: true });
      return;
    }
    const actors = game.players.filter((p) => p.role === id || p.shownAs === id);
    if (!actors.length && !game.fabled.includes(id)) return;
    const c = getCharacter(id);
    const text = first ? c.firstNightReminder : c.otherNightReminder;
    if (!text) return;
    steps.push({ id, name: c.name, text: cleanReminder(text), actors });
  });
  if (!first) {
    const fresh = newToChairSteps();
    const at = steps.length && steps[0].id === "dusk" ? 1 : 0;
    steps.splice(at, 0, ...fresh);
  }

  pane.innerHTML = steps.length
    ? steps
        .map((s) => {
          const done = game.nightDone.includes(s.id);
          const actors = s.actors
            .map((p) => {
              const fake = p.shownAs && p.shownAs === (s.roleId || s.id) ? ` (actually the ${escapeHtml(getCharacter(p.role).name)})` : "";
              return `<span class="night-actor${p.dead ? " dead" : ""}">${escapeHtml(playerLabel(p))}${p.dead ? " 💀" : ""}${fake}</span>`;
            })
            .join("");
          const cards =
            s.id === "minioninfo"
              ? [["demon", "This is the Demon"], ["minions", "These are your Minions"]]
              : s.id === "demoninfo"
                ? game.musical
                  ? [["minions", "These are your Minions"]]
                  : [["minions", "These are your Minions"], ["bluffs", "Not in play"]]
                : [];
          // Characters that mark someone get a pick list on the card itself, so the
          // reminder lands in the grimoire without leaving the night sheet.
          const roleId = s.roleId || s.id;
          const marks = !s.special && characters[roleId] && helperReminderList(roleId).length;
          const cardBtns = s.special
            ? cards.map(([k, label]) => `<button type="button" class="game-chip" data-hcard="${k}">🪧 ${label}</button>`).join("")
            : s.id === "dusk" || s.id === "dawn"
              ? ""
              : `${marks ? `<button type="button" class="game-chip" data-hchoose="${escapeHtml(roleId)}">🎯 Choose a player</button>` : ""}<button type="button" class="game-chip" data-hbuild>🪧 Show a card</button>`;
          return `
          <li class="night-step${done ? " done" : ""}${s.special ? " special" : ""}">
            <label>
              <input type="checkbox" data-step="${escapeHtml(s.id)}"${done ? " checked" : ""}>
              <span class="night-step-body">
                <span class="night-step-name">${escapeHtml(s.name)}</span>
                ${actors ? `<span class="night-actors">${actors}</span>` : ""}
                <span class="night-step-text">${escapeHtml(s.text)}</span>
              </span>
            </label>
            ${cardBtns ? `<div class="night-cards">${cardBtns}</div>` : ""}
          </li>`;
        })
        .join("")
    : '<div class="empty-state"><p>Nobody in play wakes tonight.</p></div>';

  pane.querySelectorAll("[data-hcard]").forEach((b) => b.addEventListener("click", () => showHelperPreset(b.dataset.hcard)));
  pane.querySelectorAll("[data-hbuild]").forEach((b) => b.addEventListener("click", () => openHelperBuilder()));
  pane.querySelectorAll("[data-hchoose]").forEach((b) => b.addEventListener("click", () => showHelperChoose(b.dataset.hchoose)));

  pane.querySelectorAll("[data-step]").forEach((box) => {
    box.addEventListener("change", () => {
      const id = box.dataset.step;
      game.nightDone = box.checked ? [...game.nightDone, id] : game.nightDone.filter((x) => x !== id);
      saveGame();
      box.closest(".night-step").classList.toggle("done", box.checked);
    });
  });
}

// ---------- Votes ----------

function todaysVotes() {
  const day = clockInfo().number;
  return game.votes.filter((v) => v.day === day);
}

function onTheBlock() {
  const votes = todaysVotes().filter((v) => v.count >= v.needed);
  if (!votes.length) return { player: null, tie: false };
  const top = Math.max(...votes.map((v) => v.count));
  const leaders = votes.filter((v) => v.count === top);
  if (leaders.length > 1) return { player: null, tie: true, count: top };
  return { player: playerById(leaders[0].nominee), tie: false, count: top };
}

function renderVotes() {
  const pane = document.getElementById("grim-pane-votes");
  const clock = clockInfo();
  if (clock.night) {
    pane.innerHTML = `<div class="empty-state"><p>Nominations happen during the day. Move the clock to Day ${clock.number}.</p></div>`;
    return;
  }
  const day = clock.number;
  if (!voteDraft) voteDraft = { nominator: "", nominee: "", voters: [] };

  const opts = (filter, selected) =>
    `<option value="">Choose…</option>` +
    game.players
      .filter(filter)
      .map((p) => `<option value="${p.id}"${p.id === selected ? " selected" : ""}>${escapeHtml(playerLabel(p))}${p.dead ? " 💀" : ""}</option>`)
      .join("");

  const voterChips = game.players
    .map((p) => {
      const can = !p.dead || !p.ghostUsed;
      const on = voteDraft.voters.includes(p.id);
      return `<button type="button" class="game-chip vote-chip${on ? " selected" : ""}" data-voter="${p.id}"${can ? "" : " disabled"}>${escapeHtml(playerLabel(p))}${p.dead ? " 👻" : ""}</button>`;
    })
    .join("");

  const needed = votesNeeded();
  const count = voteDraft.voters.length;
  const block = onTheBlock();
  const executed = playerById(game.executions[day]);

  const history = todaysVotes()
    .map((v, i) => {
      const nom = playerById(v.nominator);
      const nee = playerById(v.nominee);
      return `<li><span><strong>${escapeHtml(nom ? playerLabel(nom) : "?")}</strong> nominated <strong>${escapeHtml(
        nee ? playerLabel(nee) : "?"
      )}</strong></span><span class="vote-result${v.count >= v.needed ? " enough" : ""}">${v.count} / ${v.needed}</span>
      <button type="button" class="vote-remove" data-remove-vote="${i}" aria-label="Remove">✕</button></li>`;
    })
    .join("");

  let blockHtml;
  if (executed) blockHtml = `<p class="vote-block">⚰️ Executed today: <strong>${escapeHtml(playerLabel(executed))}</strong></p>`;
  else if (block.player)
    blockHtml = `<p class="vote-block">On the block: <strong>${escapeHtml(playerLabel(block.player))}</strong> (${block.count} votes)</p>
      <button type="button" class="btn btn-primary" id="vote-execute">Execute ${escapeHtml(playerLabel(block.player))}</button>`;
  else if (block.tie) blockHtml = `<p class="vote-block">Tied on ${block.count} votes, so nobody is on the block.</p>`;
  else blockHtml = `<p class="vote-block grim-muted">Nobody is on the block yet.</p>`;

  pane.innerHTML = `
    <div class="card">
      <h3>New nomination</h3>
      <div class="vote-pickers">
        <label class="grim-field"><span>Nominator</span><select id="vote-nominator" class="search-input game-input">${opts((p) => !p.dead, voteDraft.nominator)}</select></label>
        <label class="grim-field"><span>Nominee</span><select id="vote-nominee" class="search-input game-input">${opts(() => true, voteDraft.nominee)}</select></label>
      </div>
      <p class="game-label">Hands raised: <strong class="vote-count${count >= needed ? " enough" : ""}">${count}</strong> · ${needed} needed</p>
      <div class="game-chip-list">${voterChips}</div>
      <div class="btn-row vote-actions">
        <button type="button" class="btn btn-primary" id="vote-record"${voteDraft.nominator && voteDraft.nominee ? "" : " disabled"}>Record vote</button>
        <button type="button" class="btn btn-ghost" id="vote-clear">Clear</button>
      </div>
      <p class="setup-generate-hint">Dead players who vote use up their ghost vote when you record it.</p>
    </div>
    <div class="card">
      <h3>Day ${day}</h3>
      ${history ? `<ul class="vote-history">${history}</ul>` : '<p class="grim-muted">No nominations yet.</p>'}
      ${blockHtml}
    </div>`;

  pane.querySelector("#vote-nominator").addEventListener("change", (e) => {
    voteDraft.nominator = e.target.value;
    renderVotes();
  });
  pane.querySelector("#vote-nominee").addEventListener("change", (e) => {
    voteDraft.nominee = e.target.value;
    renderVotes();
  });
  pane.querySelectorAll("[data-voter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.voter;
      voteDraft.voters = voteDraft.voters.includes(id)
        ? voteDraft.voters.filter((v) => v !== id)
        : [...voteDraft.voters, id];
      renderVotes();
    });
  });
  pane.querySelector("#vote-clear").addEventListener("click", () => {
    voteDraft = null;
    renderVotes();
  });
  pane.querySelector("#vote-record").addEventListener("click", () => {
    voteDraft.voters.forEach((id) => {
      const p = playerById(id);
      if (p && p.dead) p.ghostUsed = true;
    });
    game.votes.push({
      day,
      nominator: voteDraft.nominator,
      nominee: voteDraft.nominee,
      voters: voteDraft.voters.slice(),
      count: voteDraft.voters.length,
      needed,
    });
    voteDraft = null;
    saveGame();
    renderVotes();
  });
  pane.querySelectorAll("[data-remove-vote]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = todaysVotes()[parseInt(btn.dataset.removeVote, 10)];
      game.votes = game.votes.filter((x) => x !== v);
      saveGame();
      renderVotes();
    });
  });
  const exec = pane.querySelector("#vote-execute");
  if (exec) {
    exec.addEventListener("click", () => {
      const p = block.player;
      if (!confirm(`Execute ${playerLabel(p)}?`)) return;
      p.dead = true;
      game.executions[day] = p.id;
      saveGame();
      renderVotes();
    });
  }
}

// ---------- Info: bluffs, Fabled, jinxes ----------

function jinxesFor(id) {
  const inPlay = new Set([...inPlayIds(), ...game.fabled]);
  return Object.entries(jinxData[id] || {})
    .filter(([other]) => inPlay.has(other))
    .map(([other, reason]) => `${getCharacter(other).name}: ${reason}`);
}

function renderInfo() {
  const bluffCard = document.getElementById("grim-bluffs-card");
  if (bluffCard) bluffCard.hidden = !!game.musical;
  const bluffs = document.getElementById("grim-bluffs");
  bluffs.innerHTML = game.bluffs.length
    ? game.bluffs.map((id) => `<span class="grim-bluff">${escapeHtml(getCharacter(id).name)}</span>`).join("")
    : '<span class="grim-muted">No unused good characters left.</span>';

  const fabledAll = Object.keys(characters).filter((id) => characters[id].team === "fabled");
  document.getElementById("grim-fabled").innerHTML =
    (game.fabled
      .map(
        (id) =>
          `<div class="grim-fabled-item"><div><strong>${escapeHtml(getCharacter(id).name)}</strong><p>${escapeHtml(
            getCharacter(id).ability || ""
          )}</p></div><button type="button" class="vote-remove" data-unfable="${escapeHtml(id)}" aria-label="Remove">✕</button></div>`
      )
      .join("") || '<p class="grim-muted">No Fabled in play.</p>') +
    `<select id="grim-fabled-add" class="search-input game-input"><option value="">Add a Fabled…</option>${fabledAll
      .filter((id) => !game.fabled.includes(id))
      .sort((a, b) => getCharacter(a).name.localeCompare(getCharacter(b).name))
      .map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(getCharacter(id).name)}</option>`)
      .join("")}</select>`;

  document.querySelectorAll("[data-unfable]").forEach((btn) => {
    btn.addEventListener("click", () => {
      game.fabled = game.fabled.filter((id) => id !== btn.dataset.unfable);
      saveGame();
      renderInfo();
    });
  });
  document.getElementById("grim-fabled-add").addEventListener("change", (e) => {
    if (!e.target.value) return;
    game.fabled.push(e.target.value);
    saveGame();
    renderInfo();
  });

  // Jinxes between characters on the script; the ones in play first.
  const ids = scriptRoleIds(gameScript());
  const onScript = new Set(ids);
  const inPlay = new Set(inPlayIds());
  const pairs = [];
  ids.forEach((a) => {
    Object.entries(jinxData[a] || {}).forEach(([b, reason]) => {
      if (onScript.has(b) && a < b) pairs.push({ a, b, reason, live: inPlay.has(a) && inPlay.has(b) });
    });
  });
  pairs.sort((x, y) => Number(y.live) - Number(x.live));
  document.getElementById("grim-jinxes").innerHTML = pairs.length
    ? pairs
        .map(
          (j) => `<li class="${j.live ? "live" : ""}"><strong>${escapeHtml(getCharacter(j.a).name)} &amp; ${escapeHtml(
            getCharacter(j.b).name
          )}</strong>${j.live ? ' <span class="badge badge-evil">In play</span>' : ""}<p>${escapeHtml(j.reason)}</p></li>`
        )
        .join("")
    : '<li class="grim-muted">No jinxes on this script.</li>';
  renderSeatingLog();
}

function renderSeatingLog() {
  const card = document.getElementById("grim-seating-card");
  card.hidden = !game.musical;
  if (!game.musical) return;
  const now = {
    label: "Now",
    seats: game.chairs.map((chair, i) => {
      const p = game.players[i];
      return { chair: i + 1, name: playerLabel(p), role: p.role, carried: p.carried, dead: p.dead };
    }),
  };
  const list = [now, ...game.rounds.slice().reverse().map((r) => ({ ...r, label: `After music round · ${r.label}` }))];
  document.getElementById("grim-seating").innerHTML = list
    .map(
      (r) => `<details class="seating-round"${r === now ? " open" : ""}>
        <summary>${escapeHtml(r.label)}</summary>
        <ol class="seating-list">${r.seats
          .map(
            (s) =>
              `<li><span class="seating-chair">${s.chair}</span> ${escapeHtml(s.name)}${s.dead ? " 💀" : ""} · ${escapeHtml(
                getCharacter(s.role).name
              )}${s.carried ? " (evil, on chair)" : ""}</li>`
          )
          .join("")}</ol>
      </details>`
    )
    .join("");
}

function rerollBluffs() {
  rollBluffs();
  saveGame();
  renderInfo();
}

function initGrimoire() {
  document.querySelectorAll("[data-grim-tab]").forEach((btn) => {
    btn.addEventListener("click", () => setGrimTab(btn.dataset.grimTab));
  });
  loadGrimoireData();
}

initGrimoire();
