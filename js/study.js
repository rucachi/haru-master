import { loadStudentData } from "./data-service.js";
import { createDailyPlan } from "./daily-plan.js?v=20261218a";
import { watchFirebaseSession } from "./firebase-sync.js";
import { loadKatex, renderMathText, renderSharedStimuli } from "./math-renderer.js?v=20261129d";
import { preparePracticeQuestions } from "./practice-question.js";
import {
  finishTaskSession,
  getElapsedSeconds,
  getTaskRecord,
  saveQuestionResult,
  startTask,
} from "./storage.js";

const params = new URLSearchParams(location.search);
const studentId = params.get("student") || "chahye";
const localToday = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const date = params.get("date") || localToday;
const taskIndex = Number(params.get("task") || 0);
const error = document.querySelector("#study-error");
const elements = {
  title: document.querySelector("#question-title"),
  body: document.querySelector("#question-body"),
  options: document.querySelector("#study-options"),
  shortAnswerWrap: document.querySelector("#study-short-answer-wrap"),
  shortAnswerInput: document.querySelector("#study-short-answer"),
  feedback: document.querySelector("#study-feedback"),
  feedbackTitle: document.querySelector("#study-feedback-title"),
  feedbackAnswer: document.querySelector("#study-feedback-answer"),
  explanation: document.querySelector("#study-explanation"),
  toggleExplanation: document.querySelector("#study-toggle-explanation"),
  instruction: document.querySelector("#study-instruction"),
  submit: document.querySelector("#study-submit"),
  selfCheck: document.querySelector("#study-self-check"),
  skip: document.querySelector("#mark-skip"),
  stimuli: document.querySelector("#study-stimuli"),
  syncState: document.querySelector("#sync-state"),
};
const choiceLabels = ["??, "??, "??, "??, "??];
let task;
let currentIndex = 0;
let dataset;
let katex;
let preparedQuestions = [];
let selectedAnswer = null;

function showError(message) {
  error.textContent = message;
  error.hidden = false;
}

function getTaskRecordNow() {
  return getTaskRecord(studentId, date, task.id);
}

function isGradeable(prepared) {
  return prepared.answerIndex !== null
    && prepared.answerIndex >= 0
    && prepared.answerIndex < prepared.options.length;
}

function formatAnswerText(prepared) {
  const idx = prepared.answerIndex;
  const label = choiceLabels[idx];
  const optionText = prepared.options[idx];
  if (!optionText || optionText === label) {
    return `?뺣떟: ${label}`;
  }
  return `?뺣떟: ${label} ${optionText}`;
}

function renderQuestion() {
  const question = task.questions[currentIndex];
  const prepared = preparedQuestions[currentIndex];
  const savedEntry = getTaskRecordNow().questionResults[question.id];
  const result = savedEntry?.result;
  selectedAnswer = typeof savedEntry?.selectedAnswer === "number" ? savedEntry.selectedAnswer : null;
  const gradeable = isGradeable(prepared);

  document.querySelector("#study-meta").textContent = `${dataset.studentName} 쨌 ${task.subjectName}${task.dayLabel ? ` 쨌 ${task.dayLabel}` : " 쨌 ?ㅻ뒛???숈뒿"}`;
  document.querySelector("#study-title").textContent = `${task.subjectName} ?숈뒿`;
  document.querySelector("#question-position").textContent = `${currentIndex + 1} / ${task.questions.length}`;
  document.querySelector("#question-number").textContent = `${question.number}踰?;
  document.querySelector("#question-page").textContent = question.page
    ? `援먯옱 ${question.page}履?
    : (question.scope || "");
  renderSharedStimuli(elements.stimuli, prepared.stimuli, katex);
  const mathErrors = renderMathText(elements.title, question.title, katex)
    + renderMathText(elements.body, prepared.prompt, katex);
  const mathErrorMessage = document.querySelector("#math-render-error");
  mathErrorMessage.hidden = mathErrors === 0;
  if (mathErrors) {
    mathErrorMessage.textContent = "?쇰? ?섏떇???쒖떆?섏? 紐삵빐 ?먮Ц ?쒓린瑜??④퍡 ?쒖떆?⑸땲?? ??臾명빆??寃?좏빐 二쇱꽭??";
  }

  renderOptions(prepared, result);
  elements.shortAnswerWrap.hidden = prepared.options.length > 0;
  elements.shortAnswerInput.value = "";
  elements.shortAnswerInput.disabled = result === "correct" || result === "wrong";
  elements.feedback.hidden = true;
  elements.feedback.className = "practice-feedback";
  elements.feedbackTitle.textContent = "";
  elements.feedbackAnswer.replaceChildren();
  elements.explanation.replaceChildren();
  elements.explanation.hidden = true;
  elements.toggleExplanation.hidden = true;
  elements.toggleExplanation.textContent = "??닿낵??蹂닿린";
  elements.selfCheck.hidden = true;
  elements.submit.hidden = prepared.options.length > 0;
  elements.submit.disabled = false;
  const hasSourceFeedback = prepared.answerIndex !== null || prepared.hasAnswerSection;
  elements.submit.textContent = hasSourceFeedback ? "?뺣떟쨌??닿낵??蹂닿린" : "?듭븞 ?뺤씤";
  elements.instruction.textContent = gradeable
    ? "蹂닿린?먯꽌 ?뺣떟???대┃?섎㈃ 諛붾줈 梨꾩젏?섍퀬 湲곕줉?쇱슂."
    : (prepared.options.length
      ? "蹂닿린瑜??좏깮????援먯옱?먯꽌 ?뺣떟???뺤씤?섍퀬 留욎쓬/?由쇱쓣 湲곕줉??二쇱꽭??"
      : "臾몄젣瑜??????듭븞???뺤씤?섍퀬 寃곌낵瑜?湲곕줉??二쇱꽭??");
  elements.skip.hidden = false;

  const imageContainer = document.querySelector("#question-images");
  imageContainer.replaceChildren();
  const allImages = question.images || [];
  const primaryImages = allImages.filter((path) => !path.endsWith("_q.jpg"));
  const fallbackScanImages = allImages.filter((path) => path.endsWith("_q.jpg"));
  const directImages = primaryImages.length ? primaryImages : fallbackScanImages;
  const toggleImages = primaryImages.length ? fallbackScanImages : [];

  for (const imagePath of directImages) {
    const image = document.createElement("img");
    image.src = imagePath;
    image.alt = `${question.number}踰?臾몄젣 ?대?吏`;
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
    imageContainer.append(image);
  }
  if (toggleImages.length) {
    const details = document.createElement("details");
    details.className = "source-image-toggle";
    const summary = document.createElement("summary");
    summary.textContent = "援먯옱 ?먮낯 ?대?吏 蹂닿린";
    details.append(summary);
    for (const imagePath of toggleImages) {
      const image = document.createElement("img");
      image.src = imagePath;
      image.alt = `${question.number}踰?援먯옱 ?먮낯 ?대?吏`;
      image.loading = "lazy";
      image.addEventListener("error", () => image.remove(), { once: true });
      details.append(image);
    }
    imageContainer.append(details);
  }
  for (const [buttonId, expected] of [["mark-correct", "correct"], ["mark-wrong", "wrong"]]) {
    const button = document.getElementById(buttonId);
    button.classList.toggle("is-selected", result === expected);
  }
  if (result === "correct" || result === "wrong") {
    showAnswerFeedback(prepared, result, true);
  }
  updateProgress();
}

function renderOptions(prepared, result) {
  elements.options.replaceChildren();
  elements.options.hidden = prepared.options.length === 0;
  for (const [index, optionText] of prepared.options.entries()) {
    const button = document.createElement("button");
    button.className = "practice-option";
    button.type = "button";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", "false");
    button.disabled = result === "correct" || result === "wrong";

    const label = document.createElement("span");
    label.className = "practice-option-label";
    label.textContent = choiceLabels[index];
    const content = document.createElement("span");
    content.className = "practice-option-content";
    renderMathText(content, optionText, katex);
    button.append(label, content);
    button.addEventListener("click", () => {
      if (elements.feedback.hidden === false) return;
      selectedAnswer = index;
      for (const choice of elements.options.querySelectorAll(".practice-option")) {
        const selected = choice === button;
        choice.classList.toggle("is-selected", selected);
        choice.setAttribute("aria-checked", String(selected));
      }
      submitAnswer();
    });
    elements.options.append(button);
  }
}

function updateProgress() {
  const record = getTaskRecordNow();
  const answered = Object.values(record.questionResults)
    .filter((entry) => entry.result === "correct" || entry.result === "wrong" || entry.result === "skipped").length;
  const percent = Math.round((answered / task.questions.length) * 100);
  document.querySelector("#task-progress").style.width = `${percent}%`;
  document.querySelector("#task-progress-text").textContent = `${answered} / ${task.questions.length}臾명빆 湲곕줉`;
  const seconds = getElapsedSeconds(record);
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  document.querySelector("#task-timer").textContent = `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")} 寃쎄낵`;
}

function saveResult(result) {
  const question = task.questions[currentIndex];
  try {
    saveQuestionResult(studentId, date, task.id, question.id, result, task.questions.length, selectedAnswer);
    updateProgress();
    return true;
  } catch (saveError) {
    showError(saveError.message);
    return false;
  }
}

function recordResult(result) {
  if (saveResult(result)) renderQuestion();
}

function showAnswerFeedback(prepared, result = null, alreadyRecorded = false) {
  const answerIndex = prepared.answerIndex;
  const hasGradeableAnswer = isGradeable(prepared);
  elements.feedback.hidden = false;

  if (result) {
    elements.feedback.classList.add(result === "correct" ? "is-correct" : "is-incorrect");
    elements.feedbackTitle.textContent = alreadyRecorded
      ? `湲곕줉??寃곌낵: ${result === "correct" ? "?뺣떟?댁뿉??" : "?ㅻ떟?댁뿉??"}`
      : (result === "correct" ? "?뺣떟?낅땲??" : "?ㅻ떟?낅땲??");
  } else {
    elements.feedback.classList.add("needs-self-check");
    elements.feedbackTitle.textContent = selectedAnswer !== null
      ? `?좏깮???? ${choiceLabels[selectedAnswer]} 쨌 ?뺣떟???뺤씤??二쇱꽭??`
      : "?뺣떟怨???닿낵?뺤쓣 ?뺤씤??二쇱꽭??";
  }

  if (answerIndex !== null && answerIndex >= 0) {
    renderMathText(elements.feedbackAnswer, formatAnswerText(prepared), katex);
  } else if (prepared.answerText) {
    renderMathText(elements.feedbackAnswer, `紐⑤쾾 ?뺣떟: ${prepared.answerText}`, katex);
  } else if (prepared.hasAnswerSection) {
    renderMathText(elements.feedbackAnswer, "?먮Ц ?뺣떟? ?덉쑝???좏깮吏? ?곌껐?????놁뒿?덈떎.", katex);
  } else {
    renderMathText(
      elements.feedbackAnswer,
      "??臾명빆? ?뺣떟 ?먮즺媛 ?놁뼱 援먯옱?먯꽌 ?뺤씤????留욎쓬/?由쇱쓣 湲곕줉??二쇱꽭??",
      katex,
    );
  }

  const hasExplanation = Boolean(prepared.explanation && prepared.explanation.trim());
  if (hasExplanation) {
    renderMathText(elements.explanation, prepared.explanation, katex);
    elements.toggleExplanation.hidden = false;
    elements.explanation.hidden = true;
    elements.toggleExplanation.textContent = "??닿낵??蹂닿린";
  } else {
    elements.explanation.replaceChildren();
    elements.explanation.hidden = true;
    elements.toggleExplanation.hidden = true;
  }

  for (const [index, button] of elements.options.querySelectorAll(".practice-option").entries()) {
    button.disabled = true;
    if (index === selectedAnswer) {
      button.classList.add("is-selected");
      button.setAttribute("aria-checked", "true");
    }
    if (hasGradeableAnswer && index === answerIndex) button.classList.add("is-correct");
    if (result === "wrong" && index === selectedAnswer) button.classList.add("is-incorrect");
  }
  elements.submit.hidden = true;
  elements.selfCheck.hidden = Boolean(result);
  elements.skip.hidden = Boolean(result);
}

function submitAnswer() {
  const prepared = preparedQuestions[currentIndex];
  if (prepared.options.length && selectedAnswer === null) return;

  if (isGradeable(prepared) && prepared.options.length) {
    const result = selectedAnswer === prepared.answerIndex ? "correct" : "wrong";
    if (!saveResult(result)) return;
    showAnswerFeedback(prepared, result);
    return;
  }
  showAnswerFeedback(prepared);
}

elements.toggleExplanation.addEventListener("click", () => {
  const isHidden = elements.explanation.hidden;
  elements.explanation.hidden = !isHidden;
  elements.toggleExplanation.textContent = isHidden ? "??닿낵???④린湲? : "??닿낵??蹂닿린";
});
document.querySelector("#study-submit").addEventListener("click", submitAnswer);
document.querySelector("#mark-correct").addEventListener("click", () => recordResult("correct"));
document.querySelector("#mark-wrong").addEventListener("click", () => recordResult("wrong"));
document.querySelector("#mark-skip").addEventListener("click", () => {
  if (!saveResult("skipped")) return;
  if (currentIndex + 1 < task.questions.length) {
    currentIndex += 1;
  }
  renderQuestion();
});
document.querySelector("#previous-question").addEventListener("click", () => {
  currentIndex = Math.max(0, currentIndex - 1);
  renderQuestion();
});
document.querySelector("#next-question").addEventListener("click", () => {
  currentIndex = Math.min(task.questions.length - 1, currentIndex + 1);
  renderQuestion();
});

async function initialize() {
  try {
    katex = await loadKatex().catch((katexError) => {
      console.warn("KaTeX could not be loaded; falling back to plain text.", katexError);
      return null;
    });
    dataset = await loadStudentData(studentId);
    const plan = createDailyPlan(dataset, date);
    task = plan.tasks[taskIndex];
    if (!task) throw new Error("?좏깮???숈뒿 ??ぉ??李얠? 紐삵뻽?댁슂. ?ㅻ뒛 ?숈뒿吏濡??뚯븘媛 ?ㅼ떆 ?쒖옉??二쇱꽭??");
    const subject = dataset.subjects.find((item) => item.id === task.subjectId);
    if (!subject) throw new Error("?숈뒿 怨쇰ぉ ?먮즺瑜?李얠? 紐삵뻽?댁슂. ?ㅻ뒛 ?숈뒿吏濡??뚯븘媛 ?ㅼ떆 ?쒖옉??二쇱꽭??");
    preparedQuestions = preparePracticeQuestions(subject.questions, task.questions);
    startTask(studentId, date, task.id);
    renderQuestion();
    window.setInterval(updateProgress, 1000);
  } catch (initError) {
    showError(initError.message);
    console.error("Could not open the study task.", initError);
  }
}

window.addEventListener("pagehide", () => {
  if (task) finishTaskSession(studentId, date, task.id);
});
document.addEventListener("visibilitychange", () => {
  if (!task) return;
  if (document.hidden) finishTaskSession(studentId, date, task.id);
  else startTask(studentId, date, task.id);
});

window.addEventListener("harumaster:sync-state", (event) => {
  if (elements.syncState) {
    elements.syncState.textContent = event.detail.message;
    elements.syncState.title = event.detail.message;
  }
});

initialize();
watchFirebaseSession(() => {}, { requireAuth: true });
