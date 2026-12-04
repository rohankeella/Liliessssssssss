(function (global) {
  "use strict";

  function createRng(seed) {
    let s = seed >>> 0;
    return function rand() {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeCanvas(w, h) {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function smoothstep(edge0, edge1, x) {
    const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  /**
   * Computes half-width profile for a stargazer lily petal at normalized v in [0, 1].
   * v = 0 is base, v = 1 is tip.
   */
  function petalHalfWidth(v, maxHalfW, ruffleSeed, isInner) {
    // Broad lance-ovate lily silhouette: narrow throat, swells around v=0.38..0.52, tapers to pointed tip
    const baseNarrow = 0.14 + 0.86 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.78);
    const tipTaper = 1.0 - smoothstep(0.76, 1.0, v) * 0.88;
    const fullness = isInner ? 1.08 : 0.94;
    // Organic margin ruffle
    const ruffleAmp = 0.045 * smoothstep(0.15, 0.45, v) * (1.0 - smoothstep(0.84, 1.0, v));
    const ruffle =
      Math.sin(v * 23.0 + ruffleSeed) * 0.6 +
      Math.sin(v * 41.0 - ruffleSeed * 1.7) * 0.4;
    return maxHalfW * fullness * baseNarrow * tipTaper * (1.0 + ruffleAmp * ruffle);
  }

  /**
   * Draws fuzzy translucent backlit cilia hairs along an arbitrary polyline of {x, y, nx, ny}.
   */
  function drawCiliaAlongContour(ctx, points, rand, opts) {
    const {
      density = 1.0,
      minLen = 12,
      maxLen = 40,
      tipColor = "rgba(255, 248, 255, 0.0)",
      rootColor = "rgba(246, 236, 255, 0.88)",
      lineWidthMin = 0.45,
      lineWidthMax = 1.05,
      tangentialBias = 0.28
    } = opts;

    ctx.save();
    ctx.lineCap = "round";
    ctx.globalCompositeOperation = "source-over";

    // Crisp, individual fine feathery hairs (no foggy additive bloom)
    const total = points.length;
    const hairCount = Math.floor(total * density * 1.35);
    for (let k = 0; k < hairCount; k++) {
      const idx = Math.floor(rand() * total);
      const p = points[idx];
      const len = (minLen + Math.pow(rand(), 0.72) * (maxLen - minLen)) * (0.6 + 0.52 * (p.weight ?? 1));
      const tx = -p.ny;
      const ty = p.nx;
      const spread = (rand() - 0.5) * 1.15 + tangentialBias * (p.side || 0);
      const dx = p.nx + tx * spread;
      const dy = p.ny + ty * spread;
      const inv = 1 / (Math.hypot(dx, dy) || 1);
      const ux = dx * inv;
      const uy = dy * inv;

      const rootInset = 2 + rand() * 7;
      const sx = p.x - ux * rootInset;
      const sy = p.y - uy * rootInset;
      const ex = p.x + ux * len;
      const ey = p.y + uy * len;
      const bend = (rand() - 0.5) * len * 0.44;
      const cx = (sx + ex) * 0.5 - uy * bend;
      const cy = (sy + ey) * 0.5 + ux * bend;

      const grad = ctx.createLinearGradient(sx, sy, ex, ey);
      grad.addColorStop(0, rootColor);
      grad.addColorStop(0.55, opts.midColor || "rgba(246, 232, 255, 0.68)");
      grad.addColorStop(1, tipColor);

      ctx.strokeStyle = grad;
      ctx.lineWidth = lineWidthMin + rand() * (lineWidthMax - lineWidthMin);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
    }

    ctx.restore();
  }

  /**
   * Generates a lush, painterly Stargazer Lily petal texture with:
   * - Lime-green throat star fading into rich magenta-pink & deep crimson folds
   * - Longitudinal botanical veins
   * - Clustered burgundy papillae spots
   * - Thousands of luminous translucent white-lavender cilia hairs
   */
  function createPetalTexture(variantIndex) {
    const W = 640;
    const H = 960;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const rand = createRng(104729 + variantIndex * 7919);

    const isInner = variantIndex % 2 === 0;
    const ruffleSeed = variantIndex * 2.13 + 0.7;
    const baseY = H - 62;
    const tipY = 72;
    const petalLen = baseY - tipY;
    const maxHalfW = isInner ? 210 : 186;
    const centerX = W * 0.5;

    // Slight organic S-curve spine offset
    const spineSkew = (variantIndex - 1.5) * 8.0;
    function spineX(v) {
      return centerX + Math.sin(v * Math.PI * 1.25) * spineSkew;
    }

    const steps = 120;
    const leftPts = [];
    const rightPts = [];
    for (let i = 0; i <= steps; i++) {
      const v = i / steps;
      const y = baseY - v * petalLen;
      const cx = spineX(v);
      const hw = petalHalfWidth(v, maxHalfW, ruffleSeed, isInner);
      leftPts.push({ x: cx - hw, y, v });
      rightPts.push({ x: cx + hw, y, v });
    }

    function buildPetalPath() {
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let i = 1; i < leftPts.length; i++) {
        ctx.lineTo(leftPts[i].x, leftPts[i].y);
      }
      // Pointed organic tip
      const tipX = spineX(1) + spineSkew * 0.08;
      ctx.quadraticCurveTo(tipX, tipY - 8, rightPts[rightPts.length - 1].x, rightPts[rightPts.length - 1].y);
      for (let i = rightPts.length - 2; i >= 0; i--) {
        ctx.lineTo(rightPts[i].x, rightPts[i].y);
      }
      ctx.closePath();
    }

    // --- 1. Base Petal Fill & Gradient ---
    ctx.save();
    buildPetalPath();
    ctx.clip();

    // Deep velvet crimson base with luminous rose-magenta highlights
    const mainGrad = ctx.createLinearGradient(0, baseY, 0, tipY);
    mainGrad.addColorStop(0.0, "#7ab314");
    mainGrad.addColorStop(0.12, "#c82756");
    mainGrad.addColorStop(0.32, "#f01163");
    mainGrad.addColorStop(0.62, "#db0851");
    mainGrad.addColorStop(0.88, "#fa2675");
    mainGrad.addColorStop(1.0, "#ff5c9d");
    ctx.fillStyle = mainGrad;
    ctx.fillRect(0, 0, W, H);

    // Sculpted side-to-side velvet folds & sunlit midrib highlight
    const lateralGrad = ctx.createLinearGradient(centerX - maxHalfW, 0, centerX + maxHalfW, 0);
    lateralGrad.addColorStop(0.0, "rgba(42, 0, 14, 0.68)");
    lateralGrad.addColorStop(0.16, "rgba(255, 72, 142, 0.16)");
    lateralGrad.addColorStop(0.36, "rgba(110, 4, 38, 0.14)");
    lateralGrad.addColorStop(0.48, "rgba(255, 145, 195, 0.28)");
    lateralGrad.addColorStop(0.56, "rgba(62, 2, 22, 0.24)");
    lateralGrad.addColorStop(0.82, "rgba(255, 68, 138, 0.20)");
    lateralGrad.addColorStop(1.0, "rgba(42, 0, 14, 0.68)");
    ctx.fillStyle = lateralGrad;
    ctx.fillRect(0, 0, W, H);

    // --- 2. Sharp Feathered Chartreuse-Gold Nectar Guide Flame ---
    const throatGrad = ctx.createRadialGradient(
      spineX(0.05),
      baseY - 14,
      10,
      spineX(0.18),
      baseY - petalLen * 0.25,
      petalLen * 0.44
    );
    throatGrad.addColorStop(0.0, "rgba(186, 245, 36, 0.98)");
    throatGrad.addColorStop(0.28, "rgba(236, 232, 54, 0.92)");
    throatGrad.addColorStop(0.58, "rgba(245, 165, 62, 0.42)");
    throatGrad.addColorStop(1.0, "rgba(235, 20, 95, 0.0)");

    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const v = (i / 48) * 0.54;
      const y = baseY - v * petalLen;
      const taper = 1 - smoothstep(0.0, 0.54, v);
      const w = taper * maxHalfW * 0.36 + 7 + Math.sin(v * 35) * 4 * taper;
      if (i === 0) ctx.moveTo(spineX(v) - w, y);
      else ctx.lineTo(spineX(v) - w, y);
    }
    for (let i = 48; i >= 0; i--) {
      const v = (i / 48) * 0.54;
      const y = baseY - v * petalLen;
      const taper = 1 - smoothstep(0.0, 0.54, v);
      const w = taper * maxHalfW * 0.36 + 7 + Math.sin(v * 35 + 1.2) * 4 * taper;
      ctx.lineTo(spineX(v) + w, y);
    }
    ctx.closePath();
    ctx.fillStyle = throatGrad;
    ctx.fill();

    // Sculpted central midrib ridge
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const v = i / 60;
        const y = baseY - v * petalLen;
        const x = spineX(v);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle =
        pass === 0 ? "rgba(182, 245, 42, 0.55)" : "rgba(255, 195, 225, 0.42)";
      ctx.lineWidth = pass === 0 ? 13 : 3.5;
      ctx.stroke();
    }

    // --- 3. Deep Tactile Botanical Veins & Crinkled Grooves ---
    const veinCount = 24;
    for (let k = -veinCount; k <= veinCount; k++) {
      if (k === 0) continue;
      const frac = k / veinCount;
      const isHighlight = (Math.abs(k) + variantIndex) % 2 === 0;
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const v = i / 60;
        const y = baseY - v * petalLen;
        const hw = petalHalfWidth(v, maxHalfW, ruffleSeed, isInner);
        const ripple = Math.sin(v * 24 + k * 0.9) * 4.2 * v;
        const x = spineX(v) + frac * hw * 0.94 + ripple;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = isHighlight
        ? `rgba(255, 140, 195, ${0.18 + (1 - Math.abs(frac)) * 0.16})`
        : `rgba(68, 1, 20, ${0.32 + Math.abs(frac) * 0.22})`;
      ctx.lineWidth = isHighlight ? 1.8 : 2.8;
      ctx.stroke();
    }

    // --- 4. Sharp Clustered Burgundy / Maroon Papillae Spots ---
    const spotCount = 225;
    for (let s = 0; s < spotCount; s++) {
      const v = 0.05 + Math.pow(rand(), 1.18) * 0.72;
      const y = baseY - v * petalLen;
      const hw = petalHalfWidth(v, maxHalfW, ruffleSeed, isInner);
      const uSigned = (rand() * 2 - 1) * 0.82;
      if (v > 0.70 && rand() > 0.42) continue;
      const x = spineX(v) + uSigned * hw;

      const rx = 1.6 + rand() * 3.5;
      const ry = rx * (1.25 + rand() * 0.9);
      const rot = uSigned * 0.25 + (rand() - 0.5) * 0.45;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);

      ctx.fillStyle = "rgba(255, 115, 175, 0.24)";
      ctx.beginPath();
      ctx.ellipse(0.9, 1.1, rx * 1.22, ry * 1.18, 0, 0, Math.PI * 2);
      ctx.fill();

      const darkTone = rand() > 0.35 ? "#2e000c" : "#4d0217";
      ctx.fillStyle = darkTone;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();

      if (rand() > 0.85) {
        ctx.fillStyle = "rgba(255, 225, 240, 0.65)";
        ctx.beginPath();
        ctx.arc(-rx * 0.25, -ry * 0.25, Math.max(0.8, rx * 0.22), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // --- 5. Bright Luminous Backlit Border Inside Margin ---
    buildPetalPath();
    ctx.strokeStyle = "rgba(255, 145, 210, 0.50)";
    ctx.lineWidth = 17.0;
    ctx.stroke();

    buildPetalPath();
    ctx.strokeStyle = "rgba(255, 215, 246, 0.84)";
    ctx.lineWidth = 8.5;
    ctx.stroke();

    buildPetalPath();
    ctx.strokeStyle = "rgba(255, 248, 255, 0.98)";
    ctx.lineWidth = 3.8;
    ctx.stroke();

    // Surface fuzzy hairs (scattered over inner petal surface & midrib)
    const surfacePts = [];
    for (let i = 0; i < 190; i++) {
      const v = 0.06 + rand() * 0.86;
      const y = baseY - v * petalLen;
      const hw = petalHalfWidth(v, maxHalfW, ruffleSeed, isInner);
      const side = rand() > 0.5 ? 1 : -1;
      const frac = side * (0.14 + rand() * 0.78);
      const x = spineX(v) + frac * hw;
      surfacePts.push({
        x,
        y,
        nx: side * 0.65,
        ny: -0.75,
        side,
        weight: 0.65
      });
    }
    drawCiliaAlongContour(ctx, surfacePts, rand, {
      density: 0.85,
      minLen: 9,
      maxLen: 24,
      rootColor: "rgba(255, 242, 255, 0.48)",
      lineWidthMin: 0.5,
      lineWidthMax: 1.0,
      tangentialBias: 0.12
    });

    ctx.restore();

    // --- 6. Crisp Radiating White/Lilac Rim Cilia Hairs ---
    const contourPts = [];
    for (let i = 2; i < leftPts.length - 1; i++) {
      const prev = leftPts[i - 1];
      const curr = leftPts[i];
      const next = leftPts[i + 1];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = ty / len;
      const ny = -tx / len;
      contourPts.push({
        x: curr.x,
        y: curr.y,
        nx,
        ny,
        side: -1,
        weight: 0.72 + 0.52 * Math.sin(curr.v * Math.PI)
      });
    }
    for (let i = 2; i < rightPts.length - 1; i++) {
      const prev = rightPts[i - 1];
      const curr = rightPts[i];
      const next = rightPts[i + 1];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;
      contourPts.push({
        x: curr.x,
        y: curr.y,
        nx,
        ny,
        side: 1,
        weight: 0.72 + 0.52 * Math.sin(curr.v * Math.PI)
      });
    }

    drawCiliaAlongContour(ctx, contourPts, rand, {
      density: 3.9,
      minLen: 18,
      maxLen: 64,
      rootColor: "rgba(255, 254, 255, 1.0)",
      midColor: "rgba(246, 230, 255, 0.80)",
      lineWidthMin: 0.7,
      lineWidthMax: 1.65,
      tangentialBias: 0.28
    });

    return canvas;
  }

  /**
   * Generates a ribbed emerald-green lily leaf texture with glowing edge cilia.
   */
  function createLeafTexture(variantIndex) {
    const W = 256;
    const H = 512;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const rand = createRng(41111 + variantIndex * 3571);

    const baseY = H - 30;
    const tipY = 36;
    const len = baseY - tipY;
    const maxHalfW = 74 + (variantIndex % 2) * 12;
    const cx = W * 0.5;

    const leftPts = [];
    const rightPts = [];
    const steps = 80;
    for (let i = 0; i <= steps; i++) {
      const v = i / steps;
      const y = baseY - v * len;
      const skew = Math.sin(v * Math.PI) * (variantIndex - 0.5) * 8;
      const hw = maxHalfW * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.62)), 0.78) * (1 - smoothstep(0.75, 1, v) * 0.9);
      leftPts.push({ x: cx + skew - hw, y, v });
      rightPts.push({ x: cx + skew + hw, y, v });
    }

    function buildLeafPath() {
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
      ctx.lineTo(cx, tipY - 4);
      for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
      ctx.closePath();
    }

    ctx.save();
    buildLeafPath();
    ctx.clip();

    const grad = ctx.createLinearGradient(0, baseY, 0, tipY);
    grad.addColorStop(0.0, "#0b4f15");
    grad.addColorStop(0.35, "#198026");
    grad.addColorStop(0.75, "#2ea832");
    grad.addColorStop(1.0, "#63d93f");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const sideGrad = ctx.createLinearGradient(cx - maxHalfW, 0, cx + maxHalfW, 0);
    sideGrad.addColorStop(0.0, "rgba(4, 28, 8, 0.55)");
    sideGrad.addColorStop(0.35, "rgba(110, 235, 85, 0.18)");
    sideGrad.addColorStop(0.5, "rgba(180, 250, 95, 0.25)");
    sideGrad.addColorStop(0.65, "rgba(10, 60, 16, 0.25)");
    sideGrad.addColorStop(1.0, "rgba(4, 24, 8, 0.6)");
    ctx.fillStyle = sideGrad;
    ctx.fillRect(0, 0, W, H);

    // Parallel arching leaf veins
    for (let k = -8; k <= 8; k++) {
      const frac = k / 8;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const v = i / 40;
        const y = baseY - v * len;
        const skew = Math.sin(v * Math.PI) * (variantIndex - 0.5) * 8;
        const hw = maxHalfW * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.62)), 0.78) * (1 - smoothstep(0.75, 1, v) * 0.9);
        const x = cx + skew + frac * hw * 0.92;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = k === 0 ? "rgba(170, 245, 95, 0.55)" : "rgba(120, 235, 85, 0.18)";
      ctx.lineWidth = k === 0 ? 3.2 : 1.4;
      ctx.stroke();
    }

    buildLeafPath();
    ctx.strokeStyle = "rgba(165, 245, 130, 0.35)";
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.restore();

    // Glowing leaf edge hairs
    const contour = [];
    for (let i = 2; i < leftPts.length - 1; i++) {
      const p0 = leftPts[i - 1];
      const p1 = leftPts[i];
      const p2 = leftPts[i + 1];
      const tx = p2.x - p0.x;
      const ty = p2.y - p0.y;
      const l = Math.hypot(tx, ty) || 1;
      contour.push({ x: p1.x, y: p1.y, nx: ty / l, ny: -tx / l, side: -1, weight: 0.7 });
    }
    for (let i = 2; i < rightPts.length - 1; i++) {
      const p0 = rightPts[i - 1];
      const p1 = rightPts[i];
      const p2 = rightPts[i + 1];
      const tx = p2.x - p0.x;
      const ty = p2.y - p0.y;
      const l = Math.hypot(tx, ty) || 1;
      contour.push({ x: p1.x, y: p1.y, nx: -ty / l, ny: tx / l, side: 1, weight: 0.7 });
    }
    drawCiliaAlongContour(ctx, contour, rand, {
      density: 1.4,
      minLen: 10,
      maxLen: 30,
      haloColor: "rgba(210, 255, 215, 0.14)",
      rootColor: "rgba(240, 255, 240, 0.75)",
      haloWidth: 2.6,
      lineWidthMin: 0.5,
      lineWidthMax: 1.15,
      tangentialBias: 0.35
    });

    return canvas;
  }

  /**
   * Generates the upright ribbed emerald-chartreuse top lily bud.
   */
  function createTopBudTexture() {
    const W = 256;
    const H = 512;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const rand = createRng(88817);

    const baseY = H - 45;
    const tipY = 55;
    const len = baseY - tipY;
    const cx = W * 0.5;
    const maxHalfW = 72;

    const leftPts = [];
    const rightPts = [];
    for (let i = 0; i <= 70; i++) {
      const v = i / 70;
      const y = baseY - v * len;
      const hw = maxHalfW * Math.sin(Math.PI * Math.pow(v, 0.6)) * (1 - 0.18 * v);
      leftPts.push({ x: cx - hw, y, v });
      rightPts.push({ x: cx + hw, y, v });
    }

    function buildPath() {
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
      ctx.lineTo(cx, tipY - 6);
      for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
      ctx.closePath();
    }

    ctx.save();
    buildPath();
    ctx.clip();

    const g = ctx.createLinearGradient(0, baseY, 0, tipY);
    g.addColorStop(0.0, "#1c6b1c");
    g.addColorStop(0.45, "#60c42b");
    g.addColorStop(0.85, "#a3e63e");
    g.addColorStop(1.0, "#7fd435");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // 3D cylindrical ribs on the closed bud
    for (let r = -4; r <= 4; r++) {
      const f = r / 4;
      ctx.beginPath();
      for (let i = 0; i <= 40; i++) {
        const v = i / 40;
        const y = baseY - v * len;
        const hw = maxHalfW * Math.sin(Math.PI * Math.pow(v, 0.6)) * (1 - 0.18 * v);
        const x = cx + f * hw * 0.88;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = r % 2 === 0 ? "rgba(18, 72, 16, 0.58)" : "rgba(195, 250, 95, 0.45)";
      ctx.lineWidth = r % 2 === 0 ? 4.5 : 3.2;
      ctx.stroke();
    }

    ctx.restore();

    const contour = [];
    for (let i = 2; i < leftPts.length - 1; i++) {
      const p0 = leftPts[i - 1], p1 = leftPts[i], p2 = leftPts[i + 1];
      const tx = p2.x - p0.x, ty = p2.y - p0.y, l = Math.hypot(tx, ty) || 1;
      contour.push({ x: p1.x, y: p1.y, nx: ty / l, ny: -tx / l, side: -1, weight: 0.9 });
    }
    for (let i = 2; i < rightPts.length - 1; i++) {
      const p0 = rightPts[i - 1], p1 = rightPts[i], p2 = rightPts[i + 1];
      const tx = p2.x - p0.x, ty = p2.y - p0.y, l = Math.hypot(tx, ty) || 1;
      contour.push({ x: p1.x, y: p1.y, nx: -ty / l, ny: tx / l, side: 1, weight: 0.9 });
    }
    drawCiliaAlongContour(ctx, contour, rand, {
      density: 2.1,
      minLen: 14,
      maxLen: 38,
      haloColor: "rgba(220, 255, 210, 0.16)",
      rootColor: "rgba(248, 255, 240, 0.85)",
      haloWidth: 2.8,
      lineWidthMin: 0.55,
      lineWidthMax: 1.25,
      tangentialBias: 0.2
    });

    return canvas;
  }

  /**
   * Generates a sepal/petal texture for the bottom-right drooping chartreuse-rose bud.
   */
  function createNoddingBudPetalTexture(variantIndex) {
    const W = 256;
    const H = 512;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const rand = createRng(55213 + variantIndex * 1993);

    const baseY = H - 36;
    const tipY = 52;
    const len = baseY - tipY;
    const cx = W * 0.5;
    const maxHalfW = 72;

    const leftPts = [];
    const rightPts = [];
    for (let i = 0; i <= 70; i++) {
      const v = i / 70;
      const y = baseY - v * len;
      const hw = maxHalfW * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.72) * (1 - smoothstep(0.75, 1, v) * 0.85);
      leftPts.push({ x: cx - hw, y, v });
      rightPts.push({ x: cx + hw, y, v });
    }

    function buildPath() {
      ctx.beginPath();
      ctx.moveTo(leftPts[0].x, leftPts[0].y);
      for (let i = 1; i < leftPts.length; i++) ctx.lineTo(leftPts[i].x, leftPts[i].y);
      ctx.lineTo(cx, tipY - 5);
      for (let i = rightPts.length - 1; i >= 0; i--) ctx.lineTo(rightPts[i].x, rightPts[i].y);
      ctx.closePath();
    }

    ctx.save();
    buildPath();
    ctx.clip();

    const g = ctx.createLinearGradient(0, baseY, 0, tipY);
    g.addColorStop(0.0, "#a86b7a");
    g.addColorStop(0.28, "#c29285");
    g.addColorStop(0.62, "#b3c952");
    g.addColorStop(1.0, "#cbe354");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Subtle dusty rose center flush & dark ribs
    const roseFlush = ctx.createRadialGradient(cx, baseY - len * 0.25, 10, cx, baseY - len * 0.35, maxHalfW * 1.4);
    roseFlush.addColorStop(0, "rgba(182, 72, 108, 0.55)");
    roseFlush.addColorStop(1, "rgba(182, 72, 108, 0)");
    ctx.fillStyle = roseFlush;
    ctx.fillRect(0, 0, W, H);

    for (let k = -5; k <= 5; k++) {
      const f = k / 5;
      ctx.beginPath();
      for (let i = 0; i <= 35; i++) {
        const v = i / 35;
        const y = baseY - v * len;
        const hw = maxHalfW * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.72) * (1 - smoothstep(0.75, 1, v) * 0.85);
        const x = cx + f * hw * 0.88;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = k % 2 === 0 ? "rgba(70, 82, 22, 0.35)" : "rgba(235, 245, 155, 0.3)";
      ctx.lineWidth = 2.0;
      ctx.stroke();
    }

    ctx.restore();

    const contour = [];
    for (let i = 2; i < leftPts.length - 1; i++) {
      const p0 = leftPts[i - 1], p1 = leftPts[i], p2 = leftPts[i + 1];
      const tx = p2.x - p0.x, ty = p2.y - p0.y, l = Math.hypot(tx, ty) || 1;
      contour.push({ x: p1.x, y: p1.y, nx: ty / l, ny: -tx / l, side: -1, weight: 0.75 });
    }
    for (let i = 2; i < rightPts.length - 1; i++) {
      const p0 = rightPts[i - 1], p1 = rightPts[i], p2 = rightPts[i + 1];
      const tx = p2.x - p0.x, ty = p2.y - p0.y, l = Math.hypot(tx, ty) || 1;
      contour.push({ x: p1.x, y: p1.y, nx: -ty / l, ny: tx / l, side: 1, weight: 0.75 });
    }
    drawCiliaAlongContour(ctx, contour, rand, {
      density: 1.65,
      minLen: 12,
      maxLen: 34,
      haloColor: "rgba(230, 225, 240, 0.15)",
      rootColor: "rgba(250, 245, 255, 0.78)",
      haloWidth: 2.5,
      lineWidthMin: 0.5,
      lineWidthMax: 1.15,
      tangentialBias: 0.25
    });

    return canvas;
  }

  /**
   * Generates a cylindrical green stem/filament texture with subtle fuzzy cilia along its outer margin.
   */
  function createStemTexture(isFilament) {
    const W = 128;
    const H = 512;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const rand = createRng(isFilament ? 33107 : 22991);

    // Core cylinder occupies u = 0.28..0.72 so outer quarters hold soft cilia hairs
    const coreLeft = W * 0.3;
    const coreRight = W * 0.7;
    const coreW = coreRight - coreLeft;

    const grad = ctx.createLinearGradient(coreLeft, 0, coreRight, 0);
    if (isFilament) {
      grad.addColorStop(0.0, "#4e8f14");
      grad.addColorStop(0.35, "#a6eb34");
      grad.addColorStop(0.65, "#d8f752");
      grad.addColorStop(1.0, "#3b750d");
    } else {
      grad.addColorStop(0.0, "#0b4212");
      grad.addColorStop(0.32, "#248f29");
      grad.addColorStop(0.55, "#59cf3c");
      grad.addColorStop(1.0, "#09360e");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(coreLeft, 0, coreW, H);

    // Subtle longitudinal fibers
    for (let i = 0; i < 14; i++) {
      const x = coreLeft + (i / 13) * coreW;
      ctx.strokeStyle = i % 2 === 0 ? "rgba(180, 255, 110, 0.18)" : "rgba(5, 35, 8, 0.25)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    if (!isFilament) {
      const pts = [];
      for (let y = 12; y < H - 12; y += 6) {
        pts.push({ x: coreLeft + 1, y, nx: -1, ny: -0.25, side: -1, weight: 0.65 });
        pts.push({ x: coreRight - 1, y, nx: 1, ny: -0.25, side: 1, weight: 0.65 });
      }
      drawCiliaAlongContour(ctx, pts, rand, {
        density: 1.1,
        minLen: 8,
        maxLen: 26,
        haloColor: "rgba(215, 255, 215, 0.14)",
        rootColor: "rgba(238, 255, 232, 0.7)",
        haloWidth: 2.2,
        lineWidthMin: 0.5,
        lineWidthMax: 1.0,
        tangentialBias: 0.35
      });
    }

    return canvas;
  }

  /**
   * Generates a velvety stippled orange-amber pollen anther pod texture.
   */
  function createAntherTexture() {
    const W = 128;
    const H = 192;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const rand = createRng(99371);

    const cx = W * 0.5;
    const cy = H * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, 34, 68, 0, 0, Math.PI * 2);
    ctx.clip();

    const g = ctx.createRadialGradient(cx - 8, cy - 12, 6, cx, cy, 70);
    g.addColorStop(0.0, "#ffba26");
    g.addColorStop(0.45, "#eb7400");
    g.addColorStop(0.85, "#b34200");
    g.addColorStop(1.0, "#752200");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Center groove
    ctx.strokeStyle = "rgba(95, 24, 0, 0.55)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 58);
    ctx.quadraticCurveTo(cx + 5, cy, cx, cy + 58);
    ctx.stroke();

    ctx.restore();

    // Velvety pollen grains clustered all over & protruding slightly at rim
    for (let i = 0; i < 420; i++) {
      const a = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 0.55);
      const px = cx + Math.cos(a) * r * 38;
      const py = cy + Math.sin(a) * r * 72;
      const rad = 1.4 + rand() * 3.0;
      const tone = rand();
      ctx.fillStyle =
        tone > 0.65
          ? "rgba(255, 206, 68, 0.92)"
          : tone > 0.25
          ? "rgba(242, 128, 8, 0.94)"
          : "rgba(176, 64, 0, 0.9)";
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    return canvas;
  }

  /**
   * Generates a 3-lobed bright emerald stigma cap texture.
   */
  function createStigmaTexture() {
    const W = 96;
    const H = 96;
    const canvas = makeCanvas(W, H);
    const ctx = canvas.getContext("2d");
    const cx = W * 0.5;
    const cy = H * 0.5;

    for (let i = 0; i < 3; i++) {
      const ang = (i * Math.PI * 2) / 3 - Math.PI / 2;
      const lx = cx + Math.cos(ang) * 14;
      const ly = cy + Math.sin(ang) * 14;
      const g = ctx.createRadialGradient(lx - 4, ly - 4, 2, lx, ly, 22);
      g.addColorStop(0.0, "#7aff52");
      g.addColorStop(0.55, "#1db82e");
      g.addColorStop(1.0, "rgba(12, 80, 20, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(lx, ly, 22, 0, Math.PI * 2);
      ctx.fill();
    }
    return canvas;
  }

  /**
   * Generates a soft radial glow mote for floating pollen / light particles.
   */
  function createMoteTexture() {
    const S = 64;
    const canvas = makeCanvas(S, S);
    const ctx = canvas.getContext("2d");
    const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0.0, "rgba(255, 250, 235, 1.0)");
    g.addColorStop(0.25, "rgba(255, 215, 165, 0.65)");
    g.addColorStop(0.6, "rgba(235, 175, 255, 0.18)");
    g.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, S, S);
    return canvas;
  }

  global.BotanicalTextures = {
    createAll: function () {
      return {
        petals: [
          createPetalTexture(0),
          createPetalTexture(1),
          createPetalTexture(2),
          createPetalTexture(3)
        ],
        leaves: [createLeafTexture(0), createLeafTexture(1)],
        topBud: createTopBudTexture(),
        noddingBudPetals: [createNoddingBudPetalTexture(0), createNoddingBudPetalTexture(1)],
        stem: createStemTexture(false),
        filament: createStemTexture(true),
        anther: createAntherTexture(),
        stigma: createStigmaTexture(),
        mote: createMoteTexture()
      };
    }
  };
})(window);
