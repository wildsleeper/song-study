#!/usr/bin/env node
// Validates data/study.json for the three-song trainer.
// Usage: node scripts/validate-songs3.mjs [path/to/study.json] [path/to/private-lyrics.json]
// The optional private lyrics file ({red, c, straw}) lets the check confirm song tags
// and snippets against the lyrics. It is not published.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataPath = process.argv[2] || path.join(here, "..", "data", "study.json");
const lyricsPath = process.argv[3] || path.join(here, "..", "..", "songs3-work", "lyrics-private.json");
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
const lyrics = fs.existsSync(lyricsPath) ? JSON.parse(fs.readFileSync(lyricsPath, "utf8")) : null;

const SONGS = ["red", "c", "straw"];
const HAN = /\p{Script=Han}/u;
const errors = [];
const warnings = [];
const err = (msg) => errors.push(msg);

const songIds = (data.meta?.songs || []).map((s) => s.id);
if (JSON.stringify(songIds) !== JSON.stringify(SONGS)) err("meta.songs should list " + SONGS.join(", "));
for (const song of data.meta?.songs || []) {
  for (const field of ["title", "artist", "credit", "summary"]) if (!song[field]) err("song " + song.id + ": missing " + field);
}
const straw = (data.meta?.songs || []).find((s) => s.id === "straw");
if (straw && !/Benny Herrmann/.test(straw.credit)) err("Straw to hell should credit Benny Herrmann");

const kataToHira = (text) => [...String(text)].map((ch) => {
  const code = ch.codePointAt(0);
  return code >= 0x30a1 && code <= 0x30f6 ? String.fromCodePoint(code - 0x60) : ch;
}).join("");
const strip = (text) => kataToHira(text).replace(/[()（）\-−]/g, "");

function checkSongs(item, label) {
  if (!Array.isArray(item.songs) || !item.songs.length) err(label + ": missing songs");
  for (const s of item.songs || []) if (!SONGS.includes(s)) err(label + ": unknown song " + s);
  if (new Set(item.songs).size !== (item.songs || []).length) err(label + ": duplicate song tag");
}

// ---- kanji
const seenKanji = new Set();
const wordByText = new Map(data.words.map((w) => [w.word, w]));
for (const k of data.kanji) {
  const label = "kanji " + k.kanji;
  if ([...k.kanji].length !== 1 || !HAN.test(k.kanji)) err(label + ": not a single kanji");
  if (seenKanji.has(k.kanji)) err(label + ": duplicate");
  seenKanji.add(k.kanji);
  if (!k.meaning) err(label + ": missing meaning");
  if (!Array.isArray(k.on) || !Array.isArray(k.kun)) err(label + ": on/kun must be lists");
  for (const r of k.on || []) if (!/^[\u30a0-\u30ffー]+$/.test(r)) err(label + ": on reading " + r + " is not katakana");
  for (const r of k.kun || []) if (!/^[\u3040-\u309f()（）\-]+$/.test(r)) err(label + ": kun reading " + r + " is not hiragana");
  checkSongs(k, label);
  const ex = k.example || {};
  if (!ex.word || !ex.reading || !ex.answer) { err(label + ": incomplete example"); continue; }
  if (!ex.word.includes(k.kanji)) err(label + ": example " + ex.word + " does not contain " + k.kanji);
  if (k.featured !== ex.answer) err(label + ": featured " + k.featured + " != example answer " + ex.answer);
  if (!strip(ex.reading).includes(strip(ex.answer))) {
    err(label + ": answer " + ex.answer + " is not part of the example reading " + ex.word + " (" + ex.reading + ")");
  }
  const w = wordByText.get(ex.word);
  if (!w) err(label + ": example word " + ex.word + " is not in the word list");
  else if (strip(w.reading) !== strip(ex.reading)) err(label + ": example reading " + ex.reading + " != word reading " + w.reading);
  const listed = [...(k.on || []), ...(k.kun || [])].map(strip);
  const ans = strip(ex.answer);
  const matchesListed = listed.some((r) => r === ans || ans.startsWith(r) || r.startsWith(ans));
  if (!matchesListed && !k.note) warnings.push(label + ": answer " + ex.answer + " is not among its listed on/kun readings and has no note");
}

// ---- words
const seenWords = new Set();
const meanings = new Map();
for (const w of data.words) {
  const label = "word " + w.word;
  if (seenWords.has(w.word)) err(label + ": duplicate");
  seenWords.add(w.word);
  if (!w.reading || !w.meaning) err(label + ": missing reading or meaning");
  if (!/^[\u3040-\u309f\u30a0-\u30ffー]+$/.test(w.reading)) err(label + ": reading " + w.reading + " is not kana");
  checkSongs(w, label);
  if (meanings.has(w.meaning)) warnings.push(label + ": same meaning as " + meanings.get(w.meaning) + " (" + w.meaning + ")");
  meanings.set(w.meaning, w.word);
}

// ---- sentences
const ids = new Set();
const counts = {};
for (const s of data.sentences) {
  const label = "sentence " + s.id;
  if (ids.has(s.id)) err(label + ": duplicate id");
  ids.add(s.id);
  if (!SONGS.includes(s.song)) err(label + ": unknown song " + s.song);
  if (!["original", "snippet"].includes(s.source)) err(label + ": source must be original or snippet");
  counts[s.song] ??= { original: 0, snippet: 0 };
  counts[s.song][s.source] += 1;
  const text = s.parts.map((p) => p.t).join("");
  const target = s.parts.filter((p) => p.t === s.target);
  if (target.length !== 1) err(label + ": target " + s.target + " is not exactly one part");
  else if (target[0].r !== s.reading) err(label + ": target reading " + target[0].r + " != " + s.reading);
  if (!s.english || !s.meaning) err(label + ": missing english or meaning");
  for (const p of s.parts) if (p.r && !/^[\u3040-\u309f\u30a0-\u30ffー]+$/.test(p.r)) err(label + ": furigana " + p.r + " is not kana");
  if (s.source === "snippet" && text.length > 24) err(label + ": snippet too long (" + text.length + " chars)");
  if (lyrics && s.source === "snippet") {
    const norm = (t) => t.replace(/[\s\u3000]/g, "").replace(/\(.*?\)/g, "");
    if (!norm(lyrics[s.song]).includes(norm(text))) err(label + ": snippet not found in the " + s.song + " lyrics");
  }
}
for (const song of SONGS) {
  const c = counts[song] || { original: 0, snippet: 0 };
  const limit = song === "straw" ? 10 : 6;
  if (c.snippet > limit) err(song + ": " + c.snippet + " snippets, limit " + limit);
  if (c.original < c.snippet) err(song + ": fewer original sentences than snippets");
}

// ---- lyrics cross-check
if (lyrics) {
  const chars = new Set(SONGS.flatMap((s) => [...lyrics[s]]).filter((ch) => HAN.test(ch)));
  for (const ch of chars) if (!seenKanji.has(ch)) err("kanji " + ch + " is in the lyrics but not in the deck");
  for (const k of data.kanji) {
    if (!chars.has(k.kanji)) err("kanji " + k.kanji + " is in the deck but not in the lyrics");
    const actual = SONGS.filter((s) => lyrics[s].includes(k.kanji));
    if (JSON.stringify(actual) !== JSON.stringify(SONGS.filter((s) => k.songs.includes(s)))) {
      err("kanji " + k.kanji + ": songs " + k.songs + " but lyrics have " + actual);
    }
  }
  const directions = ["ニヤついた", "サム", "チキチキ", "グルーヴ", "ワウ", "グリッサンド", "シンコペーション", "残響"];
  const all = JSON.stringify(data);
  for (const d of directions) if (all.includes(d)) err("music direction text found in the deck: " + d);
} else {
  warnings.push("private lyrics file not found; skipped lyrics cross-check");
}

const per = (items, song) => items.filter((i) => i.songs.includes(song)).length;
console.log("kanji " + data.kanji.length + " (" + SONGS.map((s) => s + " " + per(data.kanji, s)).join(", ") + ")");
console.log("words " + data.words.length + " (" + SONGS.map((s) => s + " " + per(data.words, s)).join(", ") + ")");
console.log("sentences " + data.sentences.length + ": " + SONGS.map((s) => s + " " + ((counts[s] || {}).original || 0) + " original + " + ((counts[s] || {}).snippet || 0) + " snippets").join(", "));
console.log("shared kanji " + data.kanji.filter((k) => k.songs.length > 1).length + ", shared words " + data.words.filter((w) => w.songs.length > 1).length);
for (const w of warnings) console.log("warning: " + w);
if (errors.length) {
  for (const e of errors) console.log("error: " + e);
  console.log("FAILED with " + errors.length + " error(s)");
  process.exit(1);
}
console.log("OK");
