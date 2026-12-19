import { loadStudentData } from "./data-service.js";
import { createDailyPlan } from "./daily-plan.js?v=20261218b";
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
const choiceLabels = ["①", "②", "③", "④", "⑤"];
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
    return `정답: ${label}`;
  }
  return `정답: ${label} ${optionText}`;
}

function renderQuestion() {
  const question = task.questions[currentIndex];
  const prepared = preparedQuestions[currentIndex];
  const savedEntry = getTaskRecordNow().questionResults[question.id];
  const result = savedEntry?.result;
  selectedAnswer = typeof savedEntry?.selectedAnswer === "number" ? savedEntry.selectedAnswer : null;
  const gradeable = isGradeable(prepared);

  document.querySelector("#study-meta").textContent = `${dataset.studentName} · ${task.subjectName}${task.dayLabel ? ` · ${task.dayLabel}` : " · 오늘의 학습"}`;
  document.querySelector("#study-title").textContent = `${task.subjectName} 학습`;
  document.querySelector("#question-position").textContent = `${currentIndex + 1} / ${task.questions.length}`;
  document.querySelector("#question-number").textContent = `${question.number}번`;
  document.querySelector("#question-page").textContent = question.page
    ? `교재 ${question.page}쪽`
    : (question.scope || "");
  renderSharedStimuli(elements.stimuli, prepared.stimuli, katex);
  const mathErrors = renderMathText(elements.title, question.title, katex)
    + renderMathText(elements.body, prepared.prompt, katex);
  const mathErrorMessage = document.querySelector("#math-render-error");
  mathErrorMessage.hidden = mathErrors === 0;
  if (mathErrors) {
    mathErrorMessage.textContent = "일부 수식을 표시하지 못해 원문 표기를 함께 표시합니다. 이 문항을 검토해 주세요.";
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
  elements.toggleExplanation.textContent = "풀이과정 보기";
  elements.selfCheck.hidden = true;
  elements.submit.hidden = prepared.options.length > 0;
  elements.submit.disabled = false;
  const hasSourceFeedback = prepared.answerIndex !== null || prepared.hasAnswerSection;
  elements.submit.textContent = hasSourceFeedback ? "정답·풀이과정 보기" : "답안 확인";
  elements.instruction.textContent = gradeable
    ? "보기에서 정답을 클릭하면 바로 채점되고 기록돼요."
    : (prepared.options.length
      ? "보기를 선택한 뒤 교재에서 정답을 확인하고 맞음/틀림을 기록해 주세요."
      : "문제를 푼 뒤 답안을 확인하고 결과를 기록해 주세요.");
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
    image.alt = `${question.number}번 문제 이미지`;
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
    imageContainer.append(image);
  }
  if (toggleImages.length) {
    const details = document.createElement("details");
    details.className = "source-image-toggle";
    const summary = document.createElement("summary");
    summary.textContent = "교재 원본 이미지 보기";
    details.append(summary);
    for (const imagePath of toggleImages) {
      const image = document.createElement("img");
      image.src = imagePath;
      image.alt = `${question.number}번 교재 원본 이미지`;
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
  document.querySelector("#task-progress-text").textContent = `${answered} / ${task.questions.length}문항 기록`;
  const seconds = getElapsedSeconds(record);
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  document.querySelector("#task-timer").textContent = `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")} 경과`;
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
      ? `기록된 결과: ${result === "correct" ? "정답이에요." : "오답이에요."}`
      : (result === "correct" ? "정답입니다!" : "오답입니다.");
  } else {
    elements.feedback.classList.add("needs-self-check");
    elements.feedbackTitle.textContent = selectedAnswer !== null
      ? `선택한 답: ${choiceLabels[selectedAnswer]} · 정답을 확인해 주세요.`
      : "정답과 풀이과정을 확인해 주세요.";
  }

  if (answerIndex !== null && answerIndex >= 0) {
    renderMathText(elements.feedbackAnswer, formatAnswerText(prepared), katex);
  } else if (prepared.answerText) {
    renderMathText(elements.feedbackAnswer, `모범 정답: ${prepared.answerText}`, katex);
  } else if (prepared.hasAnswerSection) {
    renderMathText(elements.feedbackAnswer, "원문 정답은 있으나 선택지와 연결할 수 없습니다.", katex);
  } else {
    renderMathText(
      elements.feedbackAnswer,
      "이 문항은 정답 자료가 없어 교재에서 확인한 뒤 맞음/틀림을 기록해 주세요.",
      katex,
    );
  }

  const hasExplanation = Boolean(prepared.explanation && prepared.explanation.trim());
  if (hasExplanation) {
    renderMathText(elements.explanation, prepared.explanation, katex);
    elements.toggleExplanation.hidden = false;
    elements.explanation.hidden = true;
    elements.toggleExplanation.textContent = "풀이과정 보기";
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
  elements.toggleExplanation.textContent = isHidden ? "풀이과정 숨기기" : "풀이과정 보기";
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
    if (!task) throw new Error("선택한 학습 항목을 찾지 못했어요. 오늘 학습지로 돌아가 다시 시작해 주세요.");
    const subject = dataset.subjects.find((item) => item.id === task.subjectId);
    if (!subject) throw new Error("학습 과목 자료를 찾지 못했어요. 오늘 학습지로 돌아가 다시 시작해 주세요.");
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
