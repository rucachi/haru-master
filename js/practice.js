import { loadStudentData } from "./data-service.js";
import { loadKatex, renderMathText, renderSharedStimuli } from "./math-renderer.js?v=20261129c";
import { preparePracticeQuestions } from "./practice-question.js";
import { watchFirebaseSession } from "./firebase-sync.js";
import {
  finishTaskSession,
  getTaskRecord,
  saveQuestionResult,
  startTask,
} from "./storage.js";

const elements = {
  setup: document.querySelector("#practice-setup"),
  session: document.querySelector("#practice-session"),
  result: document.querySelector("#practice-result"),
  error: document.querySelector("#practice-error"),
  student: document.querySelector("#practice-student"),
  order: document.querySelector("#practice-order"),
  count: document.querySelector("#practice-count"),
  subjects: document.querySelector("#practice-subjects"),
  total: document.querySelector("#practice-total"),
  selection: document.querySelector("#practice-selection"),
  start: document.querySelector("#practice-start"),
  back: document.querySelector("#practice-back"),
  position: document.querySelector("#practice-position"),
  score: document.querySelector("#practice-score"),
  progress: document.querySelector("#practice-progress"),
  progressLabel: document.querySelector("#practice-progress-label"),
  answered: document.querySelector("#practice-answered"),
  accuracy: document.querySelector("#practice-accuracy"),
  number: document.querySelector("#practice-number"),
  page: document.querySelector("#practice-page"),
  title: document.querySelector("#practice-title"),
  prompt: document.querySelector("#practice-prompt"),
  images: document.querySelector("#practice-images"),
  stimuli: document.querySelector("#practice-stimuli"),
  options: document.querySelector("#practice-options"),
  shortAnswerWrap: document.querySelector("#practice-short-answer-wrap"),
  shortAnswerInput: document.querySelector("#practice-short-answer"),
  feedback: document.querySelector("#practice-feedback"),
  feedbackTitle: document.querySelector("#practice-feedback-title"),
  feedbackAnswer: document.querySelector("#practice-feedback-answer"),
  explanation: document.querySelector("#practice-explanation"),
  toggleExplanation: document.querySelector("#practice-toggle-explanation"),
  sourceNote: document.querySelector("#practice-source-note"),
  syncState: document.querySelector("#sync-state"),
  submit: document.querySelector("#practice-submit"),
  selfCheck: document.querySelector("#practice-self-check"),
  markCorrect: document.querySelector("#practice-mark-correct"),
  markWrong: document.querySelector("#practice-mark-wrong"),
  skip: document.querySelector("#practice-skip"),
  next: document.querySelector("#practice-next"),
  resultSummary: document.querySelector("#practice-result-summary"),
  resultBreakdown: document.querySelector("#practice-result-breakdown"),
  retry: document.querySelector("#practice-retry"),
  home: document.querySelector("#practice-home"),
};
const choiceLabels = ["①", "②", "③", "④", "⑤"];

let dataset;
let katex;
let selectedSubjectId = null;
let state = null;

function showError(message) {
  elements.error.textContent = message;
  elements.error.hidden = false;
}

function showView(view) {
  elements.setup.hidden = view !== "setup";
  elements.session.hidden = view !== "session";
  elements.result.hidden = view !== "result";
  elements.error.hidden = true;
}

function renderSubjects() {
  elements.subjects.replaceChildren();
  const totalCount = dataset.subjects.reduce((sum, subject) => sum + subject.questions.length, 0);
  elements.total.textContent = `총 ${totalCount}문항`;

  for (const subject of dataset.subjects) {
    const button = document.createElement("button");
    button.className = "practice-subject";
    button.type = "button";
    button.setAttribute("aria-pressed", "false");

    const name = document.createElement("strong");
    name.textContent = subject.name;
    const count = document.createElement("span");
    count.textContent = `${subject.questions.length}문항`;
    button.append(name, count);
    button.addEventListener("click", () => {
      selectedSubjectId = subject.id;
      for (const card of elements.subjects.querySelectorAll(".practice-subject")) {
        const selected = card === button;
        card.classList.toggle("is-selected", selected);
        card.setAttribute("aria-pressed", String(selected));
      }
      elements.selection.textContent = `${subject.name}에서 이번 세션에 풀 문항 수를 선택해 주세요.`;
      elements.start.disabled = false;
    });
    elements.subjects.append(button);
  }
}

async function loadDataset(studentId) {
  elements.start.disabled = true;
  elements.subjects.replaceChildren();
  elements.total.textContent = "문항을 불러오는 중";
  try {
    dataset = await loadStudentData(studentId);
    selectedSubjectId = null;
    renderSubjects();
    elements.selection.textContent = `${dataset.studentName}의 과목을 선택해 주세요.`;
  } catch (error) {
    showError(error.message);
    elements.total.textContent = "자료 없음";
    console.error("Could not load question-bank data.", error);
  }
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

function getLocalDateString() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function startPractice() {
  const subject = dataset.subjects.find((item) => item.id === selectedSubjectId);
  if (!subject) {
    showError("먼저 풀 과목을 선택해 주세요.");
    return;
  }

  const pool = elements.order.value === "random" ? shuffle(subject.questions) : [...subject.questions];
  const count = elements.count.value === "all" ? pool.length : Math.min(Number(elements.count.value), pool.length);
  const questions = pool.slice(0, count);
  const date = getLocalDateString();
  const taskId = `practice-${subject.id}-${Date.now().toString(36)}`;
  state = {
    studentId: dataset.studentId,
    subject,
    questions,
    preparedQuestions: preparePracticeQuestions(subject.questions, questions),
    date,
    taskId,
    index: 0,
    score: 0,
    answered: 0,
    selectedAnswer: null,
    recorded: false,
  };
  startTask(state.studentId, state.date, state.taskId);
  showView("session");
  renderQuestion();
}

function updateStats() {
  const total = state.questions.length;
  const progress = Math.round((state.index / total) * 100);
  elements.progress.style.width = `${progress}%`;
  elements.progressLabel.textContent = `진행률 ${progress}%`;
  elements.answered.textContent = `${state.answered} / ${total}`;
  elements.accuracy.textContent = state.answered
    ? `${Math.round((state.score / state.answered) * 100)}%`
    : "—";
  elements.score.textContent = `현재 점수 ${state.score}`;
}

function renderImages(question) {
  elements.images.replaceChildren();
  const allImages = question.images || [];
  const primaryImages = allImages.filter((path) => !path.endsWith("_q.jpg"));
  const fallbackScanImages = allImages.filter((path) => path.endsWith("_q.jpg"));
  const directImages = primaryImages.length ? primaryImages : fallbackScanImages;
  const toggleImages = primaryImages.length ? fallbackScanImages : [];

  for (const imagePath of directImages) {
    const image = document.createElement("img");
    image.src = imagePath;
    image.alt = `${question.number}번 문항 그림`;
    image.loading = "lazy";
    image.addEventListener("error", () => image.remove(), { once: true });
    elements.images.append(image);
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
    elements.images.append(details);
  }
}

function renderOptions(prepared) {
  elements.options.replaceChildren();
  elements.options.hidden = prepared.options.length === 0;
  prepared.options.forEach((optionText, index) => {
    const button = document.createElement("button");
    button.className = "practice-option";
    button.type = "button";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", "false");
    button.disabled = false;

    const label = document.createElement("span");
    label.className = "practice-option-label";
    label.textContent = choiceLabels[index];
    const content = document.createElement("span");
    content.className = "practice-option-content";
    renderMathText(content, optionText, katex);
    button.append(label, content);
    button.addEventListener("click", () => {
      if (state.recorded || !elements.feedback.hidden) return;
      state.selectedAnswer = index;
      for (const choice of elements.options.querySelectorAll(".practice-option")) {
        const selected = choice === button;
        choice.classList.toggle("is-selected", selected);
        choice.setAttribute("aria-checked", String(selected));
      }
      submitAnswer();
    });
    elements.options.append(button);
  });
}

function renderQuestion() {
  const question = state.questions[state.index];
  const prepared = state.preparedQuestions[state.index];
  state.selectedAnswer = null;
  state.recorded = false;

  elements.position.textContent = `${state.index + 1} / ${state.questions.length}`;
  elements.number.textContent = `${question.number}번`;
  elements.page.textContent = question.page ? `교재 ${question.page}쪽` : (question.scope || "");
  renderSharedStimuli(elements.stimuli, prepared.stimuli, katex);
  renderMathText(elements.title, question.title || `${question.number}번 문제`, katex);
  renderMathText(elements.prompt, prepared.prompt, katex);
  renderImages(question);
  renderOptions(prepared);
  elements.shortAnswerWrap.hidden = prepared.options.length > 0;
  elements.shortAnswerInput.value = "";
  elements.shortAnswerInput.disabled = false;

  elements.feedback.hidden = true;
  elements.feedback.className = "practice-feedback";
  elements.feedbackTitle.textContent = "";
  elements.feedbackAnswer.replaceChildren();
  elements.explanation.replaceChildren();
  elements.explanation.hidden = true;
  elements.toggleExplanation.hidden = true;
  elements.toggleExplanation.textContent = "풀이과정 보기";
  elements.selfCheck.hidden = true;
  elements.next.hidden = true;
  elements.skip.hidden = false;
  elements.submit.hidden = prepared.options.length > 0;
  elements.submit.disabled = false;
  const hasSourceFeedback = prepared.answerIndex !== null || prepared.hasAnswerSection;
  elements.submit.textContent = hasSourceFeedback ? "정답·풀이과정 보기" : "답안 확인";

  if (prepared.answerIndex !== null && prepared.answerIndex < prepared.options.length) {
    elements.sourceNote.textContent = "보기를 클릭하면 바로 채점되고 기록되며, 풀이과정을 볼 수 있어요.";
  } else if (prepared.hasAnswerSection) {
    elements.sourceNote.textContent = "원문 정답과 풀이과정을 보여 드리고, 결과는 직접 기록합니다.";
  } else {
    elements.sourceNote.textContent = "정답 데이터가 없는 문항은 교재에서 확인한 뒤 직접 기록해 주세요.";
  }
  updateStats();
}

function saveResult(result) {
  const question = state.questions[state.index];
  try {
    saveQuestionResult(
      state.studentId,
      state.date,
      state.taskId,
      question.id,
      result,
      state.questions.length,
      state.selectedAnswer,
    );
    if (result === "correct" || result === "wrong") {
      state.answered += 1;
      if (result === "correct") state.score += 1;
    }
    state.recorded = true;
    updateStats();
    return true;
  } catch (error) {
    showError(error.message);
    return false;
  }
}

function showExplanation(prepared) {
  const hasExplanation = Boolean(prepared.explanation && prepared.explanation.trim());
  if (hasExplanation) {
    renderMathText(elements.explanation, prepared.explanation, katex);
    elements.explanation.hidden = true;
    elements.toggleExplanation.hidden = false;
    elements.toggleExplanation.textContent = "풀이과정 보기";
  } else {
    elements.explanation.replaceChildren();
    elements.explanation.hidden = true;
    elements.toggleExplanation.hidden = true;
  }
}

function submitAnswer() {
  const prepared = state.preparedQuestions[state.index];
  const hasGradeableAnswer = prepared.answerIndex !== null
    && prepared.answerIndex >= 0
    && prepared.answerIndex < prepared.options.length;

  if (prepared.options.length && state.selectedAnswer === null) return;

  elements.feedback.hidden = false;
  if (hasGradeableAnswer && prepared.options.length) {
    const correct = state.selectedAnswer === prepared.answerIndex;
    if (!saveResult(correct ? "correct" : "wrong")) return;
    elements.feedback.classList.add(correct ? "is-correct" : "is-incorrect");
    elements.feedbackTitle.textContent = correct ? "정답입니다!" : "오답입니다.";
    renderMathText(
      elements.feedbackAnswer,
      `정답: ${choiceLabels[prepared.answerIndex]}${prepared.options[prepared.answerIndex] === choiceLabels[prepared.answerIndex]
        ? ""
        : ` ${prepared.options[prepared.answerIndex]}`}`,
      katex,
    );
    showExplanation(prepared);
    elements.options.querySelectorAll(".practice-option").forEach((button, index) => {
      button.disabled = true;
      if (index === prepared.answerIndex) button.classList.add("is-correct");
      if (index === state.selectedAnswer && !correct) button.classList.add("is-incorrect");
    });
    elements.submit.hidden = true;
    elements.skip.hidden = true;
    elements.next.hidden = false;
    return;
  }

  elements.feedback.classList.add("needs-self-check");
  elements.feedbackTitle.textContent = state.selectedAnswer !== null
    ? `선택한 답: ${choiceLabels[state.selectedAnswer]} · 정답을 확인해 주세요.`
    : "답안을 확인해 주세요.";
  if (prepared.answerIndex !== null) {
    const label = choiceLabels[prepared.answerIndex];
    renderMathText(elements.feedbackAnswer, `정답: ${label}`, katex);
  } else if (prepared.answerText) {
    renderMathText(elements.feedbackAnswer, `모범 정답: ${prepared.answerText}`, katex);
  } else {
    renderMathText(
      elements.feedbackAnswer,
      "자동 채점용 정답이 없습니다. 교재에서 확인한 뒤 결과를 기록해 주세요.",
      katex,
    );
  }
  showExplanation(prepared);
  elements.options.querySelectorAll(".practice-option").forEach((button) => {
    button.disabled = true;
  });
  elements.submit.hidden = true;
  elements.selfCheck.hidden = false;
}

function nextQuestion() {
  if (state.index + 1 >= state.questions.length) {
    finishPractice();
    return;
  }
  state.index += 1;
  renderQuestion();
}

function skipQuestion() {
  if (!saveResult("skipped")) return;
  nextQuestion();
}

function createResultStat(label, value) {
  const item = document.createElement("div");
  item.className = "practice-result-stat";
  const strong = document.createElement("strong");
  strong.textContent = value;
  const caption = document.createElement("span");
  caption.textContent = label;
  item.append(strong, caption);
  return item;
}

function finishPractice() {
  finishTaskSession(state.studentId, state.date, state.taskId);
  const accuracy = state.answered
    ? `${Math.round((state.score / state.answered) * 100)}%`
    : "기록 없음";
  const skipped = state.questions.length - state.answered;
  elements.resultSummary.textContent = `${state.questions.length}문항 풀이 완료 · 정답 ${state.score} · 오답 ${state.answered - state.score} · 건너뜀 ${skipped}`;
  elements.resultBreakdown.replaceChildren(
    createResultStat("선택 문항", String(state.questions.length)),
    createResultStat("정답", String(state.score)),
    createResultStat("기록 정답률", accuracy),
  );
  elements.progress.style.width = "100%";
  showView("result");
}

function returnToSetup() {
  if (state && !state.recorded && state.index > 0
    && !window.confirm("진행 중인 세션을 끝낼까요? 기록한 결과는 저장되어 있어요.")) {
    return;
  }
  if (state) finishTaskSession(state.studentId, state.date, state.taskId);
  state = null;
  showView("setup");
}

elements.student.addEventListener("change", () => loadDataset(elements.student.value));
elements.start.addEventListener("click", startPractice);
elements.submit.addEventListener("click", submitAnswer);
elements.toggleExplanation.addEventListener("click", () => {
  const isHidden = elements.explanation.hidden;
  elements.explanation.hidden = !isHidden;
  elements.toggleExplanation.textContent = isHidden ? "풀이과정 숨기기" : "풀이과정 보기";
});
window.addEventListener("harumaster:sync-state", (event) => {
  if (elements.syncState) {
    elements.syncState.textContent = event.detail.message;
    elements.syncState.title = event.detail.message;
  }
});
elements.skip.addEventListener("click", skipQuestion);
elements.next.addEventListener("click", nextQuestion);
elements.markCorrect.addEventListener("click", () => {
  if (saveResult("correct")) {
    elements.selfCheck.hidden = true;
    elements.feedbackTitle.textContent = "결과를 기록했어요.";
    elements.skip.hidden = true;
    elements.next.hidden = false;
  }
});
elements.markWrong.addEventListener("click", () => {
  if (saveResult("wrong")) {
    elements.selfCheck.hidden = true;
    elements.feedbackTitle.textContent = "결과를 기록했어요.";
    elements.skip.hidden = true;
    elements.next.hidden = false;
  }
});
elements.back.addEventListener("click", returnToSetup);
elements.home.addEventListener("click", returnToSetup);
elements.retry.addEventListener("click", startPractice);
window.addEventListener("pagehide", () => {
  if (state) finishTaskSession(state.studentId, state.date, state.taskId);
});
document.addEventListener("visibilitychange", () => {
  if (!state) return;
  if (document.hidden) finishTaskSession(state.studentId, state.date, state.taskId);
  else startTask(state.studentId, state.date, state.taskId);
});

async function initialize() {
  try {
    katex = await loadKatex().catch((katexError) => {
      console.warn("KaTeX could not be loaded; falling back to plain text.", katexError);
      return null;
    });
    const activeStudent = localStorage.getItem("harumaster.active-student");
    if (activeStudent === "chahye" || activeStudent === "nakyeong") {
      elements.student.value = activeStudent;
    }
    await loadDataset(elements.student.value);
  } catch (error) {
    showError(error.message);
    console.error("Could not initialize question-bank practice.", error);
  }
}

watchFirebaseSession(() => {}, { requireAuth: true });
initialize();
