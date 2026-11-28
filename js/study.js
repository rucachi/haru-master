import { loadStudentData } from "./data-service.js";
import { createDailyPlan } from "./daily-plan.js";
import { watchFirebaseSession } from "./firebase-sync.js";
import { loadKatex, renderMathText, renderSharedStimuli } from "./math-renderer.js";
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
  feedback: document.querySelector("#study-feedback"),
  feedbackTitle: document.querySelector("#study-feedback-title"),
  feedbackAnswer: document.querySelector("#study-feedback-answer"),
  explanation: document.querySelector("#study-explanation"),
  submit: document.querySelector("#study-submit"),
  selfCheck: document.querySelector("#study-self-check"),
  skip: document.querySelector("#mark-skip"),
  stimuli: document.querySelector("#study-stimuli"),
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

function renderQuestion() {
  const question = task.questions[currentIndex];
  const prepared = preparedQuestions[currentIndex];
  const result = getTaskRecordNow().questionResults[question.id]?.result;
  selectedAnswer = null;
  document.querySelector("#study-meta").textContent = `${dataset.studentName} · ${task.subjectName} · 오늘의 학습`;
  document.querySelector("#study-title").textContent = `${task.subjectName} 학습`;
  document.querySelector("#question-position").textContent = `${currentIndex + 1} / ${task.questions.length}`;
  document.querySelector("#question-number").textContent = `${question.number}번`;
  document.querySelector("#question-page").textContent = question.page ? `교재 ${question.page}쪽` : "";
  renderSharedStimuli(elements.stimuli, prepared.stimuli, katex);
  const mathErrors = renderMathText(elements.title, question.title, katex)
    + renderMathText(elements.body, prepared.prompt, katex);
  const mathErrorMessage = document.querySelector("#math-render-error");
  mathErrorMessage.hidden = mathErrors === 0;
  if (mathErrors) {
    mathErrorMessage.textContent = "일부 수식을 표시하지 못해 원문 표기를 함께 표시합니다. 이 문항을 검토해 주세요.";
  }

  renderOptions(prepared, result);
  elements.feedback.hidden = true;
  elements.feedback.className = "practice-feedback";
  elements.feedbackTitle.textContent = "";
  elements.feedbackAnswer.replaceChildren();
  elements.explanation.replaceChildren();
  elements.selfCheck.hidden = true;
  elements.submit.hidden = false;
  elements.submit.disabled = prepared.options.length > 0;
  const hasSourceFeedback = prepared.answerIndex !== null || prepared.hasAnswerSection;
  elements.submit.textContent = hasSourceFeedback
    ? (prepared.options.length ? "제출 후 정답·해설 보기" : "정답·해설 보기")
    : (prepared.options.length ? "선택 답안 확인" : "답안 확인");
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
      elements.submit.disabled = false;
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
    saveQuestionResult(studentId, date, task.id, question.id, result, task.questions.length);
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
  const hasGradeableAnswer = answerIndex !== null
    && answerIndex >= 0
    && answerIndex < prepared.options.length;
  elements.feedback.hidden = false;

  if (result) {
    elements.feedback.classList.add(result === "correct" ? "is-correct" : "is-incorrect");
    elements.feedbackTitle.textContent = alreadyRecorded
      ? `기록된 결과: ${result === "correct" ? "맞았어요." : "틀렸어요."}`
      : (result === "correct" ? "정답입니다!" : "오답입니다.");
  } else {
    elements.feedback.classList.add("needs-self-check");
    elements.feedbackTitle.textContent = "정답과 해설을 확인해 주세요.";
  }

  if (answerIndex !== null && answerIndex >= 0) {
    const answerOption = prepared.options[answerIndex];
    renderMathText(
      elements.feedbackAnswer,
      `정답: ${choiceLabels[answerIndex]}${answerOption ? ` ${answerOption}` : ""}`,
      katex,
    );
  } else if (prepared.hasAnswerSection) {
    renderMathText(elements.feedbackAnswer, "원문 정답은 있으나 선택지와 연결할 수 없습니다.", katex);
  } else {
    renderMathText(
      elements.feedbackAnswer,
      "정답 자료가 없습니다. 교재에서 확인한 뒤 결과를 기록해 주세요.",
      katex,
    );
  }
  renderMathText(elements.explanation, prepared.explanation || "제공된 해설이 없습니다.", katex);

  for (const [index, button] of elements.options.querySelectorAll(".practice-option").entries()) {
    button.disabled = true;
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

  const hasGradeableAnswer = prepared.answerIndex !== null
    && prepared.answerIndex >= 0
    && prepared.answerIndex < prepared.options.length;
  if (hasGradeableAnswer && prepared.options.length) {
    const result = selectedAnswer === prepared.answerIndex ? "correct" : "wrong";
    if (!saveResult(result)) return;
    showAnswerFeedback(prepared, result);
    return;
  }
  showAnswerFeedback(prepared);
}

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

initialize();
watchFirebaseSession(() => {}, { requireAuth: true });
