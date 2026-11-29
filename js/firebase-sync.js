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

function redirectToLogin() {
  const currentFile = (location.pathname.split("/").pop() || "index.html") + location.search;
  if (currentFile.startsWith("account.html")) return;
  location.replace(`account.html?next=${encodeURIComponent(currentFile)}`);
}

export function watchFirebaseSession(onSession, { requireAuth = false } = {}) {
  let cancelled = false;
  let authUnsubscribe = null;
  let sessionCleanup = null;

  Promise.all([import(FIRESTORE_CDN), import("./firebase-client.js")])
    .then(([firestore, client]) => {
      if (cancelled) return;
      const { collection, doc, getDoc, onSnapshot, query, setDoc, where } = firestore;
      const { auth, db, onAuthStateChanged, signOut } = client;

      function toFirestoreStudyRecord(record) {
        return {
          studentId: String(record.studentId),
          date: String(record.date),
          taskId: String(record.taskId),
          questionResults: record.questionResults && typeof record.questionResults === "object"
            ? record.questionResults
            : {},
          elapsedSeconds: Math.max(0, Math.floor(Number(record.elapsedSeconds) || 0)),
          activeSince: typeof record.activeSince === "number" && Number.isFinite(record.activeSince)
            ? Math.floor(record.activeSince)
            : null,
          completed: Boolean(record.completed),
          updatedAt: typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
        };
      }

      const cloudRecordsById = new Map();
      let hasServerSnapshot = false;

      async function saveRecordIfNewer(record) {
        if (!record || !record.studentId || !record.date || !record.taskId) return;
        const normalizedRecord = toFirestoreStudyRecord(record);
        const docId = recordDocumentId(normalizedRecord);
        const existing = cloudRecordsById.get(docId) || null;
        const payload = existing
          ? toFirestoreStudyRecord(mergeTwoRecords(normalizedRecord, existing))
          : normalizedRecord;

        if (existing) {
          const localUpdatedAt = Date.parse(payload.updatedAt || "") || 0;
          const cloudUpdatedAt = Date.parse(existing.updatedAt || "") || 0;
          const mergedCount = Object.keys(payload.questionResults || {}).length;
          const cloudCount = Object.keys(existing.questionResults || {}).length;
          if (localUpdatedAt <= cloudUpdatedAt && mergedCount <= cloudCount) {
            return;
          }
        }

        const documentRef = doc(db, "studyRecords", docId);
        await setDoc(documentRef, payload);
        cloudRecordsById.set(docId, payload);
      }

      authUnsubscribe = onAuthStateChanged(auth, async (user) => {
        if (sessionCleanup) {
          sessionCleanup();
          sessionCleanup = null;
        }
        hasServerSnapshot = false;
        cloudRecordsById.clear();
        // Automatically sign out legacy v1 anonymous sessions
        if (user && user.isAnonymous) {
          await signOut(auth).catch(() => {});
          return;
        }
        if (!user) {
          onSession({ user: null, profile: null });
          emitSyncState("local", "로그인 필요");
          if (requireAuth) {
            redirectToLogin();
          }
          return;
        }
        try {
          const snapshot = await getDoc(doc(db, "users", user.uid));
          const profile = snapshot.exists() ? snapshot.data() : null;
          onSession({ user, profile });
          if (!profile) {
            emitSyncState("unlinked", "계정 확인 필요");
            return;
          }

          const studentIds = profileStudentIds(profile);
          if (!studentIds.length) {
            emitSyncState("unlinked", "계정 확인 필요");
            return;
          }

          emitSyncState("syncing", "동기화 중…");
          const recordsQuery = query(
            collection(db, "studyRecords"),
            where("studentId", "in", studentIds),
          );
          const unsubscribe = onSnapshot(recordsQuery, { includeMetadataChanges: true }, (querySnapshot) => {
            if (querySnapshot.metadata.fromCache) return;
            hasServerSnapshot = true;
            cloudRecordsById.clear();
            const cloudRecords = querySnapshot.docs.map((item) => {
              const data = item.data();
              cloudRecordsById.set(item.id, data);
              return data;
            });
            const localRecords = mergeRemoteRecords(cloudRecords)
              .filter((record) => record && studentIds.includes(record.studentId));
            Promise.all(localRecords.map(saveRecordIfNewer))
              .then(() => emitSyncState("synced", "동기화됨"))
              .catch((error) => {
                console.error("Could not upload local study records.", error);
                emitSyncState("error", "동기화 오류");
              });
          }, (error) => {
            console.error("Could not read study records from Firebase.", error);
            emitSyncState("error", "동기화 오류");
          });

          const uploadRecords = (recordsToUpload) => {
            if (!hasServerSnapshot) return;
            const eligible = recordsToUpload.filter((record) => record && studentIds.includes(record.studentId));
            if (!eligible.length) return;
            Promise.all(eligible.map(saveRecordIfNewer))
              .then(() => emitSyncState("synced", "동기화됨"))
              .catch((error) => {
                console.error("Could not upload local study records.", error);
                emitSyncState("error", "동기화 오류");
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

          window.addEventListener("harumaster:records-changed", handleRecordsChanged);
          sessionCleanup = () => {
            unsubscribe();
            window.removeEventListener("harumaster:records-changed", handleRecordsChanged);
          };
        } catch (error) {
          console.error("Could not initialize Firebase study sync.", error);
          onSession({ user, profile: null, error });
          emitSyncState("error", "동기화 오류");
        }
      });
    })
    .catch((error) => {
      if (cancelled) return;
      console.warn("Firebase SDK unavailable; running in offline local mode.", error);
      onSession({ user: null, profile: null, offline: true });
      emitSyncState("offline", "오프라인 저장");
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
