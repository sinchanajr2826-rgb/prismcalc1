/* PrismCalc — High-DPI Interactive Colorful Canvas Graph Plotter */
(function () {
  "use strict";

  class PrismGraphPlotter {
    constructor(canvas, readoutEl, onRangeChange) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.readoutEl = readoutEl;
      this.onRangeChange = onRangeChange || (() => {});

      this.xMin = -6.283;
      this.xMax = 6.283;
      this.yMin = -5;
      this.yMax = 5;

      this.state = null; // { expr, derivExpr, secondExpr, variable, bounds, analysis, asts }
      this.options = {
        showMain: true,
        showDeriv: false,
        showSecond: false,
        showArea: true,
        showPoints: true
      };

      this.dragging = false;
      this.lastMouse = null;
      this.hoverX = null;
      this.lastPinchDist = null;
      this.darkMode = false;

      this._bindEvents();
      this.resize();
      window.addEventListener("resize", () => this.resize());
    }

    setTheme(isDark) {
      this.darkMode = Boolean(isDark);
      this.draw();
    }

    _bindEvents() {
      this.canvas.addEventListener("mousedown", (e) => {
        this.dragging = true;
        this.lastMouse = { x: e.clientX, y: e.clientY };
      });

      window.addEventListener("mouseup", () => {
        if (this.dragging) {
          this.dragging = false;
          this.onRangeChange(this.xMin, this.xMax);
        }
      });

      window.addEventListener("mousemove", (e) => {
        const rect = this.canvas.getBoundingClientRect();
        if (this.dragging && this.lastMouse) {
          const dxPx = e.clientX - this.lastMouse.x;
          const dyPx = e.clientY - this.lastMouse.y;
          this.lastMouse = { x: e.clientX, y: e.clientY };
          const xRange = this.xMax - this.xMin;
          const yRange = this.yMax - this.yMin;
          const shiftX = (dxPx / rect.width) * xRange;
          const shiftY = (dyPx / rect.height) * yRange;
          this.xMin -= shiftX;
          this.xMax -= shiftX;
          this.yMin += shiftY;
          this.yMax += shiftY;
          this.draw();
          return;
        }
        const inside =
          e.clientX >= rect.left && e.clientX <= rect.right &&
          e.clientY >= rect.top && e.clientY <= rect.bottom;
        if (inside && this.state) {
          const px = e.clientX - rect.left;
          this.hoverX = this.xMin + (px / rect.width) * (this.xMax - this.xMin);
          this.draw();
        } else if (this.hoverX !== null) {
          this.hoverX = null;
          if (this.readoutEl) this.readoutEl.classList.add("hidden");
          this.draw();
        }
      });

      this.canvas.addEventListener("wheel", (e) => {
        e.preventDefault();
        const factor = e.deltaY > 0 ? 1.15 : 0.87;
        const rect = this.canvas.getBoundingClientRect();
        const mx = (e.clientX - rect.left) / rect.width;
        const my = 1 - (e.clientY - rect.top) / rect.height;
        this.zoomAround(factor, mx, my);
      }, { passive: false });

      // Touch pan & pinch-to-zoom for mobile/tablet app feel
      this.canvas.addEventListener("touchstart", (e) => {
        if (e.touches.length === 1) {
          this.dragging = true;
          this.lastPinchDist = null;
          this.lastMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY };
        } else if (e.touches.length === 2) {
          this.dragging = false;
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          this.lastPinchDist = Math.hypot(dx, dy);
        }
      }, { passive: true });

      this.canvas.addEventListener("touchmove", (e) => {
        if (e.touches.length === 1 && this.dragging && this.lastMouse) {
          e.preventDefault();
          const rect = this.canvas.getBoundingClientRect();
          const dxPx = e.touches[0].clientX - this.lastMouse.x;
          const dyPx = e.touches[0].clientY - this.lastMouse.y;
          this.lastMouse = { x: e.touches[0].clientX, y: e.touches[0].clientY };
          const xRange = this.xMax - this.xMin;
          const yRange = this.yMax - this.yMin;
          this.xMin -= (dxPx / rect.width) * xRange;
          this.xMax -= (dxPx / rect.width) * xRange;
          this.yMin += (dyPx / rect.height) * yRange;
          this.yMax += (dyPx / rect.height) * yRange;
          this.draw();
        } else if (e.touches.length === 2 && this.lastPinchDist) {
          e.preventDefault();
          const dx = e.touches[0].clientX - e.touches[1].clientX;
          const dy = e.touches[0].clientY - e.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          if (dist > 10) {
            const factor = this.lastPinchDist / dist;
            this.lastPinchDist = dist;
            this.zoomAround(factor, 0.5, 0.5);
          }
        }
      }, { passive: false });

      this.canvas.addEventListener("touchend", () => {
        if (this.dragging) {
          this.dragging = false;
          this.onRangeChange(this.xMin, this.xMax);
        }
        this.lastPinchDist = null;
      });
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.width = Math.max(260, rect.width);
      this.height = Math.max(240, rect.height);
      this.canvas.width = Math.floor(this.width * dpr);
      this.canvas.height = Math.floor(this.height * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.draw();
    }

    setData(graphData) {
      const engine = window.PrismEngine;
      let mainAst = null, derivAst = null, secondAst = null;
      try { mainAst = engine.parseExpression(graphData.expr); } catch (_) {}
      try { if (graphData.derivExpr) derivAst = engine.parseExpression(graphData.derivExpr); } catch (_) {}
      try { if (graphData.secondExpr) secondAst = engine.parseExpression(graphData.secondExpr); } catch (_) {}

      this.state = {
        ...graphData,
        mainAst,
        derivAst,
        secondAst
      };

      const [rMin, rMax] = graphData.defaultRange || [-6.283, 6.283];
      this.setRange(rMin, rMax, true);
    }

    setRange(xMin, xMax, autoY = true) {
      this.xMin = xMin;
      this.xMax = xMax;
      if (autoY && this.state && this.state.mainAst) {
        this._autoScaleY();
      }
      this.draw();
    }

    setOptions(opts) {
      this.options = { ...this.options, ...opts };
      this.draw();
    }

    zoom(factor) {
      this.zoomAround(factor, 0.5, 0.5);
    }

    zoomAround(factor, fx = 0.5, fy = 0.5) {
      const cx = this.xMin + (this.xMax - this.xMin) * fx;
      const cy = this.yMin + (this.yMax - this.yMin) * fy;
      const newW = Math.max(0.2, Math.min(200, (this.xMax - this.xMin) * factor));
      const newH = Math.max(0.2, Math.min(200, (this.yMax - this.yMin) * factor));
      this.xMin = cx - newW * fx;
      this.xMax = cx + newW * (1 - fx);
      this.yMin = cy - newH * fy;
      this.yMax = cy + newH * (1 - fy);
      this.draw();
      this.onRangeChange(this.xMin, this.xMax);
    }

    resetView() {
      if (!this.state) return;
      const [rMin, rMax] = this.state.defaultRange || [-6.283, 6.283];
      this.setRange(rMin, rMax, true);
      this.onRangeChange(this.xMin, this.xMax);
    }

    _autoScaleY() {
      const engine = window.PrismEngine;
      const v = this.state.variable || "x";
      const ys = [];
      const steps = 160;
      for (let i = 0; i <= steps; i++) {
        const x = this.xMin + (i / steps) * (this.xMax - this.xMin);
        const y = engine.evalAst(this.state.mainAst, { [v]: x });
        if (Number.isFinite(y) && Math.abs(y) < 1e4) ys.push(y);
      }
      if (!ys.length) {
        this.yMin = -5; this.yMax = 5; return;
      }
      ys.sort((a, b) => a - b);
      // Trim extreme 3% spikes so asymptotes don't flatten the whole plot
      const lo = ys[Math.floor(ys.length * 0.03)];
      const hi = ys[Math.floor(ys.length * 0.97)];
      const span = Math.max(2, hi - lo);
      const pad = span * 0.22;
      this.yMin = Math.max(-60, lo - pad);
      this.yMax = Math.min(60, hi + pad);
      if (this.yMax - this.yMin < 1) {
        const mid = (this.yMin + this.yMax) / 2;
        this.yMin = mid - 2;
        this.yMax = mid + 2;
      }
    }

    toPxX(x) { return ((x - this.xMin) / (this.xMax - this.xMin)) * this.width; }
    toPxY(y) { return this.height - ((y - this.yMin) / (this.yMax - this.yMin)) * this.height; }

    _niceStep(range) {
      const raw = range / 8;
      const pow = Math.pow(10, Math.floor(Math.log10(raw)));
      const frac = raw / pow;
      if (frac <= 1.5) return pow;
      if (frac <= 3) return 2 * pow;
      if (frac <= 7) return 5 * pow;
      return 10 * pow;
    }

    _drawGrid(ctx) {
      const dark = this.darkMode;
      ctx.fillStyle = dark ? "#14182b" : "#fffefc";
      ctx.fillRect(0, 0, this.width, this.height);

      const xStep = this._niceStep(this.xMax - this.xMin);
      const yStep = this._niceStep(this.yMax - this.yMin);

      // Grid lines
      ctx.lineWidth = 1;
      ctx.strokeStyle = dark ? "rgba(255,255,255,0.08)" : "#f1ece2";
      ctx.beginPath();
      for (let x = Math.ceil(this.xMin / xStep) * xStep; x <= this.xMax; x += xStep) {
        const px = this.toPxX(x);
        ctx.moveTo(px, 0); ctx.lineTo(px, this.height);
      }
      for (let y = Math.ceil(this.yMin / yStep) * yStep; y <= this.yMax; y += yStep) {
        const py = this.toPxY(y);
        ctx.moveTo(0, py); ctx.lineTo(this.width, py);
      }
      ctx.stroke();

      // Main Axes
      const axY = this.toPxY(0);
      const axX = this.toPxX(0);
      ctx.strokeStyle = dark ? "#8d92c4" : "#6c6a8d";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      if (axY >= 0 && axY <= this.height) {
        ctx.moveTo(0, axY); ctx.lineTo(this.width, axY);
      }
      if (axX >= 0 && axX <= this.width) {
        ctx.moveTo(axX, 0); ctx.lineTo(axX, this.height);
      }
      ctx.stroke();

      // Tick labels
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = dark ? "#a8aedb" : "#7b789a";
      const labelY = Math.min(this.height - 6, Math.max(12, axY + 14));
      for (let x = Math.ceil(this.xMin / xStep) * xStep; x <= this.xMax; x += xStep) {
        if (Math.abs(x) < 1e-8) continue;
        const px = this.toPxX(x);
        ctx.textAlign = "center";
        ctx.fillText(Number(x.toFixed(2)).toString(), px, labelY);
      }
      const labelX = Math.min(this.width - 28, Math.max(6, axX + 6));
      for (let y = Math.ceil(this.yMin / yStep) * yStep; y <= this.yMax; y += yStep) {
        if (Math.abs(y) < 1e-8) continue;
        const py = this.toPxY(y);
        ctx.textAlign = "left";
        ctx.fillText(Number(y.toFixed(2)).toString(), labelX, py + 3);
      }
    }

    _drawShadedArea(ctx, ast, v, a, b) {
      const engine = window.PrismEngine;
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      const steps = 160;
      const axY = this.toPxY(0);

      // Draw positive area in mint and negative area in coral-soft
      for (let i = 0; i < steps; i++) {
        const x0 = lo + (i / steps) * (hi - lo);
        const x1 = lo + ((i + 1) / steps) * (hi - lo);
        const y0 = engine.evalAst(ast, { [v]: x0 });
        const y1 = engine.evalAst(ast, { [v]: x1 });
        if (!Number.isFinite(y0) || !Number.isFinite(y1) || Math.abs(y0) > 1e5 || Math.abs(y1) > 1e5) continue;
        const px0 = this.toPxX(x0), px1 = this.toPxX(x1);
        const py0 = this.toPxY(y0), py1 = this.toPxY(y1);
        ctx.fillStyle = (y0 + y1) >= 0 ? "rgba(0, 184, 148, 0.24)" : "rgba(255, 92, 108, 0.22)";
        ctx.beginPath();
        ctx.moveTo(px0, axY);
        ctx.lineTo(px0, py0);
        ctx.lineTo(px1, py1);
        ctx.lineTo(px1, axY);
        ctx.closePath();
        ctx.fill();
      }

      // Limit vertical dashed lines
      ctx.save();
      ctx.strokeStyle = "#00997a";
      ctx.lineWidth = 1.8;
      ctx.setLineDash([5, 4]);
      for (const bound of [lo, hi]) {
        const bx = this.toPxX(bound);
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        ctx.lineTo(bx, this.height);
        ctx.stroke();
      }
      ctx.restore();
    }

    _plotCurve(ctx, ast, v, color, width, dash = []) {
      if (!ast) return;
      const engine = window.PrismEngine;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.setLineDash(dash);

      const samples = Math.max(420, Math.floor(this.width * 1.4));
      let penDown = false;
      let prevY = null;
      const jumpLimit = (this.yMax - this.yMin) * 0.9;

      ctx.beginPath();
      for (let i = 0; i <= samples; i++) {
        const x = this.xMin + (i / samples) * (this.xMax - this.xMin);
        const y = engine.evalAst(ast, { [v]: x });
        if (!Number.isFinite(y) || Math.abs(y) > 1e5 || (prevY !== null && Math.abs(y - prevY) > jumpLimit)) {
          penDown = false;
          prevY = Number.isFinite(y) ? y : null;
          continue;
        }
        const px = this.toPxX(x);
        const py = this.toPxY(y);
        if (!penDown) {
          ctx.moveTo(px, py);
          penDown = true;
        } else {
          ctx.lineTo(px, py);
        }
        prevY = y;
      }
      ctx.stroke();
      ctx.restore();
    }

    _drawPin(ctx, x, y, color, label) {
      const px = this.toPxX(x);
      const py = this.toPxY(y);
      if (px < -10 || px > this.width + 10 || py < -10 || py > this.height + 10) return;

      ctx.beginPath();
      ctx.arc(px, py, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#fff";
      ctx.stroke();

      if (label) {
        ctx.font = '700 10px "Plus Jakarta Sans", sans-serif';
        const tw = ctx.measureText(label).width + 8;
        const bx = Math.min(this.width - tw - 4, Math.max(4, px - tw / 2));
        const by = py < 28 ? py + 10 : py - 24;
        ctx.fillStyle = "rgba(30, 27, 75, 0.85)";
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(bx, by, tw, 17, 5) : ctx.rect(bx, by, tw, 17);
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "left";
        ctx.fillText(label, bx + 4, by + 12);
      }
    }

    draw() {
      const ctx = this.ctx;
      if (!ctx || !this.width || !this.height) return;
      this._drawGrid(ctx);
      if (!this.state || !this.state.mainAst) return;

      const v = this.state.variable || "x";

      if (this.options.showArea && this.state.bounds) {
        this._drawShadedArea(ctx, this.state.mainAst, v, this.state.bounds[0], this.state.bounds[1]);
      }

      if (this.options.showSecond && this.state.secondAst) {
        this._plotCurve(ctx, this.state.secondAst, v, "#8b5cf6", 2, [3, 5]);
      }
      if (this.options.showDeriv && this.state.derivAst) {
        this._plotCurve(ctx, this.state.derivAst, v, "#ff5c6c", 2.3, [7, 5]);
      }
      if (this.options.showMain) {
        this._plotCurve(ctx, this.state.mainAst, v, "#3b5bff", 3.1, []);
      }

      // Draw key points
      if (this.options.showPoints && this.state.analysis) {
        const an = this.state.analysis;
        // Roots
        for (const r of (an.roots || []).slice(0, 6)) {
          this._drawPin(ctx, r, 0, "#00b894", `Root ${Number(r.toFixed(2))}`);
        }
        // Extrema
        for (const ex of (an.extrema || []).slice(0, 5)) {
          this._drawPin(ctx, ex.x, ex.y, ex.type === "Local Max" ? "#ff5c6c" : "#ffb000", ex.type === "Local Max" ? "Max" : "Min");
        }
        // Inflection
        for (const inf of (an.inflections || []).slice(0, 4)) {
          this._drawPin(ctx, inf.x, inf.y, "#8b5cf6", "Inflect");
        }
      }

      // Hover crosshair
      if (this.hoverX !== null && this.state.mainAst) {
        const engine = window.PrismEngine;
        const y = engine.evalAst(this.state.mainAst, { [v]: this.hoverX });
        const dy = this.state.derivAst ? engine.evalAst(this.state.derivAst, { [v]: this.hoverX }) : NaN;
        const px = this.toPxX(this.hoverX);

        ctx.save();
        ctx.strokeStyle = "rgba(30, 27, 75, 0.35)";
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(px, 0); ctx.lineTo(px, this.height);
        ctx.stroke();
        ctx.restore();

        if (Number.isFinite(y) && Math.abs(y) < 1e5) {
          this._drawPin(ctx, this.hoverX, y, "#1e1b4b", null);
        }

        if (this.readoutEl) {
          const yText = Number.isFinite(y) ? engine.fmtNum(y, 4) : "undefined";
          const dyText = Number.isFinite(dy) ? engine.fmtNum(dy, 4) : "—";
          this.readoutEl.innerHTML = `${v} = ${engine.fmtNum(this.hoverX, 3)}<br>f(${v}) = ${yText}<br>f'(${v}) = ${dyText}`;
          this.readoutEl.classList.remove("hidden");
        }
      }
    }

    exportPng(filename = "prismcalc-graph.png") {
      const link = document.createElement("a");
      link.download = filename;
      link.href = this.canvas.toDataURL("image/png");
      link.click();
    }
  }

  window.PrismGraphPlotter = PrismGraphPlotter;
})();
