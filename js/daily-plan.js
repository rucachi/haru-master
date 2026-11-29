export const DEFAULT_EXAM_DATES = {
  chahye: "2026-12-31",
  nakyeong: "2027-03-05",
};

const DAILY_MINUTES = 90;
const DEFAULT_QUESTION_MINUTES = 5;

function getQuestionMinutes(question) {
  const minutes = Number(question.estimatedMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_QUESTION_MINUTES;
}

function getQuestionsForTask(subject, dateNumber, minutes) {
  const questions = subject.questions;
  const questionCount = Math.max(1, Math.floor(minutes / DEFAULT_QUESTION_MINUTES));
  const start = (dateNumber * questionCount) % questions.length;
  const selected = [];
  let plannedMinutes = 0;

  for (let index = 0; index < questions.length; index += 1) {
    const question = questions[(start + index) % questions.length];
    const questionMinutes = getQuestionMinutes(question);
    if (selected.length && plannedMinutes + questionMinutes > minutes) break;
    selected.push(question);
    plannedMinutes += questionMinutes;
  }
  return selected;
}

function dayNumber(dateString) {
  const date = new Date(`${dateString}T00:00:00`);
  return Math.floor(date.getTime() / 86400000);
}

export function examDaysRemaining(studentId, today = new Date()) {
  const target = new Date(`${DEFAULT_EXAM_DATES[studentId]}T00:00:00`);
  const current = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.ceil((target - current) / 86400000));
}

export function resolveWeeklyScheduleEntry(schedule, dateString) {
  if (!Array.isArray(schedule) || !schedule.length) return null;
  const exact = schedule.find((entry) => entry.date === dateString);
  if (exact) return exact;
  const upcoming = schedule.find((entry) => entry.date >= dateString);
  return upcoming || schedule[schedule.length - 1];
}

export function createDailyPlan(dataset, dateString) {
  const availableSubjects = (dataset.subjects || []).filter(
    (subject) => Array.isArray(subject.questions) && subject.questions.length > 0,
  );
  if (!availableSubjects.length) {
    return { date: dateString, totalMinutes: DAILY_MINUTES, tasks: [] };
  }

  if (Array.isArray(dataset.weeklySchedule) && dataset.weeklySchedule.length > 0) {
    const entry = resolveWeeklyScheduleEntry(dataset.weeklySchedule, dateString);
    const baseMinutes = Math.floor(DAILY_MINUTES / availableSubjects.length);
    const extraMinutes = DAILY_MINUTES % availableSubjects.length;
    const tasks = [];

    for (let slot = 0; slot < availableSubjects.length; slot += 1) {
      const subject = availableSubjects[slot];
      const dayQuestions = subject.questions.filter((q) => q.day === entry.day);
      if (!dayQuestions.length) continue;
      const minutes = baseMinutes + (slot < extraMinutes ? 1 : 0);
      tasks.push({
        id: `${subject.id}-day-${entry.day}`,
        subjectId: subject.id,
        subjectName: subject.name,
        minutes,
        day: entry.day,
        week: entry.week,
        dayLabel: entry.label,
        scope: dayQuestions[0]?.scope || "",
        questions: dayQuestions,
      });
    }

    return {
      date: dateString,
      scheduleEntry: entry,
      totalMinutes: tasks.reduce((sum, task) => sum + task.minutes, 0),
      tasks,
    };
  }

  const offset = ((dayNumber(dateString) % availableSubjects.length) + availableSubjects.length)
    % availableSubjects.length;
  const baseMinutes = Math.floor(DAILY_MINUTES / availableSubjects.length);
  const extraMinutes = DAILY_MINUTES % availableSubjects.length;
  const tasks = [];

  for (let slot = 0; slot < availableSubjects.length; slot += 1) {
    const subject = availableSubjects[slot];
    const minutes = baseMinutes + (slot < extraMinutes ? 1 : 0);
    const legacySlot = (slot - offset + availableSubjects.length) % availableSubjects.length;
    tasks.push({
      id: `${subject.id}-${legacySlot + 1}`,
      subjectId: subject.id,
      subjectName: subject.name,
      minutes,
      questions: getQuestionsForTask(subject, dayNumber(dateString), minutes),
    });
  }

  return {
    date: dateString,
    totalMinutes: tasks.reduce((sum, task) => sum + task.minutes, 0),
    tasks,
  };
}
