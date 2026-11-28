import { getAllTaskRecords, mergeRemoteRecords, mergeTwoRecords } from "./storage.js";

const FIRESTORE_CDN = "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

function emitSyncState(state, message) {
  window.dispatchEvent(new CustomEvent("harumaster:sync-state", {
    detail: { state, message },
  }));
}

function profileStudentIds(profile) {
  if (profile.role === "parent" && Array.isArray(profile.studentIds)) {
    return [...new Set(profile.studentIds.filter((id) => typeof id === "string"))];
  }
  if (profile.role === "student" && typeof profile.studentId === "string") {
    return [profile.studentId];
  }
  return [];
}

function recordDocumentId(record) {
  return `${record.studentId}__${record.date}__${record.taskId}`;
}

export function watchFirebaseSession(onSession) {
  let cancelled = false;
  let authUnsubscribe = null;
  let sessionCleanup = null;

  Promise.all([import(FIRESTORE_CDN), import("./firebase-client.js")])
    .then(([firestore, client]) => {
      if (cancelled) return;
      const { collection, doc, getDoc, onSnapshot, query, runTransaction, where } = firestore;
      const { auth, db, onAuthStateChanged } = client;

      async function saveRecordIfNewer(record) {
        if (!record || !record.studentId || !record.date || !record.taskId) return;
        const normalizedRecord = {
          ...record,
          elapsedSeconds: Math.max(0, Math.floor(Number(record.elapsedSeconds) || 0)),
          activeSince: typeof record.activeSince === "number" ? Math.floor(record.activeSince) : null,
          completed: Boolean(record.completed),
          updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
        };
        const documentRef = doc(db, "studyRecords", recordDocumentId(normalizedRecord));
        await runTransaction(db, async (transaction) => {
          const snapshot = await transaction.get(documentRef);
          const existing = snapshot.exists() ? snapshot.data() : null;
          if (!existing) {
            transaction.set(documentRef, normalizedRecord);
            return;
          }
          const merged = mergeTwoRecords(normalizedRecord, existing);
          const localUpdatedAt = Date.parse(normalizedRecord.updatedAt || "") || 0;
          const cloudUpdatedAt = Date.parse(existing.updatedAt || "") || 0;
          const mergedCount = Object.keys(merged.questionResults || {}).length;
          const cloudCount = Object.keys(existing.questionResults || {}).length;
          if (localUpdatedAt > cloudUpdatedAt || mergedCount > cloudCount) {
            transaction.set(documentRef, merged);
          }
        });
      }

      authUnsubscribe = onAuthStateChanged(auth, async (user) => {
        if (sessionCleanup) {
          sessionCleanup();
          sessionCleanup = null;
        }
        if (!user) {
          onSession({ user: null, profile: null });
          emitSyncState("local", "이 기기에 저장됨 · Firebase 로그인 필요");
          return;
        }
        try {
          const snapshot = await getDoc(doc(db, "users", user.uid));
          const profile = snapshot.exists() ? snapshot.data() : null;
          onSession({ user, profile });
          if (!profile) {
            emitSyncState("unlinked", "로그인됨 · 가족 프로필 연결 필요");
            return;
          }

          const studentIds = profileStudentIds(profile);
          if (!studentIds.length) {
            emitSyncState("unlinked", "가족 프로필의 권한 설정을 확인해 주세요");
            return;
          }

          emitSyncState("syncing", "Firebase와 학습 기록을 동기화 중");
          const recordsQuery = query(
            collection(db, "studyRecords"),
            where("studentId", "in", studentIds),
          );
          const unsubscribe = onSnapshot(recordsQuery, (querySnapshot) => {
            const cloudRecords = querySnapshot.docs.map((item) => item.data());
            const localRecords = mergeRemoteRecords(cloudRecords);
            Promise.all(localRecords.map(saveRecordIfNewer))
              .then(() => emitSyncState("synced", `Firebase 동기화 완료 · ${user.email || "가족 계정"}`))
              .catch((error) => {
                console.error("Could not upload local study records.", error);
                emitSyncState("error", "일부 학습 기록을 Firebase에 저장하지 못했어요");
              });
          }, (error) => {
            console.error("Could not read study records from Firebase.", error);
            emitSyncState("error", "Firebase 기록을 불러오지 못했어요. 보안 규칙과 연결 상태를 확인해 주세요.");
          });

          const uploadRecords = (recordsToUpload) => {
            const eligible = recordsToUpload.filter((record) => record && studentIds.includes(record.studentId));
            if (!eligible.length) return;
            Promise.all(eligible.map(saveRecordIfNewer))
              .then(() => emitSyncState("synced", `Firebase 동기화 완료 · ${user.email || "가족 계정"}`))
              .catch((error) => {
                console.error("Could not upload local study records.", error);
                emitSyncState("error", "일부 학습 기록을 Firebase에 저장하지 못했어요");
              });
          };

          const handleRecordsChanged = (event) => {
            const changed = event?.detail?.record;
            if (changed) {
              uploadRecords([changed]);
            } else {
              uploadRecords(getAllTaskRecords());
            }
          };

          uploadRecords(getAllTaskRecords());
          window.addEventListener("harumaster:records-changed", handleRecordsChanged);
          sessionCleanup = () => {
            unsubscribe();
            window.removeEventListener("harumaster:records-changed", handleRecordsChanged);
          };
        } catch (error) {
          console.error("Could not initialize Firebase study sync.", error);
          onSession({ user, profile: null, error });
          emitSyncState("error", "Firebase 계정 정보를 확인하지 못했어요");
        }
      });
    })
    .catch((error) => {
      if (cancelled) return;
      console.warn("Firebase SDK unavailable; running in offline local mode.", error);
      onSession({ user: null, profile: null, offline: true });
      emitSyncState("offline", "오프라인 모드 · 이 기기에 저장됨");
    });

  return () => {
    cancelled = true;
    if (sessionCleanup) {
      sessionCleanup();
      sessionCleanup = null;
    }
    if (authUnsubscribe) {
      authUnsubscribe();
      authUnsubscribe = null;
    }
  };
}
