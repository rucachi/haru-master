/**
 * Tablet-friendly Pointer Events handwriting scratchpad with S-Pen palm rejection.
 */
export function createVocabScratchpad(canvas, {
  onStrokeChange = () => {},
} = {}) {
  const ctx = canvas.getContext("2d");
  const strokes = [];
  let currentStroke = null;
  let activePointerId = null;

  let tool = "pen"; // "pen" | "eraser"
  let color = "#20233a";
  let lineWidth = 2.6;
  let penOnly = false;
  let showGuideLines = true;

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2.5));
    const targetW = Math.round(rect.width * dpr);
    const targetH = Math.round(rect.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      redraw();
    }
  }

  function drawGuideLines(w, h) {
    if (!showGuideLines) return;
    ctx.save();
    const rowHeight = 68;
    const topMargin = 24;
    for (let y = topMargin; y < h - 18; y += rowHeight) {
      // Top solid guide
      ctx.strokeStyle = "rgba(98, 88, 232, 0.14)";
      ctx.lineWidth = 1;
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(14, y);
      ctx.lineTo(w - 14, y);
      ctx.stroke();

      // Middle dashed guide (x-height)
      ctx.strokeStyle = "rgba(98, 88, 232, 0.18)";
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(14, y + 24);
      ctx.lineTo(w - 14, y + 24);
      ctx.stroke();

      // Baseline (reddish accent like English notebook)
      ctx.strokeStyle = "rgba(206, 94, 82, 0.24)";
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(14, y + 48);
      ctx.lineTo(w - 14, y + 48);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStroke(stroke, w, h) {
    const pts = stroke.points;
    if (!pts.length) return;
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (stroke.tool === "eraser") {
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 18;
    } else {
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
    }

    if (pts.length === 1) {
      ctx.fillStyle = stroke.tool === "eraser" ? "#ffffff" : stroke.color;
      ctx.beginPath();
      ctx.arc(pts[0].x * w, pts[0].y * h, ctx.lineWidth / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x * w, pts[0].y * h);
    for (let i = 1; i < pts.length - 1; i++) {
      const midX = ((pts[i].x + pts[i + 1].x) / 2) * w;
      const midY = ((pts[i].y + pts[i + 1].y) / 2) * h;
      ctx.quadraticCurveTo(pts[i].x * w, pts[i].y * h, midX, midY);
    }
    const last = pts[pts.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    ctx.stroke();
    ctx.restore();
  }

  function redraw() {
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2.5));
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    drawGuideLines(w, h);
    for (const stroke of strokes) {
      drawStroke(stroke, w, h);
    }
    ctx.restore();
  }

  function normalizedPoint(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (event.clientY - rect.top) / rect.height)),
    };
  }

  function handlePointerDown(event) {
    if (penOnly && event.pointerType !== "pen") {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    resizeCanvas();
    activePointerId = event.pointerId;
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported.
    }
    const pressureFactor = event.pointerType === "pen" && event.pressure > 0
      ? 0.65 + event.pressure * 0.9
      : 1;
    currentStroke = {
      tool: event.pointerType === "pen" && event.buttons === 32 ? "eraser" : tool,
      color,
      width: lineWidth * pressureFactor,
      points: [normalizedPoint(event)],
    };
    strokes.push(currentStroke);
    redraw();
    onStrokeChange(strokes.length);
  }

  function handlePointerMove(event) {
    if (activePointerId !== event.pointerId || !currentStroke) return;
    event.preventDefault();
    const events = typeof event.getCoalescedEvents === "function"
      ? event.getCoalescedEvents()
      : [event];
    for (const item of events) {
      currentStroke.points.push(normalizedPoint(item));
    }
    redraw();
  }

  function finishStroke(event) {
    if (activePointerId !== event.pointerId) return;
    activePointerId = null;
    currentStroke = null;
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore if pointer capture was already released.
    }
  }

  canvas.addEventListener("pointerdown", handlePointerDown);
  canvas.addEventListener("pointermove", handlePointerMove);
  canvas.addEventListener("pointerup", finishStroke);
  canvas.addEventListener("pointercancel", finishStroke);

  const resizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => resizeCanvas())
    : null;
  resizeObserver?.observe(canvas);
  resizeCanvas();

  return {
    clear() {
      strokes.length = 0;
      currentStroke = null;
      activePointerId = null;
      redraw();
      onStrokeChange(0);
    },
    undo() {
      if (!strokes.length) return;
      strokes.pop();
      redraw();
      onStrokeChange(strokes.length);
    },
    setTool(nextTool) {
      tool = nextTool === "eraser" ? "eraser" : "pen";
    },
    setColor(nextColor) {
      color = nextColor;
      tool = "pen";
    },
    setPenOnly(enabled) {
      penOnly = Boolean(enabled);
    },
    setShowGuideLines(enabled) {
      showGuideLines = Boolean(enabled);
      redraw();
    },
    resize: resizeCanvas,
    destroy() {
      resizeObserver?.disconnect();
      canvas.removeEventListener("pointerdown", handlePointerDown);
      canvas.removeEventListener("pointermove", handlePointerMove);
      canvas.removeEventListener("pointerup", finishStroke);
      canvas.removeEventListener("pointercancel", finishStroke);
    },
  };
}
