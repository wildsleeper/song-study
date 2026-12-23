# Three songs · song study

One Japanese study trainer for three songs:

- **RED…[em]** by **DIR EN GREY**, 2003 single (also on the album *VULGAR*), lyrics by 京 (Kyo)
- **C** by **DIR EN GREY**, 2005, from the album *Withering to death.*, lyrics by 京 (Kyo)
- **Straw to hell**, written by **Benny Herrmann**

It follows the Kurokami song trainer: a plain page, a large Japanese font, four modes (Kanji, Words, Sentences and Mixed), an optional timer, a local scoreboard and a review list of missed items at the end. Progress stays in the browser, under the `songs3-` keys.

## Choosing songs

The **Song** row picks All songs, RED…[em], C or Straw to hell. The mode row then decides the kind of question. The **Mix all songs** button starts a Mixed round straight away that draws kanji, words and sentences from all three songs.

Without the clock, a round is 10 questions, spread evenly: over the three songs when All songs is picked, and over kanji, words and sentences in Mixed mode. With the clock, questions are drawn at random from the chosen song or songs.

Kanji and words that appear in more than one song are stored once and tagged with every song they appear in. Every question shows which song or songs it comes from.

## Song readings in Straw to hell

Benny wrote furigana that differ from the usual readings, and the trainer keeps them as the featured readings:

- 価値(ねだん), usually かち
- 取引(トレード), usually とりひき
- 値段(プライス), usually ねだん

The bracketed music and stage directions in Straw to hell are not lyrics and are not used.

## Lyrics and copyright

The DIR EN GREY songs and their lyrics belong to their authors and rights holders. The full lyrics are not reproduced here. The deck uses 5 short fragments from RED…[em] and 5 from C, marked as snippets. Straw to hell is Benny's own song, and 9 short lines from it are included as snippets. The other 54 sentences are original and reuse the songs' vocabulary.

## Check

`node scripts/validate-songs3.mjs` checks the deck. Given a private lyrics file as a second argument, it also checks song tags and snippets against the lyrics.

## Hosting

This is a static site with no build step. It is served from GitHub Pages at:

https://wildsleeper.github.io/song-study/

The Japanese text uses a subset of [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) under the SIL Open Font License; the licence is in `fonts/`.
