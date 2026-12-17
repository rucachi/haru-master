import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function loadSourceModule(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

const {
  applyReviewResult,
  buildStudyDeck,
  filterBrowseWords,
  isSpellingMatch,
  maskWordInExample,
} = await loadSourceModule("../js/vocabulary-engine.js");

test("normalizes spelling with trim and lowercase only", () => {
  assert.equal(isSpellingMatch("  Abandon ", "abandon"), true);
  assert.equal(isSpellingMatch("ABANDON", "abandon"), true);
  assert.equal(isSpellingMatch("abandoned", "abandon"), false);
});

test("masks target words and simple inflections in cloze examples", () => {
  assert.equal(
    maskWordInExample("They had to abandon the old plan.", "abandon"),
    "They had to _____ the old plan.",
  );
  assert.equal(
    maskWordInExample("He acknowledged that he was wrong.", "acknowledge"),
    "He _____ that he was wrong.",
  );
});

test("schedules SRS intervals at 1, 3, 7, 14 days and resets on unknown", () => {
  const today = "2026-12-17";
  const p1 = applyReviewResult(null, { knewIt: true, todayDate: today });
  assert.equal(p1.srsStep, 1);
  assert.equal(p1.nextReviewDate, "2026-12-18");

  const p2 = applyReviewResult(p1, { knewIt: true, todayDate: today });
  assert.equal(p2.srsStep, 2);
  assert.equal(p2.nextReviewDate, "2026-12-20");

  const p3 = applyReviewResult(p2, { knewIt: true, todayDate: today });
  assert.equal(p3.srsStep, 3);
  assert.equal(p3.nextReviewDate, "2026-12-24");

  const p4 = applyReviewResult(p3, { knewIt: true, todayDate: today });
  assert.equal(p4.srsStep, 4);
  assert.equal(p4.nextReviewDate, "2026-12-31");

  const reset = applyReviewResult(p4, { knewIt: false, todayDate: today });
  assert.equal(reset.srsStep, 0);
  assert.equal(reset.isUnknown, true);
  assert.equal(reset.nextReviewDate, "2026-12-18");
});

test("builds study deck prioritizing due and unknown words within range", () => {
  const words = [
    { id: "word-0001", sourceNumber: 1, word: "abandon", meaning: "버리다" },
    { id: "word-0002", sourceNumber: 2, word: "able", meaning: "할 수 있는" },
    { id: "word-0003", sourceNumber: 3, word: "aboard", meaning: "탑승한" },
  ];
  const progress = {
    "word-0003": { nextReviewDate: "2026-12-16", lastStudiedDate: "2026-12-15" },
    "word-0002": { isUnknown: true, nextReviewDate: "2026-12-20", lastStudiedDate: "2026-12-16" },
  };
  const deck = buildStudyDeck(words, progress, {
    filter: "today",
    rangeStart: 1,
    rangeEnd: 3,
    dailyGoal: 3,
    todayDate: "2026-12-17",
  });
  assert.deepEqual(deck.map((w) => w.id), ["word-0003", "word-0002", "word-0001"]);
});

test("filters browse words by number, word, or Korean meaning", () => {
  const words = [
    { id: "word-0001", sourceNumber: 1, word: "abandon", meaning: "버리다" },
    { id: "word-1800", sourceNumber: 1800, word: "zone", meaning: "지역" },
  ];
  assert.deepEqual(
    filterBrowseWords(words, {}, { query: "1800" }).map((w) => w.id),
    ["word-1800"],
  );
  assert.deepEqual(
    filterBrowseWords(words, {}, { query: "버리" }).map((w) => w.id),
    ["word-0001"],
  );
});
