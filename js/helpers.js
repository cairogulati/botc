// Helper cards: the Storyteller's info tokens ("This is the Demon", "These characters
// are not in play", "You are"…) shown full screen on the phone, with the players,
// characters or number on the card, so there's no need to point.
// Relies on globals from app.js, game.js and grimoire.js.

const HELPER_TITLES = [
  "This is the Demon",
  "These are your Minions",
  "These characters are not in play",
  "You are",
  "This player is",
  "This character selected you",
  "Your number is",
  "Yes",
  "No",
  "Did you nominate today?",
  "Did you vote today?",
  "Use your ability?",
  "Choose a player",
  "Choose a character",
  "You are good",
  "You are evil",
];

let helperDraft = null; // { title, custom, players: [id], chars: [roleId], number }

function playersOnTeam(team) {
  return game.players.filter((p) => getCharacter(p.role).team === team);
}

// Pre-filled cards for the first-night Minion and Demon info steps.
function helperPreset(kind) {
  const ids = (list) => list.map((p) => p.id);
  if (kind === "demon") return { title: "This is the Demon", players: ids(playersOnTeam("demon")) };
  if (kind === "minions") return { title: "These are your Minions", players: ids(playersOnTeam("minion")) };
  if (kind === "bluffs") return { title: "These characters are not in play", chars: [...game.bluffs] };
  return {};
}

function showHelperPreset(kind) {
  showHelperCard({ players: [], chars: [], number: null, custom: "", ...helperPreset(kind) });
}

// ---------- Builder ----------

function openHelperBuilder(preset = {}) {
  helperDraft = { title: HELPER_TITLES[0], custom: "", players: [], chars: [], number: null, ...preset };
  renderHelperBuilder();
  document.getElementById("helper-builder").classList.add("show");
  document.body.style.overflow = "hidden";
}

function closeHelperBuilder() {
  document.getElementById("helper-builder").classList.remove("show");
  document.body.style.overflow = "";
}

function helperCharOptions() {
  const ids = new Set([...scriptRoleIds(gameScript()), ...inPlayIds(), ...game.bluffs]);
  return [...ids].filter((id) => characters[id]).sort((a, b) => getCharacter(a).name.localeCompare(getCharacter(b).name));
}

function renderHelperBuilder() {
  const d = helperDraft;
  const body = document.getElementById("helper-builder-body");
  const chip = (label, on, attrs) => `<button type="button" class="game-chip${on ? " selected" : ""}" ${attrs}>${label}</button>`;

  body.innerHTML = `
    <p class="game-label">Card</p>
    <div class="game-chip-list">
      ${HELPER_TITLES.map((t) => chip(escapeHtml(t), !d.custom && d.title === t, `data-h-title="${escapeHtml(t)}"`)).join("")}
    </div>
    <input type="text" id="helper-custom" class="search-input game-input" placeholder="…or type your own text" value="${escapeHtml(d.custom)}" maxlength="60">

    <p class="game-label">Players</p>
    <div class="game-chip-list">
      ${game.players.map((p) => chip(escapeHtml(playerLabel(p)), d.players.includes(p.id), `data-h-player="${p.id}"`)).join("")}
    </div>

    <p class="game-label">Characters</p>
    <div class="game-chip-list">
      ${d.chars.map((id) => chip(`${escapeHtml(getCharacter(id).name)} ✕`, true, `data-h-unchar="${escapeHtml(id)}"`)).join("")}
    </div>
    <select id="helper-char-add" class="search-input game-input">
      <option value="">Add a character…</option>
      ${helperCharOptions()
        .filter((id) => !d.chars.includes(id))
        .map((id) => `<option value="${escapeHtml(id)}">${escapeHtml(getCharacter(id).name)}</option>`)
        .join("")}
    </select>

    <p class="game-label">Number</p>
    <div class="game-chip-list">
      ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => chip(String(n), d.number === n, `data-h-num="${n}"`)).join("")}
    </div>`;

  body.querySelectorAll("[data-h-title]").forEach((b) =>
    b.addEventListener("click", () => {
      d.title = b.dataset.hTitle;
      d.custom = "";
      Object.assign(d, prefillFor(d.title, d));
      renderHelperBuilder();
    })
  );
  body.querySelector("#helper-custom").addEventListener("input", (e) => {
    d.custom = e.target.value;
    body.querySelectorAll("[data-h-title]").forEach((b) => b.classList.toggle("selected", !d.custom && b.dataset.hTitle === d.title));
  });
  body.querySelectorAll("[data-h-player]").forEach((b) =>
    b.addEventListener("click", () => {
      const id = b.dataset.hPlayer;
      d.players = d.players.includes(id) ? d.players.filter((x) => x !== id) : [...d.players, id];
      b.classList.toggle("selected");
    })
  );
  body.querySelectorAll("[data-h-unchar]").forEach((b) =>
    b.addEventListener("click", () => {
      d.chars = d.chars.filter((x) => x !== b.dataset.hUnchar);
      renderHelperBuilder();
    })
  );
  body.querySelector("#helper-char-add").addEventListener("change", (e) => {
    if (e.target.value) d.chars.push(e.target.value);
    renderHelperBuilder();
  });
  body.querySelectorAll("[data-h-num]").forEach((b) =>
    b.addEventListener("click", () => {
      const n = parseInt(b.dataset.hNum, 10);
      d.number = d.number === n ? null : n;
      renderHelperBuilder();
    })
  );
}

// Picking a Demon/Minion/bluff card fills in the obvious answer if nothing is chosen yet.
function prefillFor(title, d) {
  if (title === "This is the Demon" && !d.players.length) return helperPreset("demon");
  if (title === "These are your Minions" && !d.players.length) return helperPreset("minions");
  if (title === "These characters are not in play" && !d.chars.length) return helperPreset("bluffs");
  return {};
}

function showHelperFromBuilder() {
  closeHelperBuilder();
  showHelperCard(helperDraft);
}

// ---------- Full-screen card ----------

function showHelperCard(d) {
  const title = (d.custom || d.title || "").trim();
  const evil = /evil|demon|minion/i.test(title) && !/not in play/i.test(title);
  const players = (d.players || []).map(playerById).filter(Boolean);
  const chars = (d.chars || []).map(getCharacter);
  const el = document.getElementById("helper-show");
  el.className = `helper-show show${evil ? " helper-evil" : ""}${/^you are good$/i.test(title) ? " helper-good" : ""}`;
  el.innerHTML = `
    <button type="button" class="modal-close helper-x" aria-label="Close">✕</button>
    <div class="helper-card">
      <p class="helper-title">${escapeHtml(title)}</p>
      ${players.length ? `<div class="helper-players">${players.map((p) => `<span>${escapeHtml(playerLabel(p))}</span>`).join("")}</div>` : ""}
      ${
        chars.length
          ? `<div class="helper-chars">${chars
              .map((c) => `<span class="helper-char helper-char-${teamSide(c.team)}">${escapeHtml(c.name)}</span>`)
              .join("")}</div>`
          : ""
      }
      ${d.number !== null && d.number !== undefined ? `<div class="helper-number">${d.number}</div>` : ""}
    </div>
    <button type="button" class="btn btn-ghost helper-close">Done</button>`;
  document.body.style.overflow = "hidden";
  el.querySelectorAll(".helper-close, .helper-x").forEach((b) => b.addEventListener("click", hideHelperCard));
}

function hideHelperCard() {
  const el = document.getElementById("helper-show");
  el.className = "helper-show";
  el.innerHTML = "";
  document.body.style.overflow = "";
}

// ---------- "Choose a player" card ----------
// For characters that mark someone (Witch → Cursed, Monk → Safe, Exorcist →
// Chosen…). The card shows the player list, and tapping a name writes the
// reminder straight into the grimoire, so there is no trip back to the circle.

let chooseDraft = null; // { roleId, text }

function helperReminderList(roleId) {
  const c = characters[roleId] ? getCharacter(roleId) : null;
  if (!c) return [];
  return [...new Set([...(c.reminders || []), ...(c.remindersGlobal || [])])];
}

function hasReminder(p, roleId, text) {
  return (p.reminders || []).some((r) => r.from === roleId && r.text === text);
}

function showHelperChoose(roleId) {
  const list = helperReminderList(roleId);
  if (!list.length) return openHelperBuilder();
  chooseDraft = { roleId, text: list[0], target: null };
  renderHelperChoose();
}

function toggleChooseReminder(pid) {
  const { roleId, text } = chooseDraft;
  const p = playerById(pid);
  if (!p) return;
  const i = (p.reminders || []).findIndex((r) => r.from === roleId && r.text === text);
  if (i >= 0) p.reminders.splice(i, 1);
  else p.reminders.push({ from: roleId, text });
  saveGame();
  renderCircle();
  renderHelperChoose();
}

function renderHelperChoose() {
  const { roleId, text } = chooseDraft;
  const c = getCharacter(roleId);
  const list = helperReminderList(roleId);
  const placed = game.players.filter((p) => hasReminder(p, roleId, text)).length;
  const el = document.getElementById("helper-show");
  el.className = `helper-show show${teamSide(c.team) === "evil" ? " helper-evil" : ""}`;
  el.innerHTML = `
    <button type="button" class="modal-close helper-x" aria-label="Close">✕</button>
    <div class="helper-card helper-choose">
      <p class="helper-title">${chooseDraft.text === "Dead" ? "Choose a player to kill" : "Choose a player"}</p>
      <p class="helper-choose-sub">${escapeHtml(c.name)}${placed ? ` · ${placed} marked` : ""}</p>
      ${chooseDraft.target ? killVerdictHtml() : ""}
      ${
        list.length > 1
          ? `<div class="helper-rem-row">${list
              .map(
                (t) =>
                  `<button type="button" class="game-chip${t === text ? " selected" : ""}" data-h-rem="${escapeHtml(t)}">${escapeHtml(t)}</button>`
              )
              .join("")}</div>`
          : ""
      }
      <div class="helper-pick-list">
        ${game.players
          .map((p) => {
            const on = hasReminder(p, roleId, text);
            return `<button type="button" class="helper-pick${on ? " picked" : ""}${p.dead ? " dead" : ""}" data-h-pick="${p.id}">
              <span class="helper-pick-name">${escapeHtml(playerLabel(p))}${p.dead ? " 💀" : ""}</span>
              <span class="helper-pick-mark">${on ? `✓ ${escapeHtml(text)}` : ""}</span>
            </button>`;
          })
          .join("")}
      </div>
    </div>
    <button type="button" class="btn btn-ghost helper-close">Done</button>`;
  document.body.style.overflow = "hidden";
  el.querySelectorAll(".helper-close, .helper-x").forEach((b) => b.addEventListener("click", hideHelperCard));
  el.querySelectorAll("[data-h-rem]").forEach((b) =>
    b.addEventListener("click", () => {
      chooseDraft.text = b.dataset.hRem;
      chooseDraft.target = null;
      renderHelperChoose();
    })
  );
  el.querySelectorAll("[data-h-pick]").forEach((b) =>
    b.addEventListener("click", () => {
      if (chooseDraft.text === "Dead") {
        chooseDraft.target = b.dataset.hPick;
        renderHelperChoose();
      } else {
        toggleChooseReminder(b.dataset.hPick);
      }
    })
  );
  el.querySelectorAll("[data-h-kill]").forEach((b) =>
    b.addEventListener("click", () => resolveKill(b.dataset.hKill === "1"))
  );
}

// ---------- Kill cards ----------
// When the reminder is "Dead" the card becomes a kill card: pick a target and
// the app lists every reason they might survive. It never decides — a poisoned
// Monk still shows a Safe token, Vortox rewrites what "might die" means, and
// half the demons say "might". The Storyteller rules; this only stops you
// forgetting the Soldier at one in the morning.

function impaired(p) {
  return (p.reminders || []).some((r) => r.text === "Poisoned" || r.text === "Drunk");
}

function killNotes(target, roleId) {
  const notes = [];
  if (target.dead) notes.push("Already dead.");
  (target.reminders || []).forEach((r) => {
    if (r.text !== "Safe" && r.text !== "Cannot Die") return;
    const src = r.from ? getCharacter(r.from).name : "Custom";
    const owner = game.players.find((p) => p.role === r.from);
    const why = owner && impaired(owner)
      ? ` — but the ${src} is impaired, so it may not work`
      : "";
    notes.push(`Has ${r.text} from the ${src}${why}.`);
  });
  const self = {
    soldier: "Soldier — safe from the Demon.",
    sailor: "Sailor — cannot die.",
    tealady: "Tea Lady — neighbours can't die if both are good.",
    mayor: "Mayor — you may move this death to another player.",
  }[target.role];
  if (self) notes.push(self + (impaired(target) ? " (they are poisoned or drunk)" : ""));
  if (target.role === "fool" && !(target.reminders || []).some((r) => r.from === "fool"))
    notes.push("Fool — the first time they die, they don't.");
  const exorcised = game.players.find(
    (p) =>
      (p.reminders || []).some((r) => r.from === "exorcist" && r.text === "Chosen") &&
      getCharacter(p.role).team === "demon"
  );
  if (exorcised && getCharacter(roleId).team === "demon")
    notes.push(`The Exorcist chose ${playerLabel(exorcised)} tonight — that Demon does not wake.`);
  return notes;
}

function resolveKill(dies) {
  const { roleId, target } = chooseDraft;
  const p = playerById(target);
  if (p) {
    if (dies) {
      p.dead = true;
      if (!hasReminder(p, roleId, "Dead")) p.reminders.push({ from: roleId, text: "Dead" });
    } else {
      p.dead = false;
      p.ghostUsed = false;
      const i = (p.reminders || []).findIndex((r) => r.from === roleId && r.text === "Dead");
      if (i >= 0) p.reminders.splice(i, 1);
    }
    saveGame();
    renderCircle();
  }
  chooseDraft.target = null;
  renderHelperChoose();
}

function killVerdictHtml() {
  const p = playerById(chooseDraft.target);
  if (!p) return "";
  const notes = killNotes(p, chooseDraft.roleId);
  return `
    <div class="helper-verdict">
      <p class="helper-verdict-name">${escapeHtml(playerLabel(p))}</p>
      ${
        notes.length
          ? `<ul class="helper-verdict-notes">${notes.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>`
          : `<p class="helper-verdict-clear">Nothing is protecting them.</p>`
      }
      <div class="helper-verdict-btns">
        <button type="button" class="btn btn-primary" data-h-kill="1">${p.dead ? "Keep dead" : "\u{1F480} They die"}</button>
        <button type="button" class="btn btn-ghost" data-h-kill="0">${p.dead ? "Bring back" : "They survive"}</button>
      </div>
    </div>`;
}
