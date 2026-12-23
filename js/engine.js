// Study questions for three songs. No DOM, no storage, no network.

const HAN = /\p{Script=Han}/u;

export const LEARNED_AT = 3;

export function tidyReading(raw) {
  if (!raw) return "";
  const stripped = String(raw).replace(/[()（）\-−]/g, "").trim();
  let out = "";
  for (const ch of stripped) {
    const code = ch.codePointAt(0);
    out += code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
  }
  return out;
}

function formsOf(list) {
  const out = [];
  for (const raw of list || []) {
    const tidy = tidyReading(raw);
    if (tidy) out.push(tidy);
    const stem = tidyReading(String(raw).split(/[(（]/)[0]);
    if (stem) out.push(stem);
  }
  return out;
}

export function createModel(data) {
  const kanji = data.kanji.map((entry) => ({
    ...entry,
    key: `k:${entry.kanji}`,
    valid: unique([
      entry.example.answer,
      entry.example.reading,
      ...formsOf(entry.on),
      ...formsOf(entry.kun),
    ]),
  }));
  const words = data.words.map((entry) => ({ ...entry, key: `w:${entry.word}` }));
  const sentences = data.sentences.map((entry) => ({
    ...entry,
    key: `s:${entry.id}`,
    text: entry.parts.map((part) => part.t).join(""),
  }));
  return {
    meta: data.meta,
    kanji,
    words,
    sentences,
    byKanji: new Map(kanji.map((entry) => [entry.kanji, entry])),
    byWord: new Map(words.map((entry) => [entry.word, entry])),
  };
}

export function nextQuestion(model, options) {
  const rng = options.rng || Math.random;
  const recent = options.recent || [];
  const kind = options.mode === "mixed" ? pick(["kanji", "word", "sentence"], rng) : options.mode;
  const pool = kind === "kanji" ? model.kanji : kind === "word" ? model.words : model.sentences;
  const item = pickWeighted(pool, options.progress, recent, rng);
  if (!item) return null;
  if (kind === "kanji") return kanjiQuestion(model, item, rng);
  if (kind === "word") return wordQuestion(model, item, rng);
  return sentenceQuestion(model, item, rng);
}

export function kanjiQuestion(model, entry, rng = Math.random) {
  const answer = entry.example.answer;
  if (!answer || !entry.example.reading.includes(answer)) {
    throw new Error(`${entry.kanji}: ${entry.example.word} (${entry.example.reading}) does not use ${answer}`);
  }
  return {
    itemKey: entry.key,
    mode: "kanji",
    kind: "reading",
    prompt: "How is the highlighted kanji read in this word?",
    answer,
    choices: choices(answer, entry.valid, poolReadings(model), rng),
    glyph: entry.kanji,
    word: entry.example.word,
    songs: entry.songs,
    reveal: {
      meaning: entry.meaning,
      word: entry.example.word,
      reading: entry.example.reading,
      note: entry.note,
      on: entry.on.map(tidyReading),
      kun: entry.kun.map(tidyReading),
    },
  };
}

function wordQuestion(model, entry, rng) {
  const kind = pick(["reading", "meaning", "reverse"], rng);
  if (kind === "reading") {
    return {
      itemKey: entry.key,
      mode: "word",
      kind,
      prompt: "How do you read this word?",
      answer: entry.reading,
      choices: choices(entry.reading, [entry.reading], model.words.map((item) => item.reading), rng),
      word: entry.word,
      songs: entry.songs,
      reveal: { meaning: entry.meaning, reading: entry.reading, word: entry.word },
    };
  }
  if (kind === "meaning") {
    return {
      itemKey: entry.key,
      mode: "word",
      kind,
      prompt: "What does this word mean?",
      answer: entry.meaning,
      choices: choices(entry.meaning, [entry.meaning], model.words.map((item) => item.meaning), rng),
      word: entry.word,
      songs: entry.songs,
      reveal: { meaning: entry.meaning, reading: entry.reading, word: entry.word },
    };
  }
  return {
    itemKey: entry.key,
    mode: "word",
    kind,
    prompt: "Which word means this?",
    answer: entry.word,
    choices: choices(entry.word, [entry.word], model.words.map((item) => item.word), rng),
    meaning: entry.meaning,
    songs: entry.songs,
    reveal: { meaning: entry.meaning, reading: entry.reading, word: entry.word },
  };
}

function sentenceQuestion(model, entry, rng) {
  const kind = pick(["reading", "meaning"], rng);
  const pool = model.sentences;
  if (kind === "reading") {
    return {
      itemKey: entry.key,
      mode: "sentence",
      kind,
      prompt: "How do you read the highlighted word?",
      answer: entry.reading,
      choices: choices(entry.reading, [entry.reading], pool.map((item) => item.reading), rng),
      parts: entry.parts,
      target: entry.target,
      source: entry.source,
      songs: [entry.song],
      reveal: { meaning: entry.meaning, reading: entry.reading, english: entry.english, word: entry.target },
    };
  }
  return {
    itemKey: entry.key,
    mode: "sentence",
    kind,
    prompt: "What does the highlighted word mean?",
    answer: entry.meaning,
    choices: choices(entry.meaning, [entry.meaning], pool.map((item) => item.meaning), rng),
    parts: entry.parts,
    target: entry.target,
    source: entry.source,
    songs: [entry.song],
    reveal: { meaning: entry.meaning, reading: entry.reading, english: entry.english, word: entry.target },
  };
}

export function emptyProgress() {
  return { kanji: {}, words: {}, sentences: {} };
}

export function applyProgress(progress, question, correct) {
  const next = {
    kanji: { ...progress.kanji },
    words: { ...progress.words },
    sentences: { ...progress.sentences },
  };
  const bucket = question.mode === "kanji" ? "kanji" : question.mode === "word" ? "words" : "sentences";
  const prev = next[bucket][question.itemKey] || { correct: 0, wrong: 0 };
  next[bucket][question.itemKey] = {
    correct: prev.correct + (correct ? 1 : 0),
    wrong: prev.wrong + (correct ? 0 : 1),
  };
  return next;
}

export function summarize(model, progress) {
  const count = (items, bucket) => {
    let learned = 0;
    let seen = 0;
    for (const item of items) {
      const stat = progress[bucket][item.key];
      if (!stat) continue;
      if (stat.correct || stat.wrong) seen += 1;
      if (stat.correct >= LEARNED_AT) learned += 1;
    }
    return { learned, seen, total: items.length };
  };
  return {
    kanji: count(model.kanji, "kanji"),
    words: count(model.words, "words"),
    sentences: count(model.sentences, "sentences"),
  };
}

export function pointsFor({ correct, streak }) {
  if (!correct) return { gained: 0, streak: 0 };
  const next = streak + 1;
  return { gained: 10 + Math.min(next, 8) * 2, streak: next };
}

export function cleanName(value) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, 16);
}

export function addScore(scores, entry) {
  const next = [...scores, entry];
  next.sort((a, b) => b.score - a.score || b.at - a.at);
  return next.slice(0, 30);
}

function poolReadings(model) {
  return [
    ...model.kanji.map((entry) => entry.example.answer),
    ...model.words.map((entry) => entry.reading),
  ];
}

function choices(answer, forbidden, source, rng) {
  const skip = new Set([answer, ...forbidden].filter(Boolean));
  const out = [];
  for (const value of shuffle(source, rng)) {
    if (!value || skip.has(value)) continue;
    skip.add(value);
    out.push(value);
    if (out.length === 3) break;
  }
  return shuffle([answer, ...out], rng);
}

function pickWeighted(pool, progress, recent, rng) {
  const bucket = pool[0]?.key?.startsWith("k:") ? "kanji" : pool[0]?.key?.startsWith("w:") ? "words" : "sentences";
  const stats = progress?.[bucket] || {};
  const last = recent[recent.length - 1];
  const open = pool.filter((item) => item.key !== last);
  const usable = open.length ? open : pool;
  const weights = usable.map((item) => {
    const stat = stats[item.key];
    if (!stat) return 3;
    return 1 + (stat.wrong || 0) * 2 + ((stat.correct || 0) >= LEARNED_AT ? 0 : 1);
  });
  const total = weights.reduce((sum, value) => sum + value, 0);
  let mark = rng() * total;
  for (let i = 0; i < usable.length; i += 1) {
    mark -= weights[i];
    if (mark <= 0) return usable[i];
  }
  return usable[usable.length - 1];
}

function pick(list, rng) {
  return list[Math.floor(rng() * list.length)];
}

function shuffle(list, rng) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

// A view of the deck limited to one song, or the whole deck when song is "all".
export function filterModel(model, song) {
  if (!song || song === "all") return model;
  return {
    ...model,
    kanji: model.kanji.filter((entry) => entry.songs.includes(song)),
    words: model.words.filter((entry) => entry.songs.includes(song)),
    sentences: model.sentences.filter((entry) => entry.song === song),
  };
}

// Builds one round as a fixed list of questions.
// Mixed rounds spread evenly over kanji, words and sentences.
// Rounds over all songs spread evenly over the three songs as well,
// so every song turns up in the round.
export function buildRound(model, options) {
  const rng = options.rng || Math.random;
  const count = options.count || 10;
  const songs = model.meta.songs.map((song) => song.id);
  const kinds = options.mode === "mixed" ? ["kanji", "word", "sentence"] : [options.mode];
  const slots = [];
  for (let i = 0; i < count; i += 1) {
    const kind = kinds[i % kinds.length];
    const song = options.song && options.song !== "all" ? options.song : songs[Math.floor(i / kinds.length) % songs.length];
    slots.push({ kind, song });
  }
  const used = new Set();
  const out = [];
  for (const slot of shuffle(slots, rng)) {
    const pool = slot.kind === "kanji" ? model.kanji : slot.kind === "word" ? model.words : model.sentences;
    const inSong = pool.filter((item) => (slot.kind === "sentence" ? item.song === slot.song : item.songs.includes(slot.song)));
    let candidates = inSong.filter((item) => !used.has(item.key));
    if (!candidates.length) candidates = pool.filter((item) => !used.has(item.key));
    if (!candidates.length) candidates = pool;
    const item = pickWeighted(candidates, options.progress, [], rng);
    if (!item) continue;
    used.add(item.key);
    const question = slot.kind === "kanji" ? kanjiQuestion(model, item, rng)
      : slot.kind === "word" ? wordQuestion(model, item, rng)
      : sentenceQuestion(model, item, rng);
    question.slotSong = slot.song;
    out.push(question);
  }
  return out;
}
