export const REVIEW_INTERVALS_DAYS = [1, 3, 7, 14];

export const DEFAULT_VOCAB_SETTINGS = Object.freeze({
  rangeStart: 1,
  rangeEnd: 1800,
  dailyGoal: 30,
  mode: "en-to-ko",
});

export function localDateString(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function addDaysToDateKey(dateKey, days) {
  const [year, month, day] = String(dateKey).split("-").map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + days));
  return utc.toISOString().slice(0, 10);
}

/**
 * Normalizes English spelling by trimming whitespace and lowercasing only.
 */
export function normalizeSpelling(input) {
  return String(input ?? "").trim().toLowerCase();
}

export function isSpellingMatch(input, targetWord) {
  return normalizeSpelling(input) === normalizeSpelling(targetWord);
}

export function isWordDue(progress, todayDate) {
  if (!progress || !progress.nextReviewDate) return false;
  return String(progress.nextReviewDate) <= String(todayDate);
}

export function applyReviewResult(currentProgress, { knewIt, todayDate }) {
  const base = currentProgress || {
    isFavorite: false,
    isUnknown: false,
    srsStep: 0,
    nextReviewDate: null,
    lastStudiedDate: null,
    correctCount: 0,
    wrongCount: 0,
  };

  if (knewIt) {
    const step = Math.max(0, Math.min(Number(base.srsStep) || 0, REVIEW_INTERVALS_DAYS.length - 1));
    const intervalDays = REVIEW_INTERVALS_DAYS[step];
    const nextStep = Math.min((Number(base.srsStep) || 0) + 1, REVIEW_INTERVALS_DAYS.length);
    return {
      ...base,
      isUnknown: false,
      srsStep: nextStep,
      nextReviewDate: addDaysToDateKey(todayDate, intervalDays),
      lastStudiedDate: todayDate,
      correctCount: (Number(base.correctCount) || 0) + 1,
    };
  }

  return {
    ...base,
    isUnknown: true,
    srsStep: 0,
    nextReviewDate: addDaysToDateKey(todayDate, REVIEW_INTERVALS_DAYS[0]),
    lastStudiedDate: todayDate,
    wrongCount: (Number(base.wrongCount) || 0) + 1,
  };
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function maskWordInExample(example, word) {
  const trimmed = String(word ?? "").trim();
  if (!trimmed) return String(example ?? "");

  const source = String(example ?? "");
  const exact = new RegExp(`\\b${escapeRegExp(trimmed)}(?:s|es|ed|d|ing|er|est|ly)?\\b`, "gi");
  if (exact.test(source)) {
    return source.replace(exact, "_____");
  }

  if (trimmed.length > 3 && trimmed.endsWith("y")) {
    const stem = escapeRegExp(trimmed.slice(0, -1));
    const yPattern = new RegExp(`\\b${stem}i(?:es|ed|er|est)\\b`, "gi");
    if (yPattern.test(source)) {
      return source.replace(yPattern, "_____");
    }
  }

  if (trimmed.length > 3 && trimmed.endsWith("e")) {
    const stem = escapeRegExp(trimmed.slice(0, -1));
    const ePattern = new RegExp(`\\b${stem}(?:ing|ed|er|est)\\b`, "gi");
    if (ePattern.test(source)) {
      return source.replace(ePattern, "_____");
    }
  }

  return source;
}

export function clampVocabSettings(raw = {}) {
  const start = Math.max(1, Math.min(1800, Number.parseInt(raw.rangeStart, 10) || 1));
  const end = Math.max(start, Math.min(1800, Number.parseInt(raw.rangeEnd, 10) || 1800));
  const dailyGoal = Math.max(5, Math.min(200, Number.parseInt(raw.dailyGoal, 10) || 30));
  const mode = ["en-to-ko", "ko-to-en", "cloze"].includes(raw.mode) ? raw.mode : "en-to-ko";
  return { rangeStart: start, rangeEnd: end, dailyGoal, mode };
}

export function buildStudyDeck(words, progressMap, {
  filter = "today",
  rangeStart = 1,
  rangeEnd = 1800,
  dailyGoal = 30,
  todayDate = localDateString(),
} = {}) {
  const progress = progressMap || {};
  if (filter === "due") {
    return words.filter((w) => isWordDue(progress[w.id], todayDate));
  }
  if (filter === "unknown") {
    return words.filter((w) => Boolean(progress[w.id]?.isUnknown));
  }
  if (filter === "favorites") {
    return words.filter((w) => Boolean(progress[w.id]?.isFavorite));
  }

  const inRange = words.filter(
    (w) => w.sourceNumber >= rangeStart && w.sourceNumber <= rangeEnd,
  );
  const due = [];
  const unknown = [];
  const unstudied = [];
  const fallback = [];

  for (const word of inRange) {
    const p = progress[word.id];
    if (p && isWordDue(p, todayDate)) {
      due.push(word);
    } else if (p && p.isUnknown) {
      unknown.push(word);
    } else if (!p || !p.lastStudiedDate) {
      unstudied.push(word);
    } else {
      fallback.push(word);
    }
  }

  const combined = [...due, ...unknown, ...unstudied];
  const queue = combined.length ? combined : fallback;
  return queue.slice(0, dailyGoal);
}

export function filterBrowseWords(words, progressMap, {
  query = "",
  filter = "all",
  rangeStart = 1,
  rangeEnd = 1800,
  todayDate = localDateString(),
} = {}) {
  const progress = progressMap || {};
  const q = String(query ?? "").trim().toLowerCase();
  const numericQuery = /^\d+$/.test(q) ? Number(q) : null;

  return words.filter((word) => {
    const p = progress[word.id];
    if (filter === "range" && (word.sourceNumber < rangeStart || word.sourceNumber > rangeEnd)) {
      return false;
    }
    if (filter === "due" && !isWordDue(p, todayDate)) return false;
    if (filter === "unknown" && !p?.isUnknown) return false;
    if (filter === "favorites" && !p?.isFavorite) return false;

    if (!q) return true;
    if (numericQuery !== null && word.sourceNumber === numericQuery) return true;
    return (
      String(word.sourceNumber).includes(q)
      || word.word.toLowerCase().includes(q)
      || word.meaning.toLowerCase().includes(q)
    );
  });
}

function shuffleWithRng(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildQuizQuestions(targetWords, allWords, {
  mode = "en-to-ko",
  count = 20,
  order = "random",
  choiceCount = 4,
  rng = Math.random,
} = {}) {
  const targets = Array.isArray(targetWords) ? targetWords : [];
  const pool = Array.isArray(allWords) && allWords.length ? allWords : targets;
  if (!targets.length) return [];

  const ordered = order === "sequential" ? [...targets] : shuffleWithRng(targets, rng);
  const limit = count === "all"
    ? ordered.length
    : Math.max(1, Math.min(ordered.length, Number(count) || 20));
  const selected = ordered.slice(0, limit);

  return selected.map((target) => {
    const itemMode = mode === "mixed"
      ? (rng() < 0.5 ? "en-to-ko" : "ko-to-en")
      : (mode === "ko-to-en" ? "ko-to-en" : "en-to-ko");

    const targetWordNorm = normalizeSpelling(target.word);
    const targetMeaningNorm = String(target.meaning ?? "").trim().toLowerCase();
    const usedWords = new Set([targetWordNorm]);
    const usedMeanings = new Set([targetMeaningNorm]);
    const distractors = [];

    const maxAttempts = Math.min(pool.length * 3, 200);
    for (let attempt = 0; attempt < maxAttempts && distractors.length < choiceCount - 1; attempt += 1) {
      const candidate = pool[Math.floor(rng() * pool.length)];
      if (!candidate || candidate.id === target.id) continue;
      const wNorm = normalizeSpelling(candidate.word);
      const mNorm = String(candidate.meaning ?? "").trim().toLowerCase();
      if (!wNorm || !mNorm) continue;
      if (usedWords.has(wNorm) || usedMeanings.has(mNorm)) continue;
      usedWords.add(wNorm);
      usedMeanings.add(mNorm);
      distractors.push(candidate);
    }

    if (distractors.length < choiceCount - 1) {
      for (const candidate of pool) {
        if (distractors.length >= choiceCount - 1) break;
        if (!candidate || candidate.id === target.id) continue;
        const wNorm = normalizeSpelling(candidate.word);
        const mNorm = String(candidate.meaning ?? "").trim().toLowerCase();
        if (!wNorm || !mNorm || usedWords.has(wNorm) || usedMeanings.has(mNorm)) continue;
        usedWords.add(wNorm);
        usedMeanings.add(mNorm);
        distractors.push(candidate);
      }
    }

    const rawChoices = shuffleWithRng([target, ...distractors], rng);
    const choices = rawChoices.map((item) => ({
      wordId: item.id,
      text: itemMode === "en-to-ko" ? item.meaning : item.word,
      word: item.word,
      meaning: item.meaning,
      isCorrect: item.id === target.id,
    }));
    const answerIndex = choices.findIndex((c) => c.isCorrect);

    return {
      word: target,
      mode: itemMode,
      prompt: itemMode === "en-to-ko" ? target.word : target.meaning,
      choices,
      answerIndex,
    };
  });
}
