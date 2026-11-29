const KATEX_VERSION = "0.16.22";
const HANGUL_AND_CIRCLED = /[가-힣ㄱ-ㅎㅏ-ㅣ㉠-㉭①-⑳]/;
const HTML_ENTITIES = {
  "&amp;": "&",
  "&emsp;": "\u2003",
  "&gt;": ">",
  "&lt;": "<",
  "&nbsp;": "\u00a0",
};
let katexPromise;

function isEscaped(source, index) {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === "\\"; cursor -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function findBalancedBraceEnd(source, openIndex) {
  let depth = 0;
  for (let index = openIndex; index < source.length; index += 1) {
    if (source[index] === "\\" && index + 1 < source.length) {
      index += 1;
      continue;
    }
    if (source[index] === "{") depth += 1;
    if (source[index] === "}") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
}

function findInlineDollarEnd(source, openIndex) {
  let braceDepth = 0;
  for (let index = openIndex + 1; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\n" || character === "\r") return -1;
    if (character === "\\" && index + 1 < source.length) {
      if ("${}[]()".includes(source[index + 1])) {
        index += 1;
        continue;
      }
    }
    if (!isEscaped(source, index)) {
      if (character === "{") braceDepth += 1;
      if (character === "}") braceDepth = Math.max(0, braceDepth - 1);
      if (character === "$" && braceDepth === 0) return index;
    }
  }
  return -1;
}

function findDisplayDollarEnd(source, openIndex) {
  for (let index = openIndex + 2; index < source.length - 1; index += 1) {
    if (source[index] === "$" && source[index + 1] === "$" && !isEscaped(source, index)) {
      return index;
    }
  }
  return -1;
}

function findBackslashDelimiterEnd(source, openIndex, closingDelimiter) {
  const end = source.indexOf(closingDelimiter, openIndex + 2);
  return end >= 0 && !isEscaped(source, end) ? end : -1;
}

function findNextMath(source, startIndex) {
  for (let index = startIndex; index < source.length; index += 1) {
    if (source[index] === "\\" && !isEscaped(source, index)) {
      const delimiter = source.slice(index, index + 2);
      if (delimiter === "\\(" || delimiter === "\\[") {
        const closing = delimiter === "\\(" ? "\\)" : "\\]";
        const end = findBackslashDelimiterEnd(source, index, closing);
        if (end >= 0) {
          return {
            start: index,
            end: end + 2,
            latex: source.slice(index + 2, end),
            displayMode: delimiter === "\\[",
          };
        }
      }
    }

    if (source[index] !== "$" || isEscaped(source, index)) continue;
    if (source[index + 1] === "$") {
      const end = findDisplayDollarEnd(source, index);
      if (end >= 0) {
        return {
          start: index,
          end: end + 2,
          latex: source.slice(index + 2, end),
          displayMode: true,
        };
      }
      continue;
    }
    const end = findInlineDollarEnd(source, index);
    if (end >= 0) {
      return {
        start: index,
        end: end + 1,
        latex: source.slice(index + 1, end),
        displayMode: false,
      };
    }
  }
  return null;
}

function escapeTextPercent(text) {
  let output = "";
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === "%" && !isEscaped(text, index)) output += "\\";
    output += text[index];
  }
  return output;
}

function escapeTextContent(text) {
  return escapeTextPercent(text).replace(/([#$&_{}])/g, "\\$1");
}

function cleanQuestionMarkup(text) {
  return text
    .replace(/\\\*(?:\\\*){0,2}\s+(?=[A-Za-z])/gu, "")
    .replace(/(^|\n)[ \t]*>[ \t]?/gu, "$1")
    .replace(/(^|\n)[ \t]*#{1,6}[ \t]+/gu, "$1")
    .replace(/<\/?(?:fieldset|legend|u|strong|em|b|i)(?:\s+[^>]*)?>/giu, "")
    .replace(/<br\s*\/?>/giu, "\n")
    .replace(/(^|\n)[ \t]*(?:-{3,}|_{3,}|\*{3,})[ \t]*(?=\n|$)/gu, "$1")
    .replace(/\\([*_`])/gu, "$1")
    .replace(/\*\*/gu, "")
    .replace(/(^|[^\\])\*([^*\n]+)\*(?!\*)/gu, "$1$2")
    .replace(/(^|\n)[ \t]*[*+-][ \t]+(?=\S)/gu, "$1")
    .replace(/`([^`]+)`/gu, "$1")
    .replace(/&(?:amp|emsp|gt|lt|nbsp);/giu, (entity) => HTML_ENTITIES[entity.toLowerCase()]);
}

function renderTextGroupContent(content) {
  const tokens = [];
  let cursor = 0;
  while (cursor < content.length) {
    const dollarIndex = content.indexOf("$", cursor);
    const degreeMacroIndex = content.indexOf("\\textdegree", cursor);
    const celsiusIndex = content.indexOf("℃", cursor);
    const degreeIndex = content.indexOf("°", cursor);
    const positions = [dollarIndex, degreeMacroIndex, celsiusIndex, degreeIndex]
      .filter((index) => index >= 0);
    if (positions.length === 0) break;
    const tokenIndex = Math.min(...positions);
    if (tokenIndex > cursor) {
      tokens.push({ type: "text", value: content.slice(cursor, tokenIndex) });
    }

    if (tokenIndex === dollarIndex && !isEscaped(content, dollarIndex)) {
      const endIndex = findInlineDollarEnd(content, dollarIndex);
      if (endIndex >= 0) {
        tokens.push({ type: "math", value: content.slice(dollarIndex + 1, endIndex) });
        cursor = endIndex + 1;
        continue;
      }
    } else if (tokenIndex === degreeMacroIndex) {
      tokens.push({ type: "degree", value: "" });
      cursor = degreeMacroIndex + "\\textdegree".length;
      continue;
    } else if (tokenIndex === celsiusIndex) {
      tokens.push({ type: "celsius", value: "" });
      cursor = celsiusIndex + 1;
      continue;
    } else if (tokenIndex === degreeIndex) {
      tokens.push({ type: "degree", value: "" });
      cursor = degreeIndex + 1;
      continue;
    }

    tokens.push({ type: "text", value: content.slice(tokenIndex, tokenIndex + 1) });
    cursor = tokenIndex + 1;
  }
  if (cursor < content.length) {
    tokens.push({ type: "text", value: content.slice(cursor) });
  }

  if (!tokens.some((token) => token.type !== "text")) {
    return `\\text{${escapeTextPercent(content)}}`;
  }
  return tokens.map((token) => {
    if (token.type === "math") return token.value;
    if (token.type === "degree") return "{}^{\\circ}";
    if (token.type === "celsius") return "{}^{\\circ}\\text{C}";
    return token.value ? `\\text{${escapeTextContent(token.value)}}` : "";
  }).join("");
}

function normalizeTextGroups(latex) {
  let output = "";
  let cursor = 0;
  while (cursor < latex.length) {
    const commandIndex = latex.indexOf("\\text{", cursor);
    if (commandIndex < 0) {
      output += latex.slice(cursor);
      break;
    }
    output += latex.slice(cursor, commandIndex);
    const openIndex = commandIndex + 5;
    const closeIndex = findBalancedBraceEnd(latex, openIndex);
    if (closeIndex < 0) {
      output += latex.slice(commandIndex);
      break;
    }

    const content = latex.slice(openIndex + 1, closeIndex);
    output += renderTextGroupContent(content);
    cursor = closeIndex + 1;
  }
  return output;
}

function wrapHangulText(latex) {
  let output = "";
  let cursor = 0;
  while (cursor < latex.length) {
    if (latex.startsWith("\\text{", cursor)) {
      const openIndex = cursor + 5;
      const closeIndex = findBalancedBraceEnd(latex, openIndex);
      if (closeIndex >= 0) {
        output += latex.slice(cursor, closeIndex + 1);
        cursor = closeIndex + 1;
        continue;
      }
    }
    if (HANGUL_AND_CIRCLED.test(latex[cursor])) {
      let end = cursor + 1;
      while (end < latex.length && HANGUL_AND_CIRCLED.test(latex[end])) end += 1;
      output += `\\text{${latex.slice(cursor, end)}}`;
      cursor = end;
      continue;
    }
    output += latex[cursor];
    cursor += 1;
  }
  return output;
}

export function normalizeLatex(latex) {
  const withTextGroups = escapeTextPercent(normalizeTextGroups(latex))
    .replace(/\\textdegree\b/g, "{}^{\\circ}")
    .replace(/℃/g, "{}^{\\circ}\\text{C}")
    .replace(/°/g, "^{\\circ}");
  return wrapHangulText(withTextGroups);
}

export function loadKatex() {
  if (window.katex) return Promise.resolve(window.katex);
  if (katexPromise) return katexPromise;

  katexPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://cdn.jsdelivr.net/npm/katex@${KATEX_VERSION}/dist/katex.min.js`;
    script.onload = () => {
      if (window.katex) resolve(window.katex);
      else reject(new Error("KaTeX loaded without its renderer."));
    };
    script.onerror = () => reject(new Error("KaTeX could not be loaded."));
    document.head.append(script);
  });
  return katexPromise;
}

function formatInlineNumberedItems(text) {
  return text
    .replace(/([.?!])[ \t]*>[ \t]+(?=[ㄱ-ㅎ①-⑤])/gu, "$1\n\n")
    .split(/\r?\n/u)
    .map((line) => {
      let formatted = line;
      if (/:\s*\(1\)\s/u.test(formatted) && /\(2\)\s/u.test(formatted)) {
        formatted = formatted
          .replace(/:\s*(?=\(1\)\s)/u, ":\n")
          .replace(/,\s*(?=\([2-9]\)\s)/gu, "\n")
          .replace(/[ \t]+(?=\([2-9]\)\s)/gu, "\n");
      } else if (/^\s*(?:[-*+]\s*)?\(1\)/u.test(formatted) && /\(2\)/u.test(formatted)) {
        formatted = formatted.replace(/\s*[,/]\s*(?=\([2-9]\))/gu, "\n");
      } else if (/^\s*(?:[-*+]\s*)?1\)/u.test(formatted) && /\/\s*2\)/u.test(formatted)) {
        formatted = formatted.replace(/\s*\/\s*(?=[2-9]\))/gu, "\n");
      }
      return formatted;
    })
    .join("\n");
}

function renderMathSegment(container, rawSource, katex) {
  const source = formatInlineNumberedItems(rawSource);
  let cursor = 0;
  let errors = 0;

  while (cursor < source.length) {
    const segment = findNextMath(source, cursor);
    if (!segment) {
      const text = cleanQuestionMarkup(source.slice(cursor));
      if (text) container.append(document.createTextNode(text));
      break;
    }
    if (segment.start > cursor) {
      const text = cleanQuestionMarkup(source.slice(cursor, segment.start));
      if (text) container.append(document.createTextNode(text));
    }

    if (/^_+$/.test(segment.latex)) {
      const blank = document.createElement("span");
      blank.className = "question-blank";
      blank.textContent = segment.latex;
      container.append(blank);
      cursor = segment.end;
      continue;
    }

    const node = document.createElement(segment.displayMode ? "div" : "span");
    node.className = segment.displayMode ? "math-display" : "math-inline";
    if (!katex || typeof katex.render !== "function") {
      node.textContent = source.slice(segment.start, segment.end);
      container.append(node);
      cursor = segment.end;
      continue;
    }
    try {
      katex.render(normalizeLatex(segment.latex), node, {
        displayMode: segment.displayMode,
        throwOnError: true,
        strict: "ignore",
        trust: false,
        macros: {
          "\\overparen": "\\overset{\\frown}{#1}",
          "\\llap": "\\mathllap{#1}",
        },
      });
    } catch (error) {
      errors += 1;
      node.classList.add("math-render-failed");
      node.textContent = source.slice(segment.start, segment.end);
      console.error("Could not render a question formula.", {
        formula: segment.latex,
        error,
      });
    }
    container.append(node);
    cursor = segment.end;
  }

  return errors;
}

function splitTableCells(line) {
  const inner = line.slice(1, -1);
  const cells = [];
  let current = "";
  let inMath = false;
  for (let i = 0; i < inner.length; i += 1) {
    const ch = inner[i];
    if (ch === "\\" && i + 1 < inner.length) {
      current += ch + inner[i + 1];
      i += 1;
      continue;
    }
    if (ch === "$") {
      inMath = !inMath;
      current += ch;
      continue;
    }
    if (ch === "|" && !inMath) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function isTableLine(line) {
  const trimmed = line.trim().replace(/^>\s*/u, "");
  return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.length > 2;
}

function isSeparatorCells(cells) {
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/u.test(c.trim()));
}

const SAFE_SVG_TAGS = new Set([
  "svg", "g", "line", "path", "circle", "rect", "ellipse",
  "polygon", "polyline", "text", "tspan", "defs", "marker",
]);

function sanitizeSvgNode(node, doc) {
  if (node.nodeType === 3) {
    return doc.createTextNode(node.nodeValue || "");
  }
  if (node.nodeType !== 1) return null;
  const tag = node.localName.toLowerCase();
  if (!SAFE_SVG_TAGS.has(tag)) return null;
  const clean = doc.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const attr of Array.from(node.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith("on") || /^\s*javascript:/i.test(attr.value)) continue;
    clean.setAttribute(attr.name, attr.value);
  }
  for (const child of Array.from(node.childNodes)) {
    const cleanChild = sanitizeSvgNode(child, doc);
    if (cleanChild) clean.append(cleanChild);
  }
  return clean;
}

function renderEmbeddedSvg(container, svgMarkup) {
  if (typeof DOMParser === "undefined") {
    container.append(document.createTextNode(svgMarkup));
    return;
  }
  const stripped = svgMarkup.replace(/<!--[\s\S]*?-->/gu, "");
  const parsed = new DOMParser().parseFromString(stripped, "image/svg+xml");
  const svgEl = parsed.documentElement;
  if (!svgEl || svgEl.localName.toLowerCase() !== "svg" || parsed.querySelector("parsererror")) {
    container.append(document.createTextNode(svgMarkup));
    return;
  }
  const cleanSvg = sanitizeSvgNode(svgEl, document);
  if (!cleanSvg) return;
  const wrap = document.createElement("div");
  wrap.className = "question-svg";
  wrap.append(cleanSvg);
  container.append(wrap);
}

function renderEmbeddedHtmlTable(container, tableMarkup, katex) {
  if (typeof DOMParser === "undefined") {
    container.append(document.createTextNode(tableMarkup));
    return 0;
  }
  const parsed = new DOMParser().parseFromString(tableMarkup, "text/html");
  const sourceTable = parsed.querySelector("table");
  if (!sourceTable) {
    container.append(document.createTextNode(tableMarkup));
    return 0;
  }
  let errors = 0;
  const table = document.createElement("table");
  table.className = "question-table";
  for (const sourceRow of sourceTable.querySelectorAll("tr")) {
    const tr = document.createElement("tr");
    for (const sourceCell of sourceRow.children) {
      const tag = sourceCell.tagName.toLowerCase();
      if (tag !== "th" && tag !== "td") continue;
      const cell = document.createElement(tag);
      for (const spanAttr of ["colspan", "rowspan"]) {
        const val = sourceCell.getAttribute(spanAttr);
        if (val && /^\d+$/.test(val)) cell.setAttribute(spanAttr, val);
      }
      errors += renderMathSegment(cell, sourceCell.textContent || "", katex);
      tr.append(cell);
    }
    if (tr.children.length) table.append(tr);
  }
  container.append(table);
  return errors;
}

function renderTextOrMarkdownTables(container, str, katex) {
  if (!document.createElement || !str.includes("|")) {
    return renderMathSegment(container, str, katex);
  }

  const lines = str.split(/\r?\n/u);
  let errors = 0;
  let textBuffer = [];
  let index = 0;

  function flushTextBuffer() {
    if (!textBuffer.length) return;
    errors += renderMathSegment(container, textBuffer.join("\n"), katex);
    textBuffer = [];
  }

  while (index < lines.length) {
    if (isTableLine(lines[index]) && index + 1 < lines.length && isTableLine(lines[index + 1])) {
      flushTextBuffer();
      const tableLines = [];
      while (index < lines.length && isTableLine(lines[index])) {
        tableLines.push(lines[index].trim().replace(/^>\s*/u, ""));
        index += 1;
      }
      const rows = tableLines
        .map((line) => splitTableCells(line))
        .filter((cells) => !isSeparatorCells(cells));
      if (rows.length) {
        const table = document.createElement("table");
        table.className = "question-table";
        rows.forEach((cells, rowIdx) => {
          const tr = document.createElement("tr");
          cells.forEach((cellText) => {
            const cell = document.createElement(rowIdx === 0 && rows.length > 1 ? "th" : "td");
            errors += renderMathSegment(cell, cellText, katex);
            tr.append(cell);
          });
          table.append(tr);
        });
        container.append(table);
      }
      continue;
    }
    textBuffer.push(lines[index]);
    index += 1;
  }
  flushTextBuffer();
  return errors;
}

export function renderMathText(container, source, katex) {
  container.replaceChildren();
  const str = String(source || "");
  const embedPattern = /<svg\b[\s\S]*?<\/svg>|<table\b[\s\S]*?<\/table>/giu;
  if (!document.createElement || !embedPattern.test(str)) {
    return renderTextOrMarkdownTables(container, str, katex);
  }

  embedPattern.lastIndex = 0;
  let errors = 0;
  let cursor = 0;
  let match;
  while ((match = embedPattern.exec(str)) !== null) {
    if (match.index > cursor) {
      errors += renderTextOrMarkdownTables(container, str.slice(cursor, match.index), katex);
    }
    const block = match[0];
    if (/^<svg\b/iu.test(block)) {
      renderEmbeddedSvg(container, block);
    } else {
      errors += renderEmbeddedHtmlTable(container, block, katex);
    }
    cursor = match.index + block.length;
  }
  if (cursor < str.length) {
    errors += renderTextOrMarkdownTables(container, str.slice(cursor), katex);
  }
  return errors;
}

export function renderSharedStimuli(container, stimuli, katex) {
  container.replaceChildren();
  container.hidden = stimuli.length === 0;
  for (const stimulus of stimuli) {
    const section = document.createElement("section");
    section.className = "shared-stimulus";
    const heading = document.createElement("strong");
    heading.textContent = `공통 지문 · ${stimulus.start}~${stimulus.end}번`;
    const content = document.createElement("div");
    content.className = "question-body";
    renderMathText(content, stimulus.text, katex);
    section.append(heading, content);
    container.append(section);
  }
}
