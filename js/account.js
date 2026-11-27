import {
  auth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from "./firebase-client.js";
import { watchFirebaseSession } from "./firebase-sync.js";

const errorElement = document.querySelector("#account-error");
const accountState = document.querySelector("#account-state");
const accountEmail = document.querySelector("#account-email");
const profileDetails = document.querySelector("#profile-details");
const profileHelp = document.querySelector("#profile-help");
const signoutButton = document.querySelector("#signout-button");
function showError(message) {
  errorElement.textContent = message;
  errorElement.hidden = false;
}

function setBusy(form, busy) {
  for (const button of form.querySelectorAll("button")) {
    button.disabled = busy;
  }
}

function firebaseErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "이미 사용 중인 이메일이에요. 로그인해 주세요.",
    "auth/invalid-email": "이메일 주소를 확인해 주세요.",
    "auth/invalid-credential": "이메일 또는 비밀번호를 확인해 주세요.",
    "auth/weak-password": "비밀번호는 6자 이상으로 입력해 주세요.",
    "auth/too-many-requests": "요청이 너무 많아요. 잠시 후 다시 시도해 주세요.",
    "auth/network-request-failed": "네트워크 연결을 확인한 뒤 다시 시도해 주세요.",
  };
  return messages[error.code] || `Firebase 계정 처리에 실패했어요: ${error.message}`;
}

document.querySelector("#login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  errorElement.hidden = true;
  setBusy(form, true);
  const values = new FormData(form);
  try {
    await signInWithEmailAndPassword(
      auth,
      String(values.get("email")).trim(),
      String(values.get("password")),
    );
  } catch (error) {
    showError(firebaseErrorMessage(error));
  } finally {
    setBusy(form, false);
  }
});

document.querySelector("#signup-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  errorElement.hidden = true;
  setBusy(form, true);
  const values = new FormData(form);
  try {
    await createUserWithEmailAndPassword(
      auth,
      String(values.get("email")).trim(),
      String(values.get("password")),
    );
  } catch (error) {
    showError(firebaseErrorMessage(error));
  } finally {
    setBusy(form, false);
  }
});

signoutButton.addEventListener("click", async () => {
  try {
    await signOut(auth);
  } catch (error) {
    showError(firebaseErrorMessage(error));
  }
});

watchFirebaseSession(({ user, profile, error }) => {
  signoutButton.hidden = !user;

  if (error) {
    accountState.textContent = "오류";
    accountEmail.textContent = "Firebase 연결 상태를 확인할 수 없어요.";
    showError("로그인 상태 또는 Firebase 프로필을 읽지 못했습니다. 연결 설정과 Firestore Rules를 확인해 주세요.");
    return;
  }
  if (!user) {
    accountState.textContent = "로그아웃";
    accountEmail.textContent = "로그인하면 학습 기록 동기화를 사용할 수 있어요.";
    profileDetails.replaceChildren();
    profileHelp.hidden = true;
    return;
  }

  accountEmail.textContent = user.email || "이메일 정보 없음";
  const uid = document.createElement("code");
  uid.textContent = user.uid;
  profileDetails.replaceChildren();
  const uidLabel = document.createElement("span");
  uidLabel.textContent = "Firebase 사용자 UID";
  profileDetails.append(uidLabel, uid);

  if (!profile) {
    accountState.textContent = "가족 연결 필요";
    profileHelp.hidden = false;
    return;
  }

  accountState.textContent = "가족 연결됨";
  profileHelp.hidden = true;
  const role = document.createElement("span");
  role.textContent = `권한: ${profile.role || "미지정"}`;
  const students = document.createElement("span");
  students.textContent = `학생: ${(profile.studentIds || (profile.studentId ? [profile.studentId] : [])).join(", ") || "미지정"}`;
  profileDetails.append(role, students);
});
