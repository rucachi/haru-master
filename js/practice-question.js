const CHOICE_LABELS = ["①", "②", "③", "④", "⑤"];
const ANSWER_SYMBOL = /[①②③④⑤]/u;
const SHARED_RANGE = /\[(\d{1,3})\s*[~～∼–-]\s*(\d{1,3})\]/u;
const SHARED_CUE = /다음|글|지문|자료|물음|읽고|보기|주어진|대화/u;

function isAnswerHeader(line) {
  return /\[\s*정답\s*\]|【\s*정답\s*및\s*해설\s*】|\*\*\s*정답\s*\*\*\s*[:：]/u.test(line);
}

function findAnswer(lines, startIndex) {
  if (startIndex < 0) return { index: null, lineIndex: -1, text: "" };
  const endIndex = Math.min(lines.length, startIndex + 8);
  let fallbackLineIndex = -1;
  let fallbackText = "";
  for (let lineIndex = startIndex; lineIndex < endIndex; lineIndex += 1) {
    const line = lines[lineIndex];
    if (!line.includes("정답")) continue;
    const markerIndex = line.indexOf("정답") + "정답".length;
    const afterMarker = line.slice(markerIndex).replace(/^[\s\]\*：:]+/u, "").trim();
    if (fallbackLineIndex < 0 && afterMarker && !/^및\s*해설/u.test(afterMarker)) {
      fallbackLineIndex = lineIndex;
      fallbackText = afterMarker.replace(/^\*\*|\*\*$/gu, "").trim();
    }
    const symbol = line.slice(markerIndex).match(ANSWER_SYMBOL)?.[0];
    if (symbol) {
      return { index: CHOICE_LABELS.indexOf(symbol), lineIndex, text: afterMarker.replace(/^\*\*|\*\*$/gu, "").trim() };
    }
  }
  return { index: null, lineIndex: fallbackLineIndex, text: fallbackText };
}

function splitTableCells(line) {
  const inner = line.slice(1, -1);
  const cells = [];
  let current = "";
  let inMath = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "\\" && i + 1 < inner.length) {
      current += ch + inner[i + 1];
      i += 1;
      continue;
    }
    if (ch === "$") {
      inMath = !inMath;
      current += ch;
      continue;
    }
    if (ch === "|" && !inMath) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseTableChoices(lines) {
  // Handle Markdown tables where each row starts with | ① | ... | or | **①** | ... |
  const options = [];
  let headerCells = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim().replace(/^>\s*/u, "");
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) continue;
    const cells = splitTableCells(trimmed).map((c) => c.replace(/^\*\*|\*\*$/gu, ""));
    if (cells.every((c) => /^:?-{2,}:?$/u.test(c))) continue;
    const expected = CHOICE_LABELS[options.length];
    if (cells[0] === expected) {
      const text = cells
        .slice(1)
        .map((c, idx) => (headerCells[idx + 1] ? `${headerCells[idx + 1]}: ${c}` : c))
        .filter(Boolean)
        .join(" / ");
      options.push(text || expected);
      if (options.length === CHOICE_LABELS.length) break;
    } else if (options.length === 0 && cells.length >= 2) {
      headerCells = cells;
    }
  }
  return options.length >= 4 ? options : null;
}

const PASSAGE_EMBEDDED_CUE = /밑줄\s*친|어법상|문맥상|가리키는\s*대상이|들어가기에\s*가장\s*적절한/u;

function parseInlineOrMultiColChoices(lines, title = "") {
  // Find lines containing ①..⑤ in order (either multiple per line or embedded at the end of a paragraph)
  const fullText = lines.join("\n");
  if (PASSAGE_EMBEDDED_CUE.test(title) || PASSAGE_EMBEDDED_CUE.test(fullText)) {
    return null;
  }
  if (/\(\s*[①②③④⑤]\s*\)/u.test(fullText)) {
    return null;
  }

  const positions = [];
  let searchFrom = 0;
  for (const label of CHOICE_LABELS) {
    const pos = fullText.indexOf(label, searchFrom);
    if (pos < 0) break;
    positions.push({ label, pos });
    searchFrom = pos + 1;
  }
  if (positions.length < 4) return null;

  const firstPos = positions[0].pos;
  const before = fullText.slice(0, firstPos).trim();
  // Do not split if ① is embedded mid-sentence (e.g. "even ① accurate")
  if (before && /[A-Za-z0-9가-힣,;:—–-]$/u.test(before) && !/[.?!:"'”’)\]]$/u.test(before)) {
    const lastLineBefore = fullText.slice(0, firstPos).split(/\r?\n/u).pop() || "";
    if (lastLineBefore.trim().length > 0) {
      return null;
    }
  }
  const options = [];
  for (let i = 0; i < positions.length; i += 1) {
    const start = positions[i].pos + 1;
    const end = i + 1 < positions.length ? positions[i + 1].pos : fullText.length;
    let raw = fullText.slice(start, end).trim();
    // Strip trailing vocabulary footnote lines (e.g. "\n\* commute: 통근") from the last option
    if (i === positions.length - 1) {
      const rawLines = raw.split(/\r?\n/u);
      const keptLines = [];
      const trailingLines = [];
      for (const l of rawLines) {
        if (trailingLines.length > 0 || /^\s*(?:\\?\*)+\s*[A-Za-z]/u.test(l) || /^\s*\|/u.test(l)) {
          trailingLines.push(l);
        } else {
          keptLines.push(l);
        }
      }
      raw = keptLines.join(" ").trim();
      if (trailingLines.length) {
        return {
          options: [...options, raw.replace(/^[.)、]\s*/u, "").trim()],
          prompt: [before, trailingLines.join("\n")].filter(Boolean).join("\n\n"),
        };
      }
    }
    raw = raw.replace(/\|/gu, " ").replace(/\s+/gu, " ").replace(/^[.)、]\s*/u, "").trim();
    if (!raw) return null;
    options.push(raw);
  }
  return { options, prompt: before };
}

function parseBulletedChoices(lines) {
  // Handle rare OCR cases where the 5 choices at the end of a question were emitted as "- ..." bullets
  const nonEmpty = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].trim()) nonEmpty.push(i);
  }
  if (nonEmpty.length < 5) return null;
  const tailIndexes = nonEmpty.slice(-5);
  const bulletPattern = /^\s*-\s+(.+?)\s*$/u;
  const options = [];
  for (const idx of tailIndexes) {
    const match = lines[idx].match(bulletPattern);
    if (!match) return null;
    options.push(match[1].trim());
  }
  // Ensure the line immediately before the 5 tail bullets is NOT also a bullet unless it looks like a header/context
  const firstBulletIdx = tailIndexes[0];
  const choiceSet = new Set(tailIndexes);
  // Only apply if options look like sentence-length multiple-choice statements (avg >= 12 chars)
  const avgLen = options.reduce((sum, opt) => sum + opt.length, 0) / options.length;
  if (avgLen < 12) return null;
  const prompt = lines.filter((_, idx) => !choiceSet.has(idx)).join("\n").trim();
  if (!prompt || firstBulletIdx === 0) return null;
  return { options, prompt };
}

function cleanExplanationLines(rawLines) {
  const cleaned = [];
  for (const line of rawLines) {
    const trimmed = line.trim();
    if (/^(?:>\s*)?###\s+(?:\d{1,3}\b|\[\s*정답\s*\])/u.test(trimmed)) {
      break;
    }
    cleaned.push(line);
  }
  return cleaned.join("\n").trim();
}

function parseChoices(lines, title = "") {
  const choicePattern = /^\s*(?:>\s*)?([①②③④⑤])(?:[.)、]?\s*)(.+?)\s*$/u;
  const options = [];
  const choiceLineIndexes = new Set();
  let started = false;

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(choicePattern);
    if (!match) continue;
    // If a single line contains multiple choice symbols (e.g., "① ㄱ   ② ㄴ   ③ ㄱ, ㄷ"), let multi-col parser handle it
    if (/[②③④⑤]/u.test(match[2])) {
      options.length = 0;
      choiceLineIndexes.clear();
      break;
    }
    const expectedLabel = CHOICE_LABELS[options.length];
    if (match[1] !== expectedLabel) {
      if (started) break;
      continue;
    }
    started = true;
    options.push(match[2]);
    choiceLineIndexes.add(index);
    if (options.length === CHOICE_LABELS.length) break;
  }

  if (options.length >= 4) {
    const prompt = lines.filter((_, index) => !choiceLineIndexes.has(index)).join("\n").trim();
    return { options, prompt };
  }

  const prompt = lines.join("\n").trim();
  const tableOptions = parseTableChoices(lines);
  if (tableOptions) {
    return { options: tableOptions, prompt };
  }

  const inlineParsed = parseInlineOrMultiColChoices(lines, title);
  if (inlineParsed && inlineParsed.options.every((opt) => opt.length > 0)) {
    return inlineParsed;
  }

  const labels = [...new Set(prompt.match(/[①②③④⑤]/gu) || [])];
  if (labels.length >= 4 && labels.every((label, index) => label === CHOICE_LABELS[index])) {
    return { options: labels, prompt };
  }

  const bulleted = parseBulletedChoices(lines);
  if (bulleted) {
    return bulleted;
  }

  return {
    options: [],
    prompt,
  };
}

export function preparePracticeQuestion(question) {
  const lines = String(question.body || "").split(/\r?\n/);
  const answerHeaderIndex = lines.findIndex(isAnswerHeader);
  const answer = findAnswer(lines, answerHeaderIndex);
  const promptLines = answerHeaderIndex >= 0 ? lines.slice(0, answerHeaderIndex) : lines;
  const parsedChoices = parseChoices(promptLines, String(question.title || ""));
  const explanation = answer.lineIndex >= 0
    ? cleanExplanationLines(lines.slice(answer.lineIndex + 1))
    : "";

  return {
    prompt: parsedChoices.prompt,
    options: parsedChoices.options,
    answerIndex: answer.index,
    answerText: question.answerText || answer.text || "",
    explanation,
    hasAnswerSection: answerHeaderIndex >= 0 || Boolean(question.answerText),
  };
}

function getQuestionNumber(question) {
  const match = String(question.number || "").match(/^\s*(\d{1,3})/u);
  return match ? Number(match[1]) : Number.NaN;
}

function collectSharedStimuli(questions) {
  const stimuliById = new Map();
  const bodyById = new Map();

  function addStimulus(questionId, stimulus) {
    const stimuli = stimuliById.get(questionId) || [];
    if (!stimuli.some((item) => item.start === stimulus.start
      && item.end === stimulus.end
      && item.text === stimulus.text)) {
      stimuli.push(stimulus);
      stimuliById.set(questionId, stimuli);
    }
  }

  for (let sourceIndex = 0; sourceIndex < questions.length; sourceIndex += 1) {
    const source = questions[sourceIndex];
    for (const stimulus of source.sharedStimuli || []) {
      addStimulus(source.id, stimulus);
    }
    const sourceNumber = getQuestionNumber(source);
    if (!Number.isFinite(sourceNumber)) continue;

    const lines = String(source.body || "").split(/\r?\n/u);
    const groupHeaders = lines
      .map((line, index) => {
        const range = line.match(SHARED_RANGE);
        return range && SHARED_CUE.test(line)
          ? { index, start: Number(range[1]), end: Number(range[2]) }
          : null;
      })
      .filter(Boolean);

    for (let groupIndex = 0; groupIndex < groupHeaders.length; groupIndex += 1) {
      const group = groupHeaders[groupIndex];
      if (group.start <= sourceNumber || group.end < group.start) continue;

      const nextHeaderIndex = groupHeaders[groupIndex + 1]?.index ?? lines.length;
      const text = lines.slice(group.index + 1, nextHeaderIndex).join("\n").trim();
      if (!text) continue;

      const targets = [];
      let prevNumber = sourceNumber;
      for (let candidateIndex = sourceIndex + 1; candidateIndex < questions.length; candidateIndex += 1) {
        const number = getQuestionNumber(questions[candidateIndex]);
        if (!Number.isFinite(number)) continue;
        if (number < prevNumber || number > group.end) break;
        prevNumber = number;
        if (number >= group.start) targets.push(questions[candidateIndex]);
      }
      if (!targets.length) continue;

      if (!bodyById.has(source.id)) {
        bodyById.set(source.id, lines.slice(0, group.index).join("\n").trim());
      }
      for (const target of targets) {
        addStimulus(target.id, { start: group.start, end: group.end, text });
      }
    }
  }

  return { bodyById, stimuliById };
}

export function preparePracticeQuestions(allQuestions, selectedQuestions = allQuestions) {
  const { bodyById, stimuliById } = collectSharedStimuli(allQuestions);
  return selectedQuestions.map((question) => {
    const body = bodyById.has(question.id) ? bodyById.get(question.id) : question.body;
    return {
      questionBody: body,
      ...preparePracticeQuestion({ ...question, body }),
      stimuli: stimuliById.get(question.id) || [],
    };
  });
}
