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
        "subjects": [
            ("math", "수학", "DB/CHACHA/차혜수학_full.md", "chacha_math"),
            ("science", "과학", "DB/CHACHA/차혜과학_full.md", "chacha_sci"),
            ("social", "사회", "DB/CHACHA/사회_full.md", "chacha_soc"),
            ("english", "영어", "DB/CHACHA/영어_main_full.md", "chacha_eng"),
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
            ("math", "수학", "DB/NANA/수학3-1_full.md", "nana_math31"),
            ("math", "수학", "DB/NANA/수학3-2_full.md", "nana_math32"),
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
PLACEHOLDER_IMAGE = re.compile(r"!\[[^\]]*\]\((?:image_placeholder|https?://placeholder|출력생략|[^)]*이미지)[^)]*\)")


def clean_html_keep_korean_brackets(text: str) -> str:
    """Strip actual HTML tags like <span> or <u> while preserving Korean brackets like <보기>."""
    return HTML_TAG_ONLY.sub("", text)


def load_manifests() -> dict[str, dict[str, Any]]:
    entries: dict[str, dict[str, Any]] = {}
    manifest_paths = (
        ROOT / "assets" / "figures" / "manifest_chacha.json",
        ROOT / "assets" / "figures" / "manifest_nana_math.json",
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
        for line in raw_body.splitlines():
            s = line.strip()
            if WATERMARK_LINE.search(s) or PAGE_FOOTER.match(s):
                continue
            if code and re.fullmatch(r"\s*[☑▶]?\s*`?" + re.escape(code) + r"`?\s*", line):
                continue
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
            "answerStatus": "missing",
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


def build() -> dict[str, int]:
    manifests = load_manifests()
    OUTPUT.mkdir(parents=True, exist_ok=True)
    counts: dict[str, int] = {}

    for student_id, student in DATASETS.items():
        subjects: list[dict[str, Any]] = []
        for subject_id, subject_name, relative_path, book_id in student["subjects"]:
            source = ROOT / relative_path
            if not source.exists():
                raise FileNotFoundError(f"Required source file not found: {relative_path}")
            if student_id == "chahye":
                parsed = parse_manifest_questions(source, subject_id, subject_name, book_id, manifests)
                expected_count = sum(entry.get("book") == book_id for entry in manifests.values())
                if len(parsed) != expected_count:
                    raise ValueError(
                        f"Expected {expected_count} manifest-backed questions for {book_id}, found {len(parsed)}"
                    )
            else:
                parsed = parse_questions(
                    source,
                    student_id,
                    subject_id,
                    subject_name,
                    manifests,
                    include_all_numbered=student_id == "nakyeong" and subject_id != "math",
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

        dataset = {
            "studentId": student_id,
            "studentName": student["name"],
            "generatedFrom": "DB Markdown + assets/figures manifests",
            "subjects": list(merged.values()),
        }
        output_path = OUTPUT / f"{student_id}.json"
        output_path.write_text(
            json.dumps(dataset, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        counts[student_id] = sum(len(subject["questions"]) for subject in merged.values())
        print(f"{output_path.relative_to(ROOT)}: {counts[student_id]} questions")
    return counts


if __name__ == "__main__":
    build()
