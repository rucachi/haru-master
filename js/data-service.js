export async function loadStudentData(studentId) {
  const response = await fetch(`build/private-data/${encodeURIComponent(studentId)}.json`, {
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 404) {
      throw new Error("학습 자료를 찾지 못했어요. 먼저 `python scripts/build_dataset.py`를 실행해 주세요.");
    }
    throw new Error(`학습 자료를 불러오지 못했어요. (HTTP ${response.status})`);
  }

  const dataset = await response.json();
  if (dataset.studentId !== studentId || !Array.isArray(dataset.subjects)) {
    throw new Error("학습 자료 형식이 올바르지 않아요. 데이터 빌드 결과를 확인해 주세요.");
  }
  return {
    ...dataset,
    subjects: dataset.subjects.filter((subject) => subject && subject.id !== "math"),
  };
}

export async function loadVocabularyData() {
  const response = await fetch("build/private-data/vocabulary.json", {
    cache: "no-store",
  });
  if (!response.ok) {
    if (response.status === 404) {
      throw new Error("영어 어휘 자료를 찾지 못했어요. 먼저 `python scripts/build_dataset.py`를 실행해 주세요.");
    }
    throw new Error(`영어 어휘 자료를 불러오지 못했어요. (HTTP ${response.status})`);
  }
  const dataset = await response.json();
  if (!dataset || !Array.isArray(dataset.words) || !dataset.words.length) {
    throw new Error("영어 어휘 자료 형식이 올바르지 않아요.");
  }
  return dataset;
}
