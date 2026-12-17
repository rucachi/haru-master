#!/usr/bin/env python3
"""Build private, local-only question datasets from the Markdown source files."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path
from typing import Any


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "build" / "private-data"

DATASETS = {
    "chahye": {
        "name": "차혜",
        "weeklyDir": "DB/CHACHA/weekly",
        "subjects": [
            ("science", "과학", None, None),
            ("social", "사회", None, None),
            ("english", "영어", None, None),
        ],
    },
    "nakyeong": {
        "name": "나경",
        "subjects": [
            ("korean", "국어", "DB/NANA/국어_모의고사_문제_정답매칭_통합본.md", None),
            ("english", "영어", "DB/NANA/영어_모의고사_독해_문제_정답매칭_통합본.md", "nana_eng_mock"),
            ("history", "한국사", "DB/NANA/한국사_모의고사_문제_정답매칭_통합본.md", "nana_hist_mock"),
            ("social", "사회탐구", "DB/NANA/사회탐구_모의고사_문제_정답매칭_통합본.md", "nana_soc_mock"),
            ("science", "과학탐구", "DB/NANA/과학탐구_모의고사_문제_정답매칭_통합본.md", "nana_sci_mock"),
        ],
    },
}
EXPECTED_MOCK_COUNTS = {
    "korean": 135,
    "english": 84,
    "history": 60,
    "social": 65,
    "science": 65,
}

QUESTION_HEADING = re.compile(r"^###\s+(\d{1,3})(?:[.)]?\s*(.*))?$")
WORKBOOK_Q_START = re.compile(
    r"^(?:#{3,4}\s+(?:서술형\s+|논술형\s+|주요\s+)*(?:\*\*)?(\d{1,3})(?:\*\*)?(?:[.)]?\s*(.*))?|"
    r"#{3,4}\s+(다음\s*(?:은|\(가\)).+)|"
    r"\*\*(\d{1,3})\*\*[.)]?\s+(.+)|"
    r"(\d{2})[.)]?\s+([가-힣A-Za-z<\(\[].*))$"
)
WORKBOOK_RANGE_HEADING = re.compile(r"^#{3,4}\s+(?:\*\*)?\d{1,2}\s*[~～-]\s*\d{1,2}\b")
PAGE_HEADING = re.compile(r"^##\s+\[\s*Page\s+(\d+)\s*\]")
PAGE_START_COMMENT = re.compile(r"^<!--\s*Page\s+\d+\s+Start\s*-->$")
SHARED_GROUP_HEADING = re.compile(
    r"^\s*(?:#{1,6}\s*)?(?:\*\*)?\[\s*(\d{1,3})\s*[~～∼–-]\s*(\d{1,3})\s*\]"
)
SHARED_GROUP_CUE = re.compile(r"다음|글|지문|자료|물음|읽고|보기|주어진|대화")
EXAM_HEADER = re.compile(r"^(?:국어|영어|한국사|사회탐구|과학탐구)\s*영역$|^제\s*\d+\s*회$")
PAGE_FOOTER = re.compile(
    r"^(?:정답과\s*(?:풀이|해설)|머리말|VI\.|VII\.|VIII\.|IX\.|X\.|XI\.|"
    r"UNIT\s+\d+|수행평가\s+\d+|\d+\s+중학\s+뉴런|"
    r"[0-9]{2}\s+.+\s•\s+[0-9]+|\d{1,3}\s+•\s+EBS|"
    r"\d{1,2}\.\s+[^|]{1,60}\s+\d{1,3}|"
    r"\d{1,3}\s*★\s*뉴런\s*연산|[0-9]+\.[0-9\s가-힣]+\s*★\s*\*?\*?\d+)"
)
WATERMARK_LINE = re.compile(r"김.*형\s*\(\s*ka@")
HTML_TAG_ONLY = re.compile(r"</?(?:span|small|div|u|b|i|em|strong|br|sup|sub|p)(?:\s+[^>]*)?>", re.I)
QUESTION_CODE = re.compile(r"([0-9]{6}-[0-9]{4})")
QUESTION_HINT = re.compile(
    r"다음|윗글|그림|알맞|빈칸|옳|내용|표|답|고르|쓰시오|완성|밑줄|대화|"
    r"설명|구하|비교|연결|나타내|문장|자료|해당|관련|질문|제시|상황|찾으|"
    r"바꾸|주제|적절|수행|계산|구하|고르시오|서술",
)
ANSWER_SECTION_MARKER = re.compile(
    r"\[\s*정답\s*\]|【\s*정답\s*및\s*해설\s*】|\*\*\s*정답\s*\*\*\s*[:：]"
)
LEAKED_EXPLANATION_HEADING = re.compile(
    r"^\s*(?:>\s*)?###\s+(?:\d{1,3}\b|\[\s*정답\s*\])"
)
PLACEHOLDER_IMAGE = re.compile(r"!\[[^\]]*\]\((?:image_placeholder|https?://placeholder|출력생략|[^)]*이미지)[^)]*\)")


def clean_html_keep_korean_brackets(text: str) -> str:
    """Strip actual HTML tags like <span> or <u> while preserving Korean brackets like <보기>."""
    return HTML_TAG_ONLY.sub("", text)


def load_manifests() -> dict[str, dict[str, Any]]:
    entries: dict[str, dict[str, Any]] = {}
    manifest_paths = (
        ROOT / "assets" / "figures" / "manifest_chacha.json",
        ROOT / "assets" / "figures" / "manifest_nana_mock.json",
    )
    for path in manifest_paths:
        if not path.exists():
            continue
        with path.open(encoding="utf-8") as file:
            manifest = json.load(file)
        if not isinstance(manifest, dict):
            raise ValueError(f"Manifest root must be an object: {path}")
        entries.update(manifest)
    return entries


def is_question_heading(number: str, title: str) -> bool:
    if not title.strip():
        return True
    return bool(QUESTION_HINT.search(title))


def parse_questions(path: Path, student_id: str, subject_id: str,
                    subject_name: str, manifests: dict[str, dict[str, Any]],
                    include_all_numbered: bool = False,
                    book_id: str | None = None) -> list[dict[str, Any]]:
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    questions: list[dict[str, Any]] = []
    current_page: int | None = None
    heading: tuple[str, str] | None = None
    body: list[str] = []
    ordinal = 0
    shared_groups: list[dict[str, Any]] = []
    shared_group: dict[str, Any] | None = None

    def finish_question() -> None:
        nonlocal heading, body, ordinal
        if heading is None:
            return
        number, title = heading
        title = clean_html_keep_korean_brackets(title).strip()
        title = QUESTION_CODE.sub("", title).strip(" `▶☑.-")
        if not include_all_numbered and not is_question_heading(number, title):
            heading = None
            body = []
            return

        raw_body = "\n".join(body).strip()
        code_match = QUESTION_CODE.search(raw_body) or QUESTION_CODE.search(title)
        code = code_match.group(1) if code_match else None
        manifest_entry = manifests.get(code, {}) if code else {}
        if not manifest_entry and book_id and current_page is not None:
            for qnum_candidate in (number, number.zfill(2)):
                key = f"{book_id}_p{current_page:03d}_q{qnum_candidate}"
                if key in manifests:
                    manifest_entry = manifests[key]
                    break

        cleaned_lines = []
        in_answer_section = False
        for line in raw_body.splitlines():
            s = line.strip()
            if WATERMARK_LINE.search(s) or PAGE_FOOTER.match(s):
                continue
            if code and re.fullmatch(r"\s*[☑▶]?\s*`?" + re.escape(code) + r"`?\s*", line):
                continue
            if ANSWER_SECTION_MARKER.search(s):
                in_answer_section = True
            elif in_answer_section and LEAKED_EXPLANATION_HEADING.match(s):
                break
            cleaned_lines.append(line)
        cleaned_body = "\n".join(cleaned_lines)
        cleaned_body = PLACEHOLDER_IMAGE.sub("", cleaned_body)
        cleaned_body = re.sub(r"(?m)^\s*---\s*$", "", cleaned_body).strip()

        if not cleaned_body and not manifest_entry:
            heading = None
            body = []
            return

        ordinal += 1
        if not manifest_entry and book_id:
            ord_key = f"{book_id}_q{ordinal:02d}"
            if ord_key in manifests:
                manifest_entry = manifests[ord_key]

        images = []
        for key in ("fig_img", "q_img"):
            image = manifest_entry.get(key)
            if image:
                images.append(image)

        if not cleaned_body and not images:
            heading = None
            body = []
            return

        if code:
            question_id = code
        else:
            file_tag = hashlib.sha1(path.name.encode("utf-8")).hexdigest()[:6]
            question_id = f"{student_id}-{subject_id}-{file_tag}-{current_page or 0}-{number}-{ordinal}"

        questions.append({
            "id": question_id,
            "number": number,
            "title": title.strip() or f"{number}번 문제",
            "subjectId": subject_id,
            "subjectName": subject_name,
            "page": current_page,
            "sourceCode": code,
            "body": cleaned_body,
            "images": images,
            "answerStatus": "verified" if ANSWER_SECTION_MARKER.search(cleaned_body) else "missing",
            "estimatedMinutes": 5,
        })
        heading = None
        body = []

    def finish_shared_group() -> None:
        nonlocal shared_group
        if shared_group is None:
            return
        text = "\n".join(shared_group["lines"]).strip()
        if text:
            shared_groups.append({
                "start": shared_group["start"],
                "end": shared_group["end"],
                "question_index": shared_group["question_index"],
                "text": text,
            })
        shared_group = None

    for line in lines:
        question_match = QUESTION_HEADING.match(line)
        shared_match = SHARED_GROUP_HEADING.match(line)
        if (
            shared_match
            and SHARED_GROUP_CUE.search(line)
            and (heading is None or line.lstrip().startswith("#"))
        ):
            finish_question()
            finish_shared_group()
            shared_group = {
                "start": int(shared_match.group(1)),
                "end": int(shared_match.group(2)),
                "question_index": len(questions),
                "lines": [],
            }
            continue

        if shared_group is not None:
            if question_match:
                finish_shared_group()
                heading = (question_match.group(1), question_match.group(2) or "")
                body = []
                continue
            stripped_line = line.strip()
            page_match = PAGE_HEADING.match(line)
            if page_match:
                current_page = int(page_match.group(1))
                continue
            if (
                PAGE_START_COMMENT.match(line)
                or PAGE_FOOTER.match(stripped_line)
                or WATERMARK_LINE.search(stripped_line)
                or EXAM_HEADER.match(stripped_line)
                or re.fullmatch(r"---+", stripped_line)
                or line.lstrip().startswith("#")
            ):
                continue
            shared_group["lines"].append(line)
            continue

        if PAGE_START_COMMENT.match(line):
            finish_question()
            continue
        page_match = PAGE_HEADING.match(line)
        if page_match:
            finish_question()
            current_page = int(page_match.group(1))
            continue
        if line.startswith("#") and not QUESTION_HEADING.match(line):
            finish_question()
            continue
        if question_match:
            finish_question()
            heading = (question_match.group(1), question_match.group(2) or "")
            body = []
            continue
        if heading is not None:
            s = line.strip()
            if not PAGE_FOOTER.match(s) and not WATERMARK_LINE.search(s):
                body.append(line)
    finish_question()
    finish_shared_group()

    for shared in shared_groups:
        for question in questions[shared["question_index"]:]:
            try:
                number = int(question["number"])
            except (TypeError, ValueError):
                continue
            if number > shared["end"]:
                break
            if shared["start"] <= number <= shared["end"]:
                question.setdefault("sharedStimuli", []).append({
                    "start": shared["start"],
                    "end": shared["end"],
                    "text": shared["text"],
                })
    return questions


def _is_badge_line(s: str) -> bool:
    return not s or s in ("---", "주요", "서술형", "논술형", "### 서술형", "### 논술형", "<br>")


def _find_heading_for_code(lines: list[str], cl: int, q_set: set[int]) -> int:
    if cl in q_set:
        return cl
    for d in (1, 2, 3):
        if (cl + d) in q_set and all(_is_badge_line(lines[k].strip()) for k in range(cl + 1, cl + d)):
            return cl + d
    for d in (1, 2):
        if cl + d < len(lines) and WORKBOOK_RANGE_HEADING.match(lines[cl + d].strip()):
            for k in range(cl + d + 1, min(len(lines), cl + d + 18)):
                if k in q_set:
                    return k
    for d in (1, 2, 3):
        if (cl - d) in q_set and all(_is_badge_line(lines[k].strip()) for k in range(cl - d + 1, cl)):
            return cl - d
    for d in (1, 2, 3):
        if (
            cl + d < len(lines)
            and lines[cl + d].strip()
            and not _is_badge_line(lines[cl + d].strip())
            and not lines[cl + d].startswith("<!--")
            and not lines[cl + d].startswith("## [ Page")
        ):
            if all(_is_badge_line(lines[k].strip()) for k in range(cl + 1, cl + d)):
                prev_nonempty = next(
                    (lines[k].strip() for k in range(cl - 1, max(-1, cl - 6), -1)
                     if lines[k].strip() and lines[k].strip() != "---"),
                    "",
                )
                if re.match(r"^[①②③④⑤\|]", prev_nonempty):
                    break
                return cl + d
    for idx in range(cl - 1, max(-1, cl - 30), -1):
        if QUESTION_CODE.search(lines[idx]) or lines[idx].startswith("## [ Page"):
            break
        if idx in q_set:
            return idx
    return cl


def parse_manifest_questions(path: Path, subject_id: str, subject_name: str,
                             book_id: str, manifests: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    q_set = {
        index
        for index, line in enumerate(lines)
        if (WORKBOOK_Q_START.match(line.strip()) or QUESTION_HEADING.match(line.strip()))
        and not WORKBOOK_RANGE_HEADING.match(line.strip())
    }
    page_indices = [
        (index, int(match.group(1)))
        for index, line in enumerate(lines)
        if (match := PAGE_HEADING.match(line))
    ]

    code_items: list[tuple[str, dict[str, Any], int, int]] = []
    for code, entry in manifests.items():
        if entry.get("book") != book_id:
            continue
        matching_lines = [index for index, line in enumerate(lines) if code in line]
        if not matching_lines:
            raise ValueError(f"Manifest question code {code} not found in {path.relative_to(ROOT)}")
        code_line = matching_lines[0]
        heading_index = _find_heading_for_code(lines, code_line, q_set)
        code_items.append((code, entry, code_line, heading_index))

    all_q_boundaries = sorted(q_set | {item[3] for item in code_items})
    all_stop_boundaries = sorted(
        set(all_q_boundaries)
        | {
            index
            for index, line in enumerate(lines)
            if PAGE_START_COMMENT.match(line.strip())
            or PAGE_HEADING.match(line.strip())
            or re.match(r"^#{1,2}\s+", line.strip())
            or WORKBOOK_RANGE_HEADING.match(line.strip())
        }
    )

    questions = []
    for code, entry, code_line, heading_index in code_items:
        end_index = min(
            (index for index in all_stop_boundaries if index > max(heading_index, code_line)),
            default=len(lines),
        )
        # Also stop before the next question's code line if it precedes the next heading
        next_q_start = min((index for index in all_q_boundaries if index > heading_index), default=len(lines))
        end_index = min(end_index, next_q_start)

        raw_heading = re.sub(r"^#{1,4}\s+", "", lines[heading_index].strip())
        title = clean_html_keep_korean_brackets(raw_heading)
        title = QUESTION_CODE.sub("", title).strip(" `▶☑.-*")

        block_lines = []
        for idx in range(heading_index + 1, end_index):
            line = lines[idx]
            s = line.strip()
            if code in s or QUESTION_CODE.search(s):
                cleaned_line = QUESTION_CODE.sub("", clean_html_keep_korean_brackets(line)).strip(" `▶☑")
                if not cleaned_line:
                    continue
                line = cleaned_line
                s = line.strip()
            if (
                not s
                or re.fullmatch(r"[☑▶]?\s*", s)
                or re.fullmatch(r"---+", s)
                or s in ("주요", "서술형", "논술형", "### 서술형", "### 논술형", "<br>")
                or WATERMARK_LINE.search(s)
                or PAGE_FOOTER.match(s)
            ):
                if not s:
                    block_lines.append("")
                continue
            line = re.sub(r"^#{3,4}\s+", "", line)
            block_lines.append(clean_html_keep_korean_brackets(line))

        body = "\n".join(block_lines).strip()
        body = PLACEHOLDER_IMAGE.sub("", body).strip()
        body = re.sub(r"\n{3,}", "\n\n", body)

        page = None
        for page_index, page_number in page_indices:
            if page_index > heading_index:
                break
            page = page_number

        images = [entry[key] for key in ("fig_img", "q_img") if entry.get(key)]
        num_match = re.match(r"(?:서술형\s+|논술형\s+|주요\s+)*(\d{1,3})", title)
        q_number = num_match.group(1) if num_match else code[-4:]

        questions.append({
            "id": code,
            "number": q_number,
            "title": title or f"{subject_name} 문항 {code[-4:]}",
            "subjectId": subject_id,
            "subjectName": subject_name,
            "page": page,
            "sourceCode": code,
            "body": body,
            "images": images,
            "answerStatus": "missing",
            "estimatedMinutes": 5,
        })
    return questions


WEEKLY_SUBJECT_MAP = {
    "과학": ("science", "과학"),
    "사회": ("social", "사회"),
    "영어": ("english", "영어"),
}
WEEKLY_DATE_PATTERN = re.compile(r"학습일:\s*(\d{4})년\s*(\d{1,2})월\s*(\d{1,2})일\s*(\([^)]+\))?")
WEEKLY_BLANK_ANSWER_LINE = re.compile(
    r"^\s*-\s*(?:답|서술형\s*(?:풀이\s*및\s*)?답안?|영작\s*답안|확산)\s*:\s*(?:[_\s/]*)$"
)


def _clean_weekly_html(text: str) -> str:
    def format_bogi(match: re.Match[str]) -> str:
        inner = match.group(1)
        inner = re.sub(r"<br\s*/?>", "\n", inner, flags=re.I)
        inner = inner.replace("&nbsp;", " ")
        inner = clean_html_keep_korean_brackets(inner)
        lines = [line.strip() for line in inner.splitlines() if line.strip()]
        return "\n".join(f"> {line}" for line in lines)

    def format_choices(match: re.Match[str]) -> str:
        inner = match.group(1)
        inner = re.sub(r"<br\s*/?>", "\n", inner, flags=re.I)
        inner = inner.replace("&nbsp;", " ")
        inner = clean_html_keep_korean_brackets(inner)
        # Put each circled choice symbol ①~⑤ onto its own line
        inner = re.sub(r"\s*([①②③④⑤])\s*", r"\n\1 ", inner)
        lines = [re.sub(r"\s{2,}", " ", line).strip() for line in inner.splitlines() if line.strip()]
        return "\n".join(lines)

    text = re.sub(r"<div\s+class=['\"]bogi-box['\"]>(.*?)</div>", format_bogi, text, flags=re.S | re.I)
    text = re.sub(r"<div\s+class=['\"]choices['\"]>(.*?)</div>", format_choices, text, flags=re.S | re.I)
    text = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    text = text.replace("&nbsp;", " ")
    text = clean_html_keep_korean_brackets(text)
    cleaned_lines = []
    for line in text.splitlines():
        if WEEKLY_BLANK_ANSWER_LINE.match(line):
            continue
        cleaned_lines.append(line.rstrip())
    return re.sub(r"\n{3,}", "\n\n", "\n".join(cleaned_lines)).strip()


def _parse_weekly_answer_file(path: Path) -> dict[tuple[str, int], dict[str, str]]:
    text = path.read_text(encoding="utf-8-sig")
    answers: dict[tuple[str, int], dict[str, str]] = {}
    sections = re.split(r"(?m)^##\s+\d+교시\s+", text)[1:]
    for section in sections:
        header_line = section.splitlines()[0].strip()
        subj_korean = header_line.split("—")[0].split("-")[0].strip().split()[0]
        if subj_korean not in WEEKLY_SUBJECT_MAP:
            continue
        subject_id = WEEKLY_SUBJECT_MAP[subj_korean][0]
        q_blocks = re.split(r"(?m)^###\s+(\d+)번\b[^\n]*\n", section)[1:]
        for idx in range(0, len(q_blocks), 2):
            q_num = int(q_blocks[idx])
            q_body = q_blocks[idx + 1]
            ans_m = re.search(r"-\s*\*\*정답\*\*\s*:\s*(.+)", q_body)
            expl_m = re.search(r"-\s*\*\*풀이\*\*\s*:\s*(.+)", q_body)
            tip_m = re.search(r"-\s*\*\*채점\s*팁\*\*\s*:\s*(.+)", q_body)
            answers[(subject_id, q_num)] = {
                "answer": ans_m.group(1).strip() if ans_m else "",
                "explanation": expl_m.group(1).strip() if expl_m else "",
                "tip": tip_m.group(1).strip() if tip_m else "",
            }
    return answers


def parse_chahye_weekly_worksheets(weekly_dir: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    student_files = sorted(
        weekly_dir.rglob("*_학습지_학생용.md"),
        key=lambda p: int(re.search(r"(\d+)일차_학습지_학생용\.md$", p.name).group(1)),
    )
    if not student_files:
        raise FileNotFoundError(f"No weekly worksheet markdown files found in {weekly_dir}")

    questions_by_subject: dict[str, list[dict[str, Any]]] = {
        "science": [],
        "social": [],
        "english": [],
    }
    weekly_schedule: list[dict[str, Any]] = []

    reading_path = ROOT / "scripts" / "chahye_daily_reading.json"
    daily_readings: dict[int, dict[str, Any]] = {}
    if reading_path.exists():
        for item in json.loads(reading_path.read_text(encoding="utf-8")):
            daily_readings[int(item["day"])] = item
    images_path = ROOT / "scripts" / "chahye_weekly_images.json"
    weekly_images: dict[str, list[str]] = {}
    if images_path.exists():
        weekly_images = json.loads(images_path.read_text(encoding="utf-8"))
    explanations_path = ROOT / "scripts" / "chahye_weekly_explanations.json"
    weekly_explanations: dict[str, str] = {}
    if explanations_path.exists():
        weekly_explanations = json.loads(explanations_path.read_text(encoding="utf-8"))
    choice_symbols = ("①", "②", "③", "④", "⑤")

    for student_file in student_files:
        day_match = re.search(r"(\d+)일차_학습지_학생용\.md$", student_file.name)
        if not day_match:
            continue
        day_num = int(day_match.group(1))
        week_match = re.search(r"(\d+)주차", student_file.parents[2].name)
        week_num = int(week_match.group(1)) if week_match else ((day_num - 1) // 6) + 1
        answer_file = student_file.parents[1] / "정답_풀이" / f"{day_num}일차_정답_풀이_아빠용.md"
        if not answer_file.exists():
            raise FileNotFoundError(f"Missing answer file for day {day_num}: {answer_file}")

        text = student_file.read_text(encoding="utf-8-sig")
        date_m = WEEKLY_DATE_PATTERN.search(text)
        if not date_m:
            raise ValueError(f"Could not parse study date in {student_file}")
        study_date = f"{int(date_m.group(1)):04d}-{int(date_m.group(2)):02d}-{int(date_m.group(3)):02d}"
        weekday = date_m.group(4) or ""
        date_label = f"{int(date_m.group(2))}월 {int(date_m.group(3))}일 {weekday}".strip()
        weekly_schedule.append({
            "week": week_num,
            "day": day_num,
            "date": study_date,
            "label": f"{week_num}주차 {day_num}일차 ({date_label})",
        })

        answer_map = _parse_weekly_answer_file(answer_file)
        sections = re.split(r"(?m)^##\s+\d+교시\s+", text)[1:]
        for section in sections:
            lines = section.splitlines()
            subj_korean = lines[0].strip().split()[0]
            if subj_korean not in WEEKLY_SUBJECT_MAP:
                continue
            subject_id, subject_name = WEEKLY_SUBJECT_MAP[subj_korean]
            scope_m = re.search(r"(?m)^-\s*범위:\s*(.+)$", section)
            scope = scope_m.group(1).strip() if scope_m else ""
            q_parts = re.split(r"(?m)^###\s+(\d+)\.\s*\[([^\]]+)\]\s*\n", section)[1:]
            for idx in range(0, len(q_parts), 3):
                q_num = int(q_parts[idx])
                difficulty = q_parts[idx + 1].strip()
                raw_prompt = q_parts[idx + 2].split("\n---\n")[0].strip()
                prompt = _clean_weekly_html(raw_prompt)
                ans_entry = answer_map.get((subject_id, q_num))
                if not ans_entry or not ans_entry["answer"]:
                    raise ValueError(f"Missing matched answer for day {day_num} {subject_id} Q{q_num}")

                question_id = f"chahye-{subject_id}-d{day_num:02d}-q{q_num}"
                answer_text = ans_entry["answer"]
                explanation_text = weekly_explanations.get(question_id) or ans_entry["explanation"]
                expl_parts = []
                if explanation_text:
                    expl_parts.append(f"> **[해설]** {explanation_text}")
                if ans_entry["tip"]:
                    expl_parts.append(f"> **[채점 팁]** {ans_entry['tip']}")
                full_body = f"{prompt}\n\n> **[정답]** {answer_text}"
                if expl_parts:
                    full_body += "\n" + "\n".join(expl_parts)

                questions_by_subject[subject_id].append({
                    "id": question_id,
                    "number": str(q_num),
                    "title": f"[{week_num}주차 {day_num}일차 · {difficulty}] {subject_name} {q_num}번",
                    "subjectId": subject_id,
                    "subjectName": subject_name,
                    "page": None,
                    "sourceCode": f"W{week_num}-D{day_num:02d}-{subject_id[:3].upper()}-Q{q_num}",
                    "week": week_num,
                    "day": day_num,
                    "studyDate": study_date,
                    "difficulty": difficulty,
                    "scope": scope,
                    "answerText": answer_text,
                    "body": full_body,
                    "images": list(weekly_images.get(question_id, [])),
                    "answerStatus": "verified",
                    "estimatedMinutes": 5,
                })

            if subject_id == "english" and day_num in daily_readings:
                r = daily_readings[day_num]
                ans_idx = int(r["answerIndex"])
                ans_sym = choice_symbols[ans_idx]
                option_lines = "\n".join(
                    f"{choice_symbols[i]} {opt}" for i, opt in enumerate(r["options"])
                )
                r_body = (
                    f"{r['prompt']}\n\n"
                    f"{option_lines}\n\n"
                    f"> **[정답] {ans_sym}**\n"
                    f"> **[해설]** {r['explanation']}"
                )
                questions_by_subject["english"].append({
                    "id": f"chahye-english-d{day_num:02d}-q6",
                    "number": "6",
                    "title": f"[{week_num}주차 {day_num}일차 · 매일 독해] 영어 6번",
                    "subjectId": "english",
                    "subjectName": "영어",
                    "page": None,
                    "sourceCode": f"W{week_num}-D{day_num:02d}-ENG-Q6",
                    "week": week_num,
                    "day": day_num,
                    "studyDate": study_date,
                    "difficulty": "매일 독해",
                    "scope": r.get("topic") or scope,
                    "answerText": f"{ans_sym} {r['options'][ans_idx]}",
                    "body": r_body,
                    "images": [],
                    "answerStatus": "verified",
                    "estimatedMinutes": 5,
                })

    subjects = [
        {
            "id": subject_id,
            "name": subject_name,
            "source": "DB/CHACHA/weekly",
            "questions": questions_by_subject[subject_id],
        }
        for subject_id, subject_name in (("science", "과학"), ("social", "사회"), ("english", "영어"))
    ]
    return subjects, weekly_schedule


def parse_vocabulary(source_path: Path) -> dict[str, Any]:
    """Parse word_full.md into 1,800 validated vocabulary + example entries."""
    lines = source_path.read_text(encoding="utf-8").splitlines()
    in_examples = False
    words: dict[int, tuple[str, str]] = {}
    examples: dict[int, tuple[str, str, str]] = {}
    errors: list[str] = []

    for line_no, raw_line in enumerate(lines, start=1):
        line = raw_line.strip()
        if line.startswith("## 예문과 해석"):
            in_examples = True
            continue
        if not line.startswith("|"):
            continue
        parts = [part.strip() for part in line.strip("|").split("|")]
        if not parts or not parts[0].isdigit():
            continue
        num = int(parts[0])
        if not in_examples:
            if len(parts) != 3:
                errors.append(f"Line {line_no} (#{num}): expected 3 columns, got {len(parts)}")
                continue
            if num in words:
                errors.append(f"Line {line_no} (#{num}): duplicate vocabulary number")
                continue
            word, meaning = parts[1], parts[2]
            if not word or not meaning:
                errors.append(f"Line {line_no} (#{num}): empty word or meaning")
                continue
            words[num] = (word, meaning)
        else:
            if len(parts) != 4:
                errors.append(f"Line {line_no} (#{num}): expected 4 columns, got {len(parts)}")
                continue
            if num in examples:
                errors.append(f"Line {line_no} (#{num}): duplicate example number")
                continue
            word, example, translation = parts[1], parts[2], parts[3]
            if not word or not example or not translation:
                errors.append(f"Line {line_no} (#{num}): empty example field")
                continue
            examples[num] = (word, example, translation)

    for num in range(1, 1801):
        if num not in words:
            errors.append(f"#{num}: missing from vocabulary table")
        if num not in examples:
            errors.append(f"#{num}: missing from example table")
        if num in words and num in examples and words[num][0] != examples[num][0]:
            errors.append(
                f"#{num}: word mismatch ('{words[num][0]}' vs '{examples[num][0]}')"
            )

    extra_words = sorted(set(words.keys()) - set(range(1, 1801)))
    extra_examples = sorted(set(examples.keys()) - set(range(1, 1801)))
    if extra_words:
        errors.append(f"Unexpected vocabulary numbers outside 1..1800: {extra_words[:10]}")
    if extra_examples:
        errors.append(f"Unexpected example numbers outside 1..1800: {extra_examples[:10]}")

    if errors:
        raise ValueError("Vocabulary validation failed:\n" + "\n".join(errors[:30]))

    entries = [
        {
            "id": f"word-{num:04d}",
            "sourceNumber": num,
            "word": words[num][0],
            "meaning": words[num][1],
            "example": examples[num][1],
            "exampleTranslation": examples[num][2],
        }
        for num in range(1, 1801)
    ]
    return {
        "source": source_path.name,
        "count": len(entries),
        "words": entries,
    }


def build() -> dict[str, int]:
    manifests = load_manifests()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    counts: dict[str, int] = {}

    for student_id, student in DATASETS.items():
        subjects: list[dict[str, Any]] = []
        weekly_schedule: list[dict[str, Any]] | None = None
        if student.get("weeklyDir"):
            subjects, weekly_schedule = parse_chahye_weekly_worksheets(ROOT / student["weeklyDir"])
        else:
            for subject_id, subject_name, relative_path, book_id in student["subjects"]:
                source = ROOT / relative_path
                if not source.exists():
                    raise FileNotFoundError(f"Required source file not found: {relative_path}")
                parsed = parse_questions(
                    source,
                    student_id,
                    subject_id,
                    subject_name,
                    manifests,
                    include_all_numbered=student_id == "nakyeong",
                    book_id=book_id,
                )
                if not parsed:
                    raise ValueError(f"No question headings found in {relative_path}")
                subjects.append({
                    "id": subject_id,
                    "name": subject_name,
                    "source": relative_path,
                    "questions": parsed,
                })

        merged: dict[str, dict[str, Any]] = {}
        for subject in subjects:
            if subject["id"] not in merged:
                merged[subject["id"]] = {**subject, "questions": []}
            merged[subject["id"]]["questions"].extend(subject["questions"])

        if student_id == "nakyeong":
            for subject_id, expected_count in EXPECTED_MOCK_COUNTS.items():
                actual_count = len(merged[subject_id]["questions"])
                if actual_count != expected_count:
                    raise ValueError(
                        f"Expected {expected_count} {subject_id} mock questions, found {actual_count}"
                    )

        question_ids = [
            question["id"]
            for subject in merged.values()
            for question in subject["questions"]
        ]
        if len(question_ids) != len(set(question_ids)):
            raise ValueError(f"Duplicate question IDs found for {student_id}")
        for subject in merged.values():
            for question in subject["questions"]:
                if not question["body"] and not question["images"]:
                    raise ValueError(f"Question has neither text nor image: {question['id']}")
                for image in question["images"]:
                    if not (ROOT / image).is_file():
                        raise FileNotFoundError(f"Question image not found: {image}")

        dataset: dict[str, Any] = {
            "studentId": student_id,
            "studentName": student["name"],
            "generatedFrom": "DB/CHACHA/weekly (21-day worksheets)" if weekly_schedule else "DB Markdown + assets/figures manifests",
            "subjects": list(merged.values()),
        }
        if weekly_schedule:
            dataset["weeklySchedule"] = weekly_schedule
        output_path = OUTPUT / f"{student_id}.json"
        output_path.write_text(
            json.dumps(dataset, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        counts[student_id] = sum(len(subject["questions"]) for subject in merged.values())
        print(f"{output_path.relative_to(ROOT)}: {counts[student_id]} questions")

    vocab_source = ROOT / "word_full.md"
    if vocab_source.exists():
        vocab_dataset = parse_vocabulary(vocab_source)
        vocab_output = OUTPUT / "vocabulary.json"
        vocab_output.write_text(
            json.dumps(vocab_dataset, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
        counts["vocabulary"] = vocab_dataset["count"]
        print(f"{vocab_output.relative_to(ROOT)}: {counts['vocabulary']} words")
    return counts


if __name__ == "__main__":
    build()
