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
const signoutButton = document.querySelector("#signout-button");
const roleLabels = { parent: "보호자", student: "학생" };
const studentLabels = { chahye: "차혜", nakyeong: "나경" };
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
    accountEmail.textContent = "연결 상태를 확인할 수 없어요.";
    showError("계정 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.");
    return;
  }
  if (!user) {
    accountState.textContent = "로그아웃";
    accountEmail.textContent = "로그인하면 학습 기록 동기화를 사용할 수 있어요.";
    profileDetails.replaceChildren();
    return;
  }

  accountEmail.textContent = user.email || "로그인된 계정";
  profileDetails.replaceChildren();

  if (!profile) {
    accountState.textContent = "연결 대기 중";
    const notice = document.createElement("span");
    notice.textContent = "가족 계정 승인이 완료되면 학습 기록이 자동으로 동기화돼요.";
    profileDetails.append(notice);
    return;
  }

  accountState.textContent = "가족 연결됨";
  const role = document.createElement("span");
  role.textContent = `역할: ${roleLabels[profile.role] || profile.role || "미지정"}`;
  const studentIds = profile.studentIds || (profile.studentId ? [profile.studentId] : []);
  const students = document.createElement("span");
  students.textContent = `연결된 학생: ${studentIds.map((id) => studentLabels[id] || id).join(", ") || "미지정"}`;
  profileDetails.append(role, students);
});
