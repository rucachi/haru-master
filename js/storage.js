const STORAGE_KEY = "harumaster.study-records.v1";
const MAX_SINGLE_SESSION_SECONDS = 30 * 60;

function readRecords() {
  try {
    const records = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return records && typeof records === "object" ? records : {};
  } catch (error) {
    console.error("Could not read local study records.", error);
    return {};
  }
}

function writeRecords(records, changedRecord = null) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    window.dispatchEvent(new CustomEvent("harumaster:records-changed", {
      detail: { record: changedRecord },
    }));
  } catch (error) {
    console.error("Could not save local study records.", error);
    throw new Error("기기에 학습 기록을 저장하지 못했어요. 저장 공간을 확인해 주세요.");
  }
}

function recordKey(studentId, date, taskId) {
  return `${studentId}/${date}/${taskId}`;
}

export function mergeTwoRecords(localRecord, remoteRecord) {
  if (!localRecord) return remoteRecord;
  if (!remoteRecord) return localRecord;
  const mergedResults = { ...(localRecord.questionResults || {}) };
  for (const [qId, remoteEntry] of Object.entries(remoteRecord.questionResults || {})) {
    const localEntry = mergedResults[qId];
    const rTime = Date.parse(remoteEntry?.updatedAt || "") || 0;
    const lTime = Date.parse(localEntry?.updatedAt || "") || 0;
    if (!localEntry || rTime >= lTime) {
      mergedResults[qId] = remoteEntry;
    }
  }
  const remoteTime = Date.parse(remoteRecord.updatedAt || "") || 0;
  const localTime = Date.parse(localRecord.updatedAt || "") || 0;
  const base = remoteTime >= localTime ? remoteRecord : localRecord;
  return {
    ...base,
    questionResults: mergedResults,
    elapsedSeconds: Math.max(localRecord.elapsedSeconds || 0, remoteRecord.elapsedSeconds || 0),
    completed: Boolean(localRecord.completed || remoteRecord.completed),
    updatedAt: remoteTime >= localTime ? remoteRecord.updatedAt : localRecord.updatedAt,
  };
}

export function getTaskRecord(studentId, date, taskId) {
  return readRecords()[recordKey(studentId, date, taskId)] || {
    studentId,
    date,
    taskId,
    questionResults: {},
    elapsedSeconds: 0,
    activeSince: null,
    completed: false,
  };
}

export function getAllTaskRecords() {
  return Object.values(readRecords());
}

export function mergeRemoteRecords(remoteRecords) {
  const records = readRecords();
  const remoteKeys = new Set();
  const localRecordsToUpload = [];
  for (const remoteRecord of remoteRecords) {
    if (!remoteRecord || !remoteRecord.studentId || !remoteRecord.date || !remoteRecord.taskId) continue;
    const key = recordKey(remoteRecord.studentId, remoteRecord.date, remoteRecord.taskId);
    remoteKeys.add(key);
    const localRecord = records[key];
    if (!localRecord) {
      records[key] = remoteRecord;
      continue;
    }
    const merged = mergeTwoRecords(localRecord, remoteRecord);
    records[key] = merged;
    const remoteTime = Date.parse(remoteRecord.updatedAt || "") || 0;
    const localTime = Date.parse(localRecord.updatedAt || "") || 0;
    if (localTime > remoteTime || Object.keys(merged.questionResults).length > Object.keys(remoteRecord.questionResults || {}).length) {
      localRecordsToUpload.push(merged);
    }
  }
  for (const [key, localRecord] of Object.entries(records)) {
    if (!remoteKeys.has(key) && localRecord && localRecord.studentId && localRecord.date && localRecord.taskId) {
      localRecordsToUpload.push(localRecord);
    }
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch (error) {
    console.error("Could not merge Firebase study records into local storage.", error);
    throw new Error("동기화된 학습 기록을 기기에 저장하지 못했어요.");
  }
  window.dispatchEvent(new CustomEvent("harumaster:records-merged"));
  return localRecordsToUpload;
}

export function startTask(studentId, date, taskId) {
  const records = readRecords();
  const key = recordKey(studentId, date, taskId);
  const record = records[key] || {
    studentId,
    date,
    taskId,
    questionResults: {},
    elapsedSeconds: 0,
    activeSince: null,
    completed: false,
  };
  if (!record.activeSince && !record.completed) {
    record.activeSince = Date.now();
    record.updatedAt = new Date().toISOString();
    records[key] = record;
    writeRecords(records, record);
  }
}

export function finishTaskSession(studentId, date, taskId) {
  const records = readRecords();
  const key = recordKey(studentId, date, taskId);
  const record = records[key];
  if (!record || !record.activeSince) return;
  const delta = Math.max(0, Math.floor((Date.now() - record.activeSince) / 1000));
  record.elapsedSeconds += Math.min(MAX_SINGLE_SESSION_SECONDS, delta);
  record.activeSince = null;
  record.updatedAt = new Date().toISOString();
  records[key] = record;
  writeRecords(records, record);
}

export function getElapsedSeconds(record) {
  const activeSeconds = record.activeSince
    ? Math.min(MAX_SINGLE_SESSION_SECONDS, Math.max(0, Math.floor((Date.now() - record.activeSince) / 1000)))
    : 0;
  return (record.elapsedSeconds || 0) + activeSeconds;
}

export function saveQuestionResult(studentId, date, taskId, questionId, result, questionCount, selectedAnswer = null) {
  const records = readRecords();
  const key = recordKey(studentId, date, taskId);
  const record = records[key] || {
    studentId,
    date,
    taskId,
    questionResults: {},
    elapsedSeconds: 0,
    activeSince: null,
    completed: false,
  };
  const entry = { result, updatedAt: new Date().toISOString() };
  if (typeof selectedAnswer === "number" && Number.isInteger(selectedAnswer) && selectedAnswer >= 0) {
    entry.selectedAnswer = selectedAnswer;
  }
  record.questionResults[questionId] = entry;
  const finishedCount = Object.values(record.questionResults)
    .filter((item) => item.result === "correct" || item.result === "wrong" || item.result === "skipped").length;
  record.completed = finishedCount >= questionCount;
  record.updatedAt = new Date().toISOString();
  records[key] = record;
  writeRecords(records, record);
  return record;
}
