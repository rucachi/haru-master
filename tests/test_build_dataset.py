import importlib.util
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
BUILD_SCRIPT = ROOT / "scripts" / "build_dataset.py"
SPEC = importlib.util.spec_from_file_location("build_dataset", BUILD_SCRIPT)
build_dataset = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build_dataset)


class SharedStimulusTests(unittest.TestCase):
    def test_preamble_passage_is_attached_to_its_question_range(self):
        source = ROOT / "DB" / "NANA" / "국어_모의고사_문제_정답매칭_통합본.md"
        questions = build_dataset.parse_questions(
            source,
            "nakyeong",
            "korean",
            "국어",
            {},
            include_all_numbered=True,
        )
        target = next(
            question
            for question in questions
            if question["number"] == "25" and question["page"] == 39
        )

        self.assertEqual(len(target["sharedStimuli"]), 1)
        stimulus = target["sharedStimuli"][0]
        self.assertEqual((stimulus["start"], stimulus["end"]), (25, 28))
        self.assertIn("달평 씨", stimulus["text"])
        self.assertNotIn("머리말:", stimulus["text"])
        self.assertFalse(any("머리말" in question["body"] for question in questions))


class ManifestQuestionMappingTests(unittest.TestCase):
    def test_manifest_code_maps_to_the_following_question_and_its_images(self):
        source_text = "\n".join([
            "### 1. 이전 문항",
            "이전 문항 본문",
            "▶ 252004-0002",
            "### 2. 대상 문항",
            "대상 문항 본문",
            "### 3. 다음 문항 252004-0003",
            "다음 문항 본문",
        ])
        manifests = {
            "252004-0002": {
                "book": "fixture",
                "q_img": "assets/second-question.jpg",
            },
            "252004-0003": {
                "book": "fixture",
                "q_img": "assets/third-question.jpg",
            },
        }
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "questions.md"
            source.write_text(source_text, encoding="utf-8")
            questions = build_dataset.parse_manifest_questions(
                source,
                "subject",
                "과목",
                "fixture",
                manifests,
            )

        self.assertEqual(
            [(question["number"], question["sourceCode"], question["images"]) for question in questions],
            [
                ("2", "252004-0002", ["assets/second-question.jpg"]),
                ("3", "252004-0003", ["assets/third-question.jpg"]),
            ],
        )

    def test_social_image_code_maps_to_the_following_question(self):
        source = ROOT / "DB" / "CHACHA" / "사회_full.md"
        questions = build_dataset.parse_manifest_questions(
            source,
            "social",
            "사회",
            "chacha_soc",
            build_dataset.load_manifests(),
        )
        question = next(
            question
            for question in questions
            if question["sourceCode"] == "252004-0467"
        )

        self.assertEqual(question["number"], "12")
        self.assertTrue(all("252004-0467_" in image for image in question["images"]))

    def test_math_subject_is_excluded_from_datasets(self):
        for student in build_dataset.DATASETS.values():
            subject_ids = [subject[0] for subject in student["subjects"]]
            self.assertNotIn("math", subject_ids)


class VocabularyBuildTests(unittest.TestCase):
    def test_parses_all_1800_words_and_examples_with_matching_numbers(self):
        vocab = build_dataset.parse_vocabulary(ROOT / "word_full.md")
        self.assertEqual(vocab["count"], 1800)
        self.assertEqual(len(vocab["words"]), 1800)
        self.assertEqual(vocab["words"][0]["id"], "word-0001")
        self.assertEqual(vocab["words"][0]["word"], "abandon")
        self.assertEqual(vocab["words"][-1]["id"], "word-1800")
        self.assertEqual(vocab["words"][-1]["word"], "zone")
        for index, entry in enumerate(vocab["words"], start=1):
            self.assertEqual(entry["sourceNumber"], index)
            self.assertTrue(entry["meaning"])
            self.assertTrue(entry["example"])
            self.assertTrue(entry["exampleTranslation"])


if __name__ == "__main__":
    unittest.main()
