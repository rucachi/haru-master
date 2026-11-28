import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function loadSourceModule(path) {
  const source = await readFile(new URL(path, import.meta.url), "utf8");
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

const { preparePracticeQuestions } = await loadSourceModule("../js/practice-question.js");
const { renderMathText } = await loadSourceModule("../js/math-renderer.js");

test("attaches a trailing shared passage to each numbered question", () => {
  const questions = [
    {
      id: "q14",
      number: "14",
      body: [
        "① 선택지 하나",
        "② 선택지 둘",
        "③ 선택지 셋",
        "④ 선택지 넷",
        "⑤ 선택지 다섯",
        "",
        "> **[정답] ②**",
        "> **[해설]** 앞 문항의 해설.",
        "",
        "**[15~17] 다음 글을 읽고 물음에 답하시오.**",
        "> 공통으로 읽을 지문입니다.",
      ].join("\n"),
    },
    {
      id: "q15",
      number: "15",
      title: "윗글을 이해한 내용으로 적절하지 않은 것은?",
      body: [
        "① 선택지 하나",
        "② 선택지 둘",
        "③ 선택지 셋",
        "④ 선택지 넷",
        "⑤ 선택지 다섯",
        "",
        "> **[정답] ③**",
        "> **[해설]** 두 번째 문항의 해설입니다.",
      ].join("\n"),
    },
    { id: "q16", number: "16", body: "" },
    { id: "q17", number: "17", body: "" },
    { id: "q18", number: "18", body: "" },
  ];

  const followingQuestions = preparePracticeQuestions(questions, questions.slice(1, 4));
  const [sourceQuestion] = preparePracticeQuestions(questions, [questions[0]]);

  assert.equal(followingQuestions.length, 3);
  for (const question of followingQuestions) {
    assert.equal(question.stimuli.length, 1);
    assert.match(question.stimuli[0].text, /공통으로 읽을 지문입니다/u);
  }
  const [followingQuestion] = followingQuestions;
  assert.equal(followingQuestion.answerIndex, 2);
  assert.match(followingQuestion.explanation, /두 번째 문항의 해설/u);
  assert.doesNotMatch(sourceQuestion.explanation, /공통으로 읽을 지문/u);
});

test("hides blockquote and inline Markdown markers in question text", () => {
  const nodes = [];
  globalThis.document = {
    createTextNode(textContent) {
      return { textContent };
    },
  };
  const container = {
    replaceChildren() {
      nodes.length = 0;
    },
    append(node) {
      nodes.push(node);
    },
  };

  renderMathText(
    container,
    String.raw`> \* frost-coated: 서리가 내린 \*\* bleak: 황량한 \*\*\* vigorous: 생기가 넘치는
> **[해설]** 내용은 **굵게** 표시되어 있다.
---
## 2 단계`,
    {},
  );
  const renderedText = nodes.map((node) => node.textContent).join("");

  assert.doesNotMatch(renderedText, /\\\*|\*\*|^\s*>/mu);
  assert.match(renderedText, /frost-coated: 서리가 내린 bleak: 황량한 vigorous: 생기가 넘치는/u);
  assert.match(renderedText, /\[해설\] 내용은 굵게 표시되어 있다/u);
  assert.doesNotMatch(renderedText, /(?:^|\n)---(?:\n|$)/u);
});

test("decodes HTML spacing entities without displaying their source text", () => {
  const nodes = [];
  globalThis.document = {
    createTextNode(textContent) {
      return { textContent };
    },
  };
  const container = {
    replaceChildren() {
      nodes.length = 0;
    },
    append(node) {
      nodes.push(node);
    },
  };

  renderMathText(container, "앞 &emsp; 뒤 &nbsp; &amp;lt;", {});
  const renderedText = nodes.map((node) => node.textContent).join("");

  assert.equal(renderedText, "앞 \u2003 뒤 \u00a0 &lt;");
  assert.doesNotMatch(renderedText, /&(?:emsp|nbsp);/u);
});

test("parses inline and markdown-table choices into 5 full options", () => {
  const inlineQ = {
    id: "eng-inline",
    number: "25",
    body: [
      "The graph above shows the survey results. ① First choice text. ② Second choice text. ③ Third choice text. ④ Fourth choice text. ⑤ Fifth choice text.",
      "\\* commute: 통근",
      "> **[정답] ⑤**",
      "> **[해설]** 해설 본문",
    ].join("\n"),
  };
  const tableQ = {
    id: "sci-table",
    number: "1",
    body: [
      "㉠과 ㉡으로 가장 적절한 것은?",
      "| 번호 | ㉠ | ㉡ |",
      "| :---: | :---: | :---: |",
      "| ① | 기화 | 승화 |",
      "| ② | 기화 | 액화 |",
      "| ③ | 기화 | 융해 |",
      "| ④ | 응고 | 승화 |",
      "| ⑤ | 응고 | 액화 |",
      "> **【정답 및 해설】**",
      "> - **정답**: **①**",
    ].join("\n"),
  };
  const [pInline, pTable] = preparePracticeQuestions([inlineQ, tableQ]);
  assert.equal(pInline.options.length, 5);
  assert.equal(pInline.options[4], "Fifth choice text.");
  assert.match(pInline.prompt, /commute: 통근/u);
  assert.equal(pInline.answerIndex, 4);

  assert.equal(pTable.options.length, 5);
  assert.equal(pTable.options[0], "㉠: 기화 / ㉡: 승화");
  assert.equal(pTable.answerIndex, 0);
});

test("keeps passage intact when ①~⑤ are embedded in underline or insertion questions", () => {
  const grammarQ = {
    id: "eng-29",
    number: "29",
    title: "다음 글의 밑줄 친 부분 중, 어법상 틀린 것은?",
    body: [
      "It does not have to be even ① accurate as long as it is useful. The icons ② helps people create ③ models of ④ files and ⑤ folders.",
      "> **[정답] ②**",
    ].join("\n"),
  };
  const insertionQ = {
    id: "eng-38",
    number: "38",
    title: "글의 흐름으로 보아, 주어진 문장이 들어가기에 가장 적절한 곳을 고르시오.",
    body: [
      "As Kuhn proposed, paradigms guide research. ( ① ) First sentence. ( ② ) Second sentence. ( ③ ) Third sentence. ( ④ ) Fourth sentence. ( ⑤ ) Fifth sentence.",
      "> **[정답] ③**",
    ].join("\n"),
  };
  const [pGrammar, pInsert] = preparePracticeQuestions([grammarQ, insertionQ]);
  assert.deepEqual(pGrammar.options, ["①", "②", "③", "④", "⑤"]);
  assert.match(pGrammar.prompt, /① accurate.*⑤ folders\./u);
  assert.equal(pGrammar.answerIndex, 1);

  assert.deepEqual(pInsert.options, ["①", "②", "③", "④", "⑤"]);
  assert.match(pInsert.prompt, /\( ① \).*Fifth sentence\./u);
  assert.equal(pInsert.answerIndex, 2);
});

test("does not leak shared stimuli across mock exam rounds", () => {
  const questions = [
    {
      id: "r1-42",
      number: "42",
      body: "1회차 42번\n**[43~45] 다음 글을 읽고 물음에 답하시오.**\n> 1회차 공통 지문",
    },
    { id: "r1-43", number: "43", body: "1회차 43번" },
    { id: "r1-45", number: "45", body: "1회차 45번" },
    { id: "r2-1", number: "1", body: "2회차 1번" },
    { id: "r2-43", number: "43", body: "2회차 43번" },
  ];
  const prepared = preparePracticeQuestions(questions, questions);
  assert.equal(prepared[1].stimuli.length, 1);
  assert.equal(prepared[2].stimuli.length, 1);
  assert.equal(prepared[4].stimuli.length, 0);
});

test("preserves math pipes inside markdown tables and handles null katex fallback", () => {
  const created = [];
  globalThis.document = {
    createTextNode(textContent) {
      return { type: "text", textContent };
    },
    createElement(tag) {
      const el = { tag, className: "", children: [], textContent: "", append(...items) { this.children.push(...items); } };
      created.push(el);
      return el;
    },
  };
  const container = {
    children: [],
    replaceChildren() { this.children.length = 0; },
    append(...items) { this.children.push(...items); },
  };

  const errors = renderMathText(
    container,
    "| 식 | 값 |\n| --- | --- |\n| $|x|$ | $5$ |",
    null,
  );
  assert.equal(errors, 0);
  const table = container.children.find((el) => el.tag === "table");
  assert.ok(table);
  assert.equal(table.children.length, 2);
  assert.equal(table.children[1].children.length, 2);
  assert.equal(table.children[1].children[0].children[0].textContent, "$|x|$");
});
