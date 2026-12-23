import {
  nextQuestion,
  addScore,
  applyProgress,
  cleanName,
  createModel,
  emptyProgress,
  buildRound,
  filterModel,
  pointsFor,
  summarize,
} from "./engine.js";

const STORE = {
  progress: "songs3-progress-v1",
  scores: "songs3-scores-v1",
  settings: "songs3-settings-v1",
};

const ROUND_LENGTH = 10;
let timerGen = 0;

const state = {
  model: null,
  mode: "kanji",
  song: "all",
  seconds: 0,
  progress: emptyProgress(),
  scores: [],
  round: null,
};

const $ = (id) => document.getElementById(id);

function readStore(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

async function boot() {
  const response = await fetch(new URL("../data/study.json", import.meta.url));
  if (!response.ok) throw new Error("missing study file");
  state.model = createModel(await response.json());
  state.progress = normalizeProgress(readStore(STORE.progress, emptyProgress()));
  state.scores = readStore(STORE.scores, []);
  const settings = readStore(STORE.settings, {});
  if (["kanji", "word", "sentence", "mixed"].includes(settings.mode)) state.mode = settings.mode;
  if (["all", ...state.model.meta.songs.map((song) => song.id)].includes(settings.song)) state.song = settings.song;
  if ([0, 60, 90].includes(settings.seconds)) state.seconds = settings.seconds;
  $("loading").hidden = true;
  $("home").hidden = false;
  paintHome();
  bind();
}

function normalizeProgress(value) {
  return {
    kanji: value?.kanji || {},
    words: value?.words || {},
    sentences: value?.sentences || {},
  };
}

function bind() {
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => {
      state.mode = button.dataset.mode;
      saveSettings();
      paintHome();
    });
  }
  for (const button of document.querySelectorAll("[data-song]")) {
    button.addEventListener("click", () => {
      state.song = button.dataset.song;
      saveSettings();
      paintHome();
    });
  }
  $("mix-all").addEventListener("click", () => {
    state.song = "all";
    state.mode = "mixed";
    saveSettings();
    startRound();
  });
  for (const button of document.querySelectorAll("[data-seconds]")) {
    button.addEventListener("click", () => {
      state.seconds = Number(button.dataset.seconds);
      saveSettings();
      paintHome();
    });
  }
  $("start").addEventListener("click", startRound);
  $("next").addEventListener("click", onNext);
  $("pause").addEventListener("click", togglePause);
  $("end").addEventListener("click", () => {
    if (state.round && state.round.phase !== "done") finish();
  });
  $("again").addEventListener("click", () => show("home"));
  $("save-score").addEventListener("click", saveScore);
  $("name").form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveScore();
  });
  document.addEventListener("keydown", (event) => {
    if (!state.round || state.round.phase !== "ask") return;
    const index = Number(event.key) - 1;
    if (index >= 0 && index < 4) {
      const button = $("choices").querySelectorAll("button")[index];
      if (button) button.click();
    }
  });
}

function saveSettings() {
  writeStore(STORE.settings, { mode: state.mode, song: state.song, seconds: state.seconds });
}

function songInfo(id) {
  return state.model.meta.songs.find((song) => song.id === id);
}

function songLabel(id) {
  if (id === "all") return "All songs";
  return songInfo(id)?.short || id;
}

function songNames(ids) {
  return (ids || []).map((id) => songLabel(id)).join(" · ");
}

function view() {
  return filterModel(state.model, state.song);
}

function paintHome() {
  const about = $("about-songs");
  about.replaceChildren();
  for (const song of state.model.meta.songs) {
    const block = document.createElement("div");
    block.className = "song-about";
    const title = document.createElement("h3");
    title.lang = "ja";
    title.textContent = song.title + " · " + song.artist;
    const credit = document.createElement("p");
    credit.className = "quiet";
    credit.textContent = song.credit;
    const story = document.createElement("p");
    story.textContent = song.summary;
    block.append(title, credit, story);
    about.append(block);
  }
  for (const button of document.querySelectorAll("[data-song]")) {
    button.setAttribute("aria-pressed", String(button.dataset.song === state.song));
  }
  for (const button of document.querySelectorAll("[data-mode]")) {
    const on = button.dataset.mode === state.mode;
    button.setAttribute("aria-pressed", String(on));
  }
  for (const button of document.querySelectorAll("[data-seconds]")) {
    const on = Number(button.dataset.seconds) === state.seconds;
    button.setAttribute("aria-pressed", String(on));
  }
  const mixAll = state.song === "all" && state.mode === "mixed";
  $("mix-all").setAttribute("aria-pressed", String(mixAll));
  const scope = state.song === "all" ? "all three songs" : songLabel(state.song);
  const what = state.mode === "mixed" ? "kanji, words and sentences" : modeLabel(state.mode).toLowerCase();
  const clock = state.seconds ? "The clock runs for " + state.seconds + " seconds." : "No clock. " + ROUND_LENGTH + " questions.";
  $("length-note").textContent = (mixAll ? "Mix all songs: " : "") + what[0].toUpperCase() + what.slice(1) + " from " + scope + ", spread evenly. " + clock;
  $("progress-title").textContent = "Progress · " + songLabel(state.song);
  $("board-title").textContent = "Scoreboard · " + songLabel(state.song);
  paintProgress($("home-progress"));
  paintBoard($("home-board"));
}

function paintProgress(node) {
  const totals = summarize(view(), state.progress);
  node.replaceChildren();
  for (const [label, row] of [["Kanji", totals.kanji], ["Words", totals.words], ["Sentences", totals.sentences]]) {
    const item = document.createElement("li");
    const name = document.createElement("span");
    name.textContent = label;
    const detail = document.createElement("span");
    detail.textContent = `${row.learned} learned · ${row.seen} seen · ${row.total}`;
    item.append(name, detail);
    node.append(item);
  }
}

function paintBoard(node) {
  node.replaceChildren();
  const modes = ["kanji", "word", "sentence", "mixed"];
  for (const mode of modes) {
    const rows = state.scores.filter((entry) => entry.mode === mode && (entry.song || "all") === state.song).slice(0, 3);
    const block = document.createElement("div");
    const heading = document.createElement("h3");
    heading.textContent = state.song === "all" && mode === "mixed" ? "Mixed · mix all songs" : modeLabel(mode);
    block.append(heading);
    if (!rows.length) {
      const empty = document.createElement("p");
      empty.className = "quiet";
      empty.textContent = "No score yet.";
      block.append(empty);
    } else {
      const list = document.createElement("ol");
      for (const entry of rows) {
        const item = document.createElement("li");
        item.textContent = `${entry.name} · ${entry.score}`;
        list.append(item);
      }
      block.append(list);
    }
    node.append(block);
  }
}

function startRound() {
  state.round = {
    mode: state.mode,
    song: state.song,
    seconds: state.seconds,
    remainingMs: state.seconds * 1000,
    lastTick: performance.now(),
    asked: 0,
    correct: 0,
    score: 0,
    streak: 0,
    phase: "ask",
    recent: [],
    wrongs: [],
    paused: false,
    current: null,
    queue: [],
    index: 0,
  };
  if (state.seconds === 0) {
    state.round.queue = buildRound(state.model, {
      mode: state.mode,
      song: state.song,
      count: ROUND_LENGTH,
      progress: state.progress,
    });
  }
  $("pause").hidden = state.seconds === 0;
  $("pause").textContent = "Pause";
  show("play");
  ask();
  tick(++timerGen);
}

function ask() {
  const round = state.round;
  let question;
  if (!round.seconds) {
    question = round.queue[round.index] || null;
    round.index += 1;
  } else {
    question = nextQuestion(filterModel(state.model, round.song), {
      mode: round.mode,
      progress: state.progress,
      recent: round.recent,
    });
  }
  if (!question) {
    finish();
    return;
  }
  round.current = question;
  round.phase = "ask";
  round.recent.push(question.itemKey);
  if (round.recent.length > 8) round.recent.shift();
  round.lastTick = performance.now();
  renderQuestion(question);
}

function renderQuestion(question) {
  $("badge").textContent = modeLabel(question.mode);
  $("source").hidden = question.mode !== "sentence";
  $("source").textContent = question.source === "snippet" ? "Song snippet" : "Original sentence";
  const tag = $("song-tag");
  tag.textContent = songNames(question.songs);
  tag.hidden = !question.songs?.length;
  $("prompt").textContent = question.prompt;
  const body = $("body");
  body.replaceChildren();
  if (question.mode === "kanji") {
    const hero = document.createElement("p");
    hero.className = "hero";
    hero.lang = "ja";
    hero.textContent = question.glyph;
    const word = document.createElement("p");
    word.className = "word";
    word.lang = "ja";
    appendHighlighted(word, question.word, question.glyph);
    body.append(hero, word);
  } else if (question.mode === "word") {
    const line = document.createElement("p");
    line.className = question.kind === "reverse" ? "meaning-line" : "word";
    line.lang = question.kind === "reverse" ? "en" : "ja";
    line.textContent = question.kind === "reverse" ? question.meaning : question.word;
    body.append(line);
  } else {
    const line = document.createElement("p");
    line.className = "sentence";
    line.lang = "ja";
    for (const part of question.parts) {
      if (part.t === question.target && part.r) {
        const mark = document.createElement("span");
        mark.className = "target";
        mark.textContent = part.t;
        line.append(mark);
      } else if (part.r) {
        const ruby = document.createElement("ruby");
        ruby.textContent = part.t;
        const rt = document.createElement("rt");
        rt.textContent = part.r;
        ruby.append(rt);
        line.append(ruby);
      } else {
        line.append(document.createTextNode(part.t));
      }
    }
    body.append(line);
  }
  const choices = $("choices");
  choices.replaceChildren();
  question.choices.forEach((choice, index) => {
    const button = document.createElement("button");
    button.type = "button";
    const english = question.kind === "meaning";
    button.className = english ? "choice" : "choice ja";
    button.lang = english ? "en" : "ja";
    button.textContent = choice;
    button.addEventListener("click", () => answer(index));
    choices.append(button);
  });
  $("extra").hidden = true;
  $("extra").replaceChildren();
  $("next").hidden = true;
  paintHud();
}

function appendHighlighted(node, word, glyph) {
  const at = word.indexOf(glyph);
  if (at < 0) {
    node.textContent = word;
    return;
  }
  node.append(document.createTextNode(word.slice(0, at)));
  const mark = document.createElement("span");
  mark.className = "target";
  mark.textContent = glyph;
  node.append(mark, document.createTextNode(word.slice(at + glyph.length)));
}

function answer(index) {
  const round = state.round;
  if (!round || round.phase !== "ask") return;
  const question = round.current;
  const picked = question.choices[index];
  const correct = picked === question.answer;
  const scored = pointsFor({ correct, streak: round.streak });
  round.streak = scored.streak;
  round.score += scored.gained;
  round.asked += 1;
  if (correct) round.correct += 1;
  else rememberMiss(question);
  state.progress = applyProgress(state.progress, question, correct);
  writeStore(STORE.progress, state.progress);
  round.phase = "feedback";
  paintFeedback(question, picked, correct, scored.gained);
  paintHud();
}

function rememberMiss(question) {
  const round = state.round;
  if (round.wrongs.some((item) => item.key === question.itemKey)) return;
  round.wrongs.push({
    key: question.itemKey,
    label: question.mode === "kanji" && question.word !== question.glyph
      ? `${question.glyph} · ${question.word}`
      : (question.glyph || question.reveal.word),
    answer: question.mode === "kanji" ? question.answer : question.reveal.reading,
    meaning: question.reveal.meaning,
    songs: question.songs,
  });
}

function paintFeedback(question, picked, correct, gained) {
  for (const button of $("choices").querySelectorAll("button")) {
    button.disabled = true;
    if (button.textContent === question.answer) button.classList.add("is-right");
    else if (button.textContent === picked) button.classList.add("is-miss");
  }
  const extra = $("extra");
  extra.hidden = false;
  extra.replaceChildren();
  const message = document.createElement("p");
  message.className = correct ? "good" : "miss";
  message.textContent = correct ? `Yes. +${gained}` : "Not this one.";
  extra.append(message);
  const line = document.createElement("p");
  line.className = "reveal";
  line.lang = "ja";
  line.textContent = question.mode === "kanji"
    ? `${question.glyph} · ${question.answer} · ${question.reveal.meaning}`
    : [question.reveal.word, question.reveal.reading, question.reveal.meaning].filter(Boolean).join(" · ");
  extra.append(line);
  if (question.mode === "kanji") {
    const wordLine = document.createElement("p");
    wordLine.className = "reveal";
    wordLine.lang = "ja";
    wordLine.textContent = `${question.reveal.word} · ${question.reveal.reading}`;
    extra.append(wordLine);
  }
  if (question.reveal.on?.length || question.reveal.kun?.length) {
    const readings = document.createElement("p");
    readings.className = "readings";
    const parts = [];
    for (const value of question.reveal.kun) parts.push(`${value} (kun)`);
    for (const value of question.reveal.on) parts.push(`${value} (on)`);
    readings.textContent = parts.join(" · ");
    extra.append(readings);
  }
  if (question.reveal.note) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = question.reveal.note;
    extra.append(note);
  }
  if (question.reveal.english) {
    const english = document.createElement("p");
    english.className = "english";
    english.textContent = question.reveal.english;
    extra.append(english);
  }
  const next = $("next");
  next.hidden = false;
  next.textContent = roundOverAfterThis() ? "See the score" : "Next";
  next.focus();
}

function roundOverAfterThis() {
  const round = state.round;
  if (!round.seconds) return round.asked >= ROUND_LENGTH;
  return round.remainingMs <= 0;
}

function onNext() {
  const round = state.round;
  if (!round || round.phase !== "feedback") return;
  if (roundOverAfterThis()) finish();
  else ask();
}

function finish() {
  if (state.round) state.round.phase = "done";
  show("results");
  const round = state.round;
  $("result-title").textContent = `${round.score} points`;
    const mixAllRound = round.song === "all" && round.mode === "mixed";
  $("result-detail").textContent = round.correct + " of " + round.asked + " right · " + modeLabel(round.mode) + " · " + (mixAllRound ? "Mix all songs" : songLabel(round.song));
  $("result-progress-title").textContent = "Progress · " + songLabel(round.song);
  const list = $("missed");
  list.replaceChildren();
  if (!round.wrongs.length) {
    const item = document.createElement("li");
    item.textContent = "Nothing missed this round.";
    list.append(item);
  } else {
    for (const miss of round.wrongs) {
      const item = document.createElement("li");
      item.lang = "ja";
      item.textContent = `${miss.label} · ${miss.answer} · ${miss.meaning} · ${songNames(miss.songs)}`;
      list.append(item);
    }
  }
  paintProgress($("result-progress"));
  $("name").value = "";
  $("save-note").textContent = "";
}

function saveScore() {
  const name = cleanName($("name").value);
  if (!name || !state.round) {
    $("save-note").textContent = "Type a short name first.";
    return;
  }
  state.scores = addScore(state.scores, {
    name,
    score: state.round.score,
    mode: state.round.mode,
    song: state.round.song,
    correct: state.round.correct,
    asked: state.round.asked,
    at: Date.now(),
  });
  writeStore(STORE.scores, state.scores);
  $("save-note").textContent = "Saved.";
  paintBoard($("home-board"));
}

function togglePause() {
  const round = state.round;
  if (!round || round.phase === "done") return;
  if (!round.paused) bankTime();
  round.paused = !round.paused;
  round.lastTick = performance.now();
  $("pause").textContent = round.paused ? "Resume" : "Pause";
}

function tick(gen) {
  const round = state.round;
  if (gen !== timerGen || !round || round.phase === "done" || !round.seconds) return;
  if (!round.paused && round.phase === "ask") {
    bankTime();
    if (round.remainingMs <= 0) {
      round.remainingMs = 0;
      paintHud();
      finish();
      return;
    }
  } else {
    round.lastTick = performance.now();
  }
  paintHud();
  window.setTimeout(() => tick(gen), 200);
}

function bankTime() {
  const round = state.round;
  const now = performance.now();
  round.remainingMs = Math.max(0, round.remainingMs - (now - round.lastTick));
  round.lastTick = now;
}

function paintHud() {
  const round = state.round;
  if (!round) return;
  $("score").textContent = `Score ${round.score}`;
  $("streak").textContent = `Streak ${round.streak}`;
  if (!round.seconds) {
    $("clock").textContent = `${round.asked} / ${ROUND_LENGTH}`;
  } else {
    const total = Math.ceil(round.remainingMs / 1000);
    $("clock").textContent = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  }
}

function show(name) {
  $("home").hidden = name !== "home";
  $("play").hidden = name !== "play";
  $("results").hidden = name !== "results";
  if (name === "home") paintHome();
}

function modeLabel(mode) {
  if (mode === "word") return "Words";
  if (mode === "sentence") return "Sentences";
  if (mode === "mixed") return "Mixed";
  return "Kanji";
}

boot().catch(() => {
  $("loading").hidden = true;
  $("error").hidden = false;
});
