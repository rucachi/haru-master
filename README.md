# 하루마스터 v2

가족 전용 학습 사이트의 첫 개발 버전입니다. 학생별 90분 학습지는 문항이 있는 모든 과목을 매일 포함하고, 과목 수에 맞춰 시간을 나눕니다. 풀이 결과 기록, 아빠 대시보드, Firebase Authentication 로그인, Firestore 학습 기록 동기화도 포함합니다.

학습 화면은 KaTeX로 인라인·디스플레이 수식을 렌더링하며, 교재의 호환되지 않는 표기와 중첩된 달러 구분자를 보정합니다.

## 문제은행 풀이

`문제은행 풀기`에서 학생과 과목을 고른 뒤 랜덤 또는 순서대로 10·20·50문항이나 전체 문항을 풀 수 있습니다. 원문에 정답이 있고 선택지를 판별할 수 있는 문제는 자동 채점하며, 정답 자료가 없거나 형식이 맞지 않는 문제는 답을 교재에서 확인해 직접 기록합니다. 세션 결과는 학습 기록과 함께 저장됩니다.

여러 문항이 함께 사용하는 지문은 일일 학습과 문제은행 풀이에서 해당 문제들 위에 표시합니다. 답을 제출하면 자료에 포함된 정답과 해설을 확인할 수 있고, Markdown 표기 기호는 화면에 노출되지 않도록 정리합니다.

## 로컬 실행

PowerShell에서 프로젝트 루트로 이동해 다음을 실행합니다.

```powershell
python scripts\build_dataset.py
python -m http.server 8765
```

브라우저에서 `http://127.0.0.1:8765/`를 엽니다. 로그인 전 학습 기록은 브라우저 `localStorage`에 저장됩니다. Firebase 연결을 완료하면 인증된 계정의 기록을 Firestore와 동기화합니다.

빌더는 `DB/` Markdown과 이미지 manifest를 읽어 `build/private-data/`에 JSON을 생성합니다. 이 디렉터리는 `.gitignore` 대상이며 생성 결과를 저장소에 커밋하지 마세요. `.gitignore`는 과거 커밋에 이미 포함된 파일을 제거하지 않으므로, 해당 데이터가 원격 저장소에 올라간 적이 있다면 공개 범위를 확인하고 필요 시 Git 기록에서도 제거해야 합니다. 현재 개발 서버에서만 사용하며, Firebase Hosting의 공개 파일로 배포하지 마세요. 나경 수학은 교재 Markdown에서 추출한 연습 문항입니다.

## Firebase 가족 계정 설정

1. Firebase Authentication에서 Email/Password 로그인을 활성화합니다.
2. Firestore Rules에 `firebase/firestore.rules`를 배포합니다.
3. `/account.html`에서 아빠 계정을 만들고 로그인합니다.
4. Firebase Console → Firestore Database에서 `users/{아빠 UID}` 문서를 만들고 다음 필드를 설정합니다.
   - `role`: 문자열 `parent`
   - `studentIds`: 문자열 배열 `["chahye", "nakyeong"]`
5. 페이지를 새로고침해 가족 계정 연결 상태를 확인합니다.

학생이 별도 계정을 사용할 경우 학생 계정도 만든 다음 `users/{학생 UID}` 문서를 Console에서 생성합니다. `role`은 `student`, `studentId`는 `chahye` 또는 `nakyeong`으로 설정합니다. 역할 문서는 클라이언트가 만들거나 수정할 수 없도록 보안 규칙이 막습니다.

Firebase 웹 앱 설정은 `js/firebase-client.js`에 들어 있습니다. 이 값은 브라우저에서 사용하는 공개 클라이언트 설정이며, Firebase 권한은 Authentication과 Firestore Rules로 제한합니다. 서비스 계정 키를 브라우저나 저장소에 추가하지 마세요.

Firebase Hosting은 정적 앱 파일을 공개 제공할 수 있으므로, 이 초기 버전의 `build/private-data/`와 `assets/figures/`를 그대로 배포하지 마세요. 현재 보안 규칙은 학습 기록 동기화를 제한하며, 문항/이미지를 가족 계정에만 제공하는 배포 파이프라인은 별도로 구현해야 합니다.
