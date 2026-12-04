(function () {
  "use strict";

  const canvas = document.getElementById("scene");
  const hud = document.getElementById("hud");
  const showHudBtn = document.getElementById("showHudBtn");
  const replayBloomBtn = document.getElementById("replayBloomBtn");
  const bloomSlider = document.getElementById("bloomSlider");
  const windSlider = document.getElementById("windSlider");
  const toggleHudBtn = document.getElementById("toggleHudBtn");

  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: true,
    powerPreference: "high-performance"
  });

  if (!gl) {
    document.body.innerHTML =
      '<div style="color:#fff;padding:32px;font-family:sans-serif;text-align:center;">WebGL2 is required to view this animated bouquet.</div>';
    return;
  }

  // ---------- Math Helpers ----------
  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function easeOutCubic(t) {
    const u = 1 - clamp(t, 0, 1);
    return 1 - u * u * u;
  }

  function v3(x, y, z) {
    return [x, y, z];
  }

  function v3Add(a, b) {
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  }

  function v3Sub(a, b) {
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  }

  function v3Scale(a, s) {
    return [a[0] * s, a[1] * s, a[2] * s];
  }

  function v3Cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function v3Norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  }

  function mat4Identity() {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1 / Math.tan(fovRad * 0.5);
    const nf = 1 / (near - far);
    const m = new Float32Array(16);
    m[0] = f / aspect;
    m[5] = f;
    m[10] = (far + near) * nf;
    m[11] = -1;
    m[14] = 2 * far * near * nf;
    return m;
  }

  function mat4Multiply(a, b) {
    const out = new Float32Array(16);
    for (let col = 0; col < 4; col++) {
      const b0 = b[col * 4];
      const b1 = b[col * 4 + 1];
      const b2 = b[col * 4 + 2];
      const b3 = b[col * 4 + 3];
      out[col * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
      out[col * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
      out[col * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[col * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  /**
   * Builds a 4x4 matrix placing an object at `pos` with its local +Z pointing along `forward`,
   * local +Y aligned closely to `upHint` (or rotated by `roll`).
   */
  function mat4FromBasis(pos, forward, upHint, roll) {
    const z = v3Norm(forward);
    let x = v3Cross(upHint, z);
    if (Math.hypot(x[0], x[1], x[2]) < 1e-4) {
      x = v3Cross([1, 0, 0], z);
    }
    x = v3Norm(x);
    let y = v3Cross(z, x);

    if (roll) {
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      const rx = v3Add(v3Scale(x, c), v3Scale(y, s));
      const ry = v3Add(v3Scale(y, c), v3Scale(x, -s));
      x = rx;
      y = ry;
    }

    const m = new Float32Array(16);
    m[0] = x[0];
    m[1] = x[1];
    m[2] = x[2];
    m[4] = y[0];
    m[5] = y[1];
    m[6] = y[2];
    m[8] = z[0];
    m[9] = z[1];
    m[10] = z[2];
    m[12] = pos[0];
    m[13] = pos[1];
    m[14] = pos[2];
    m[15] = 1;
    return m;
  }

  function evalCubicBezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;
    const a = uu * u;
    const b = 3 * uu * t;
    const c = 3 * u * tt;
    const d = tt * t;
    return [
      a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0],
      a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1],
      a * p0[2] + b * p1[2] + c * p2[2] + d * p3[2]
    ];
  }

  function evalCubicBezierTangent(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const a = 3 * u * u;
    const b = 6 * u * t;
    const c = 3 * t * t;
    return [
      a * (p1[0] - p0[0]) + b * (p2[0] - p1[0]) + c * (p3[0] - p2[0]),
      a * (p1[1] - p0[1]) + b * (p2[1] - p1[1]) + c * (p3[1] - p2[1]),
      a * (p1[2] - p0[2]) + b * (p2[2] - p1[2]) + c * (p3[2] - p2[2])
    ];
  }

  // ---------- Shaders ----------
  const PETAL_VS = `#version 300 es
    precision highp float;

    layout(location = 0) in vec2 aUV;

    uniform mat4 uViewProj;
    uniform mat4 uModel;
    uniform float uTime;
    uniform float uBloom;
    uniform vec2 uWind;
    uniform float uLength;
    uniform float uWidth;
    uniform float uAzimuth;
    uniform float uBasePitch;
    uniform float uOpenPitch;
    uniform float uCurl;
    uniform float uTwist;
    uniform float uCup;
    uniform float uRuffle;
    uniform float uPhase;

    out vec2 vUV;
    out float vShade;
    out float vSheen;

    void main() {
      vUV = aUV;
      float u = aUV.x;
      float v = aUV.y;
      float su = (u - 0.5) * 2.0; // [-1, 1]

      // Offset v slightly so texture base padding (v_tex ~ 0.06) attaches cleanly at origin
      float span = max(0.0, v - 0.055);
      float t = clamp(span / 0.945, 0.0, 1.0);

      // Petal unfolds from tight bud pitch to full open pitch
      float pitch = mix(uBasePitch, uOpenPitch, uBloom);

      // Travelling wind flutter along petal length + edge ruffle
      float windMag = length(uWind);
      float flutter = sin(t * 6.2 - uTime * 2.4 + uPhase) * (0.020 + 0.045 * windMag) * t * t;
      float latFlutter = cos(t * 4.7 - uTime * 1.9 + uPhase * 1.3) * uWind.x * 0.048 * t;
      float edgeWave = sin(t * 16.0 + uPhase * 2.0 + su * 1.6) * uRuffle * (0.35 + 0.65 * uBloom) * smoothstep(0.14, 0.86, t);
      // Subtle 3D fluted ridge along mid-petal folds
      float flute = cos(su * 3.14159 * 2.0) * 0.008 * sin(3.14159 * t) * uBloom;

      // Integrate curved spine smoothly over 6 arc steps so petal unfolds and curls organically
      float curlAmt = mix(uCurl * 0.15 - 0.24, uCurl, uBloom);
      float stepLen = uLength / 6.0;
      float rOut = 0.0;
      float zFwd = 0.0;
      float endAngle = pitch;

      for (int k = 1; k <= 6; k++) {
        float tk = float(k) / 6.0;
        float prevTk = float(k - 1) / 6.0;
        if (t <= prevTk) break;
        float frac = clamp((t - prevTk) * 6.0, 0.0, 1.0);
        float tm = mix(prevTk, tk, 0.5 * frac);
        float ang = pitch + curlAmt * tm * tm + flutter * tm;
        rOut += stepLen * frac * sin(ang);
        zFwd += stepLen * frac * cos(ang);
        endAngle = ang;
      }

      // Crosswise petal cup (hollow inward in bud, gently convex/reflexed when open)
      float cupProfile = mix(0.16, uCup, uBloom);
      float zCup = cupProfile * (su * su) * sin(3.14159 * pow(max(t, 0.0001), 0.72)) * uWidth;

      // Lateral coordinate with slight organic twist
      float twistAng = (uTwist * t + latFlutter) * (0.4 + 0.6 * uBloom);
      float xLat = su * uWidth * 0.5 * cos(twistAng);
      float zTwist = su * uWidth * 0.5 * sin(twistAng) + edgeWave * pow(abs(su), 1.4) + flute;

      // Local petal space before azimuth rotation around flower center Z
      vec3 pLocal = vec3(xLat, rOut, zFwd + zCup + zTwist);

      // Rotate around flower local Z by uAzimuth
      float ca = cos(uAzimuth);
      float sa = sin(uAzimuth);
      vec3 pFlower = vec3(
        pLocal.x * ca - pLocal.y * sa,
        pLocal.x * sa + pLocal.y * ca,
        pLocal.z
      );

      // Apply subtle global wind push on the petal tip
      vec4 worldPos = uModel * vec4(pFlower, 1.0);
      worldPos.xy += uWind * (0.05 * t * t);

      vShade = 0.88 + 0.14 * sin(endAngle) + 0.11 * (su * su);
      // Dynamic satin velvet shimmer across curved folds & ruffled margins
      float ridgeCatch = max(0.0, sin(endAngle + flutter * 3.0)) * (0.35 + 0.65 * (1.0 - abs(su) * 0.5));
      vSheen = 0.08 * pow(ridgeCatch, 2.2) * uBloom;
      gl_Position = uViewProj * worldPos;
    }
  `;

  const MESH_FS = `#version 300 es
    precision highp float;

    in vec2 vUV;
    in float vShade;
    in float vSheen;

    uniform sampler2D uTex;
    uniform float uPass; // 0.0 = opaque depth core, 1.0 = translucent hairs & rim
    uniform float uTint;

    out vec4 fragColor;

    void main() {
      vec4 c = texture(uTex, vUV);
      vec3 sheenTint = vec3(1.0, 0.72, 0.88) * vSheen;
      if (uPass < 0.5) {
        if (c.a < 0.96) discard;
        fragColor = vec4((c.rgb * vShade + sheenTint) * uTint, 1.0);
      } else {
        if (c.a < 0.01) discard;
        // Premultiplied output; scale rgb cleanly
        fragColor = vec4((c.rgb * mix(vShade, 1.0, 1.0 - c.a) + sheenTint * c.a) * uTint, c.a);
      }
    }
  `;

  const RIBBON_VS = `#version 300 es
    precision highp float;

    layout(location = 0) in vec3 aPos;
    layout(location = 1) in vec2 aUV;
    layout(location = 2) in float aShade;

    uniform mat4 uViewProj;

    out vec2 vUV;
    out float vShade;
    out float vSheen;

    void main() {
      vUV = aUV;
      vShade = aShade;
      vSheen = 0.0;
      gl_Position = uViewProj * vec4(aPos, 1.0);
    }
  `;

  function compileShader(type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(sh) || "Shader compile error");
    }
    return sh;
  }

  function createProgram(vsSrc, fsSrc) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(p) || "Program link error");
    }
    return p;
  }

  const petalProg = createProgram(PETAL_VS, MESH_FS);
  const ribbonProg = createProgram(RIBBON_VS, MESH_FS);

  const petalLoc = {
    uViewProj: gl.getUniformLocation(petalProg, "uViewProj"),
    uTime: gl.getUniformLocation(petalProg, "uTime"),
    uPass: gl.getUniformLocation(petalProg, "uPass"),
    uTex: gl.getUniformLocation(petalProg, "uTex"),
    uModel: gl.getUniformLocation(petalProg, "uModel"),
    uBloom: gl.getUniformLocation(petalProg, "uBloom"),
    uWind: gl.getUniformLocation(petalProg, "uWind"),
    uLength: gl.getUniformLocation(petalProg, "uLength"),
    uWidth: gl.getUniformLocation(petalProg, "uWidth"),
    uAzimuth: gl.getUniformLocation(petalProg, "uAzimuth"),
    uBasePitch: gl.getUniformLocation(petalProg, "uBasePitch"),
    uOpenPitch: gl.getUniformLocation(petalProg, "uOpenPitch"),
    uCurl: gl.getUniformLocation(petalProg, "uCurl"),
    uTwist: gl.getUniformLocation(petalProg, "uTwist"),
    uCup: gl.getUniformLocation(petalProg, "uCup"),
    uRuffle: gl.getUniformLocation(petalProg, "uRuffle"),
    uPhase: gl.getUniformLocation(petalProg, "uPhase"),
    uTint: gl.getUniformLocation(petalProg, "uTint")
  };

  const ribbonLoc = {
    uViewProj: gl.getUniformLocation(ribbonProg, "uViewProj"),
    uPass: gl.getUniformLocation(ribbonProg, "uPass"),
    uTex: gl.getUniformLocation(ribbonProg, "uTex"),
    uTint: gl.getUniformLocation(ribbonProg, "uTint")
  };

  // ---------- Upload Procedural Botanical Textures ----------
  function uploadCanvasTexture(cvs) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cvs);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  const rawTex = window.BotanicalTextures.createAll();
  const textures = {
    petals: rawTex.petals.map(uploadCanvasTexture),
    leaves: rawTex.leaves.map(uploadCanvasTexture),
    topBud: uploadCanvasTexture(rawTex.topBud),
    noddingBudPetals: rawTex.noddingBudPetals.map(uploadCanvasTexture),
    stem: uploadCanvasTexture(rawTex.stem),
    filament: uploadCanvasTexture(rawTex.filament),
    anther: uploadCanvasTexture(rawTex.anther),
    stigma: uploadCanvasTexture(rawTex.stigma)
  };

  // ---------- Static Subdivided Grid Mesh for Petals, Leaves, Buds & Sprites ----------
  function createGridGeometry(nu, nv) {
    const verts = [];
    const indices = [];
    for (let j = 0; j <= nv; j++) {
      const v = j / nv;
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        verts.push(u, v);
      }
    }
    const stride = nu + 1;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = j * stride + i;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);

    gl.bindVertexArray(null);
    return { vao, count: indices.length };
  }

  const gridMesh = createGridGeometry(12, 22);

  // Dynamic Ribbon Buffer for Stems, Pedicels, Stamens, Anthers & Stigmas
  const MAX_RIBBON_FLOATS = 32768;
  const ribbonData = new Float32Array(MAX_RIBBON_FLOATS);
  const ribbonVAO = gl.createVertexArray();
  const ribbonVBO = gl.createBuffer();
  gl.bindVertexArray(ribbonVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonData.byteLength, gl.DYNAMIC_DRAW);
  const RIBBON_STRIDE = 6 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, RIBBON_STRIDE, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, RIBBON_STRIDE, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, RIBBON_STRIDE, 20);
  gl.bindVertexArray(null);

  // ---------- Botanical Scene Specification (Zoomed Hero Bouquet Matching Reference) ----------
  const FLOWERS = [
    // 1. Top-Left Hero Lily (exact left-upward pose from reference)
    {
      id: "top-left",
      pedicelAttachT: 0.60,
      pedicelCtrl1: [-0.06, 0.22, -0.02],
      pedicelCtrl2: [-0.24, 0.32, 0.08],
      basePos: [-0.36, 0.36, 0.16],
      facing: [-0.46, 0.18, 0.87],
      upHint: [0.12, 1, 0],
      bloomStart: 0.06,
      bloomEnd: 0.88,
      swayScale: 1.0,
      phase: 0.4,
      petals: [
        // Top curved hooked petal pointing up-slightly-right
        { az: -0.24, len: 0.48, w: 0.27, baseP: 0.14, openP: 1.24, curl: 0.44, twist: 0.06, cup: -0.08, ruff: 0.042, tex: 0, phase: 0.1 },
        // Upper-right petal curving toward stem
        { az: -1.14, len: 0.45, w: 0.25, baseP: 0.16, openP: 1.28, curl: 0.36, twist: -0.08, cup: -0.07, ruff: 0.036, tex: 1, phase: 1.2 },
        // Lower-right sweeping petal pointing down-right
        { az: -2.26, len: 0.47, w: 0.25, baseP: 0.14, openP: 1.32, curl: 0.40, twist: 0.08, cup: -0.08, ruff: 0.04, tex: 2, phase: 2.3 },
        // Bottom-left petal
        { az: -3.20, len: 0.44, w: 0.24, baseP: 0.16, openP: 1.22, curl: 0.32, twist: -0.06, cup: -0.07, ruff: 0.035, tex: 3, phase: 3.1 },
        // Left foreshortened petal
        { az: 1.98, len: 0.42, w: 0.24, baseP: 0.15, openP: 1.18, curl: 0.36, twist: 0.07, cup: -0.08, ruff: 0.038, tex: 0, phase: 4.2 },
        // Upper-left petal
        { az: 0.86, len: 0.43, w: 0.24, baseP: 0.14, openP: 1.20, curl: 0.34, twist: -0.05, cup: -0.08, ruff: 0.036, tex: 1, phase: 5.0 }
      ],
      stamenBias: [-0.42, 0.12, 0.24],
      stamenLen: 0.33
    },
    // 2. Upper-Right Supporting Lily (tucked behind top bud & mid-right lily)
    {
      id: "top-right",
      pedicelAttachT: 0.64,
      pedicelCtrl1: [0.16, 0.30, -0.05],
      pedicelCtrl2: [0.30, 0.38, -0.02],
      basePos: [0.42, 0.42, 0.02],
      facing: [0.42, 0.20, 0.88],
      upHint: [-0.1, 1, 0],
      bloomStart: 0.12,
      bloomEnd: 0.94,
      swayScale: 0.96,
      phase: 1.1,
      petals: [
        { az: 0.20, len: 0.42, w: 0.24, baseP: 0.14, openP: 1.22, curl: 0.38, twist: -0.06, cup: -0.08, ruff: 0.038, tex: 2, phase: 0.3 },
        { az: -0.88, len: 0.41, w: 0.23, baseP: 0.16, openP: 1.26, curl: 0.34, twist: 0.07, cup: -0.07, ruff: 0.034, tex: 3, phase: 1.4 },
        { az: -1.96, len: 0.43, w: 0.24, baseP: 0.14, openP: 1.30, curl: 0.36, twist: -0.07, cup: -0.08, ruff: 0.038, tex: 0, phase: 2.2 },
        { az: -2.98, len: 0.40, w: 0.22, baseP: 0.16, openP: 1.22, curl: 0.30, twist: 0.05, cup: -0.07, ruff: 0.032, tex: 1, phase: 3.3 },
        { az: 2.24, len: 0.39, w: 0.22, baseP: 0.15, openP: 1.18, curl: 0.32, twist: -0.05, cup: -0.07, ruff: 0.034, tex: 2, phase: 4.1 },
        { az: 1.18, len: 0.40, w: 0.23, baseP: 0.14, openP: 1.20, curl: 0.34, twist: 0.06, cup: -0.08, ruff: 0.036, tex: 3, phase: 5.2 }
      ],
      stamenBias: [0.34, 0.12, 0.24],
      stamenLen: 0.29
    },
    // 3. Center-Heart Supporting Lily (tucked subtly behind hero gap)
    {
      id: "center-heart",
      pedicelAttachT: 0.50,
      pedicelCtrl1: [0.03, 0.08, -0.04],
      pedicelCtrl2: [-0.02, 0.12, -0.01],
      basePos: [-0.04, 0.12, 0.02],
      facing: [0.02, 0.06, 0.99],
      upHint: [0.04, 1, 0],
      bloomStart: 0.04,
      bloomEnd: 0.86,
      swayScale: 0.88,
      phase: 2.1,
      petals: [
        { az: 0.10, len: 0.41, w: 0.23, baseP: 0.14, openP: 1.26, curl: 0.40, twist: 0.05, cup: -0.08, ruff: 0.04, tex: 1, phase: 0.2 },
        { az: -0.95, len: 0.40, w: 0.22, baseP: 0.15, openP: 1.28, curl: 0.34, twist: -0.07, cup: -0.07, ruff: 0.035, tex: 0, phase: 1.1 },
        { az: -2.02, len: 0.41, w: 0.23, baseP: 0.14, openP: 1.30, curl: 0.36, twist: 0.06, cup: -0.08, ruff: 0.038, tex: 3, phase: 2.0 },
        { az: -3.05, len: 0.40, w: 0.22, baseP: 0.15, openP: 1.25, curl: 0.32, twist: -0.05, cup: -0.07, ruff: 0.036, tex: 2, phase: 2.9 },
        { az: 2.16, len: 0.39, w: 0.22, baseP: 0.16, openP: 1.22, curl: 0.34, twist: 0.06, cup: -0.07, ruff: 0.035, tex: 1, phase: 3.8 },
        { az: 1.12, len: 0.40, w: 0.22, baseP: 0.14, openP: 1.24, curl: 0.35, twist: -0.06, cup: -0.08, ruff: 0.037, tex: 2, phase: 4.9 }
      ],
      stamenBias: [0.06, -0.08, 0.26],
      stamenLen: 0.28
    },
    // 4. Far-Left Supporting Lily
    {
      id: "mid-left",
      pedicelAttachT: 0.40,
      pedicelCtrl1: [-0.14, -0.02, -0.04],
      pedicelCtrl2: [-0.36, -0.02, 0.02],
      basePos: [-0.52, -0.04, 0.08],
      facing: [-0.52, -0.03, 0.85],
      upHint: [0.06, 1, 0],
      bloomStart: 0.14,
      bloomEnd: 0.96,
      swayScale: 0.92,
      phase: 2.8,
      petals: [
        { az: -0.24, len: 0.41, w: 0.23, baseP: 0.14, openP: 1.24, curl: 0.38, twist: 0.07, cup: -0.08, ruff: 0.038, tex: 3, phase: 0.6 },
        { az: -1.28, len: 0.40, w: 0.22, baseP: 0.16, openP: 1.28, curl: 0.34, twist: -0.06, cup: -0.07, ruff: 0.035, tex: 2, phase: 1.5 },
        { az: -2.35, len: 0.42, w: 0.23, baseP: 0.14, openP: 1.32, curl: 0.36, twist: 0.07, cup: -0.08, ruff: 0.038, tex: 1, phase: 2.4 },
        { az: 2.86, len: 0.40, w: 0.22, baseP: 0.15, openP: 1.24, curl: 0.30, twist: -0.05, cup: -0.07, ruff: 0.035, tex: 0, phase: 3.4 },
        { az: 1.82, len: 0.39, w: 0.22, baseP: 0.15, openP: 1.20, curl: 0.35, twist: 0.06, cup: -0.08, ruff: 0.036, tex: 3, phase: 4.3 },
        { az: 0.80, len: 0.40, w: 0.22, baseP: 0.14, openP: 1.22, curl: 0.32, twist: -0.06, cup: -0.08, ruff: 0.036, tex: 0, phase: 5.1 }
      ],
      stamenBias: [-0.38, -0.04, 0.24],
      stamenLen: 0.28
    },
    // 5. Middle-Right Hero Lily (exact face-on-right star from reference)
    {
      id: "mid-right",
      pedicelAttachT: 0.42,
      pedicelCtrl1: [0.18, 0.02, 0.04],
      pedicelCtrl2: [0.30, 0.04, 0.16],
      basePos: [0.36, 0.05, 0.22],
      facing: [0.34, -0.03, 0.94],
      upHint: [-0.08, 1, 0],
      bloomStart: 0.0,
      bloomEnd: 0.80,
      swayScale: 0.92,
      phase: 1.7,
      petals: [
        // Tall upper petal curling right at tip
        { az: 0.22, len: 0.49, w: 0.27, baseP: 0.14, openP: 1.28, curl: 0.44, twist: 0.08, cup: -0.08, ruff: 0.044, tex: 2, phase: 0.5 },
        // Upper-right petal
        { az: -0.82, len: 0.46, w: 0.25, baseP: 0.15, openP: 1.30, curl: 0.36, twist: -0.07, cup: -0.07, ruff: 0.036, tex: 3, phase: 1.4 },
        // Lower-right petal
        { az: -1.92, len: 0.47, w: 0.26, baseP: 0.14, openP: 1.34, curl: 0.38, twist: 0.07, cup: -0.08, ruff: 0.038, tex: 0, phase: 2.5 },
        // Bottom-left sweeping petal
        { az: -2.86, len: 0.49, w: 0.27, baseP: 0.15, openP: 1.32, curl: 0.32, twist: -0.06, cup: -0.08, ruff: 0.04, tex: 1, phase: 3.6 },
        // Far-left horizontal petal reaching into center
        { az: 1.62, len: 0.47, w: 0.25, baseP: 0.16, openP: 1.26, curl: 0.34, twist: 0.05, cup: -0.07, ruff: 0.038, tex: 2, phase: 4.4 },
        // Upper-left-back petal
        { az: 0.92, len: 0.44, w: 0.24, baseP: 0.14, openP: 1.22, curl: 0.30, twist: -0.05, cup: -0.07, ruff: 0.034, tex: 3, phase: 5.3 }
      ],
      stamenBias: [0.36, 0.06, 0.26],
      stamenLen: 0.33
    },
    // 6. Bottom-Left Hero Lily (exact sweeping right & upward-curled left horn)
    {
      id: "bottom-left",
      pedicelAttachT: 0.22,
      pedicelCtrl1: [-0.08, -0.44, 0.04],
      pedicelCtrl2: [-0.20, -0.46, 0.14],
      basePos: [-0.28, -0.44, 0.20],
      facing: [-0.24, -0.14, 0.96],
      upHint: [0.05, 1, 0],
      bloomStart: 0.16,
      bloomEnd: 1.0,
      swayScale: 0.85,
      phase: 3.1,
      petals: [
        // Top broad upright cupped petal
        { az: -0.10, len: 0.44, w: 0.27, baseP: 0.15, openP: 1.22, curl: 0.36, twist: 0.04, cup: -0.09, ruff: 0.042, tex: 1, phase: 0.8 },
        // Dramatic sweeping right-upward smile petal
        { az: -1.38, len: 0.50, w: 0.24, baseP: 0.16, openP: 1.38, curl: -0.28, twist: 0.14, cup: -0.06, ruff: 0.046, tex: 0, phase: 1.9 },
        // Broad lower-right petal
        { az: -2.62, len: 0.45, w: 0.26, baseP: 0.14, openP: 1.30, curl: 0.35, twist: -0.07, cup: -0.08, ruff: 0.038, tex: 3, phase: 2.8 },
        // Lower-left petal
        { az: 2.68, len: 0.44, w: 0.25, baseP: 0.16, openP: 1.26, curl: 0.32, twist: 0.06, cup: -0.07, ruff: 0.036, tex: 2, phase: 3.9 },
        // Far-left sweeping petal
        { az: 1.66, len: 0.46, w: 0.24, baseP: 0.15, openP: 1.34, curl: 0.28, twist: -0.08, cup: -0.08, ruff: 0.04, tex: 1, phase: 4.8 },
        // Dramatic upward-left curling horn petal
        { az: 0.82, len: 0.50, w: 0.22, baseP: 0.14, openP: 1.36, curl: -0.44, twist: -0.16, cup: -0.08, ruff: 0.046, tex: 2, phase: 5.7 }
      ],
      stamenBias: [-0.18, -0.34, 0.24],
      stamenLen: 0.32
    },
    // 7. Bottom-Right Supporting Lily
    {
      id: "bottom-right",
      pedicelAttachT: 0.24,
      pedicelCtrl1: [0.14, -0.42, -0.02],
      pedicelCtrl2: [0.22, -0.44, 0.04],
      basePos: [0.28, -0.46, 0.06],
      facing: [0.28, -0.14, 0.95],
      upHint: [-0.05, 1, 0],
      bloomStart: 0.10,
      bloomEnd: 0.95,
      swayScale: 0.86,
      phase: 4.3,
      petals: [
        { az: 0.14, len: 0.40, w: 0.24, baseP: 0.14, openP: 1.24, curl: 0.38, twist: -0.05, cup: -0.08, ruff: 0.04, tex: 0, phase: 0.4 },
        { az: -0.92, len: 0.41, w: 0.23, baseP: 0.15, openP: 1.30, curl: 0.34, twist: 0.08, cup: -0.07, ruff: 0.036, tex: 1, phase: 1.3 },
        { az: -2.02, len: 0.40, w: 0.23, baseP: 0.14, openP: 1.28, curl: 0.36, twist: -0.06, cup: -0.08, ruff: 0.038, tex: 2, phase: 2.2 },
        { az: 3.12, len: 0.39, w: 0.22, baseP: 0.16, openP: 1.24, curl: 0.32, twist: 0.05, cup: -0.07, ruff: 0.034, tex: 3, phase: 3.1 },
        { az: 2.08, len: 0.42, w: 0.22, baseP: 0.15, openP: 1.32, curl: -0.22, twist: -0.10, cup: -0.07, ruff: 0.04, tex: 0, phase: 4.0 },
        { az: 1.08, len: 0.41, w: 0.23, baseP: 0.14, openP: 1.26, curl: 0.34, twist: 0.06, cup: -0.08, ruff: 0.038, tex: 3, phase: 5.0 }
      ],
      stamenBias: [0.24, -0.24, 0.26],
      stamenLen: 0.28
    }
  ];

  // Lush foliage leaves positioned around the stems & 7 blooms
  const LEAVES = [
    // Top leaves flanking upper stem below top buds
    { attachT: 0.84, side: -1, dir: [-0.42, 0.74, -0.12], len: 0.32, w: 0.11, curl: 0.28, tex: 0, phase: 0.4 },
    { attachT: 0.78, side: 1, dir: [0.56, 0.48, -0.15], len: 0.32, w: 0.10, curl: 0.32, tex: 1, phase: 1.1 },
    { attachT: 0.70, side: -1, dir: [-0.62, 0.52, -0.16], len: 0.34, w: 0.11, curl: 0.30, tex: 1, phase: 1.5 },
    { attachT: 0.68, side: 1, dir: [0.68, 0.28, -0.16], len: 0.34, w: 0.11, curl: 0.34, tex: 0, phase: 1.9 },
    // Middle-left sweeping leaves
    { attachT: 0.52, side: -1, dir: [-0.88, 0.24, -0.06], len: 0.44, w: 0.13, curl: 0.38, tex: 0, phase: 2.2 },
    { attachT: 0.45, side: -1, dir: [-0.84, -0.14, 0.02], len: 0.42, w: 0.12, curl: 0.45, tex: 1, phase: 2.6 },
    { attachT: 0.58, side: -1, dir: [-0.58, 0.46, -0.18], len: 0.36, w: 0.11, curl: 0.30, tex: 0, phase: 3.0 },
    // Middle-right sweeping leaves
    { attachT: 0.42, side: 1, dir: [0.88, -0.14, -0.04], len: 0.44, w: 0.13, curl: 0.42, tex: 1, phase: 3.4 },
    { attachT: 0.34, side: 1, dir: [0.82, -0.44, 0.02], len: 0.40, w: 0.12, curl: 0.48, tex: 0, phase: 3.9 },
    { attachT: 0.54, side: 1, dir: [0.66, 0.24, -0.18], len: 0.36, w: 0.11, curl: 0.30, tex: 1, phase: 4.4 },
    // Lower tier leaves framing bottom blooms & nodding buds
    { attachT: 0.28, side: -1, dir: [-0.76, 0.22, -0.08], len: 0.40, w: 0.12, curl: 0.38, tex: 0, phase: 4.9 },
    { attachT: 0.26, side: 1, dir: [0.76, 0.18, -0.08], len: 0.38, w: 0.12, curl: 0.36, tex: 1, phase: 5.3 },
    { attachT: 0.18, side: -1, dir: [-0.72, -0.28, -0.06], len: 0.38, w: 0.12, curl: 0.42, tex: 1, phase: 5.7 },
    { attachT: 0.16, side: 1, dir: [0.70, -0.32, -0.06], len: 0.38, w: 0.12, curl: 0.40, tex: 0, phase: 6.1 },
    { attachT: 0.12, side: -1, dir: [-0.52, 0.46, -0.14], len: 0.34, w: 0.11, curl: 0.28, tex: 0, phase: 6.5 },
    { attachT: 0.10, side: 1, dir: [0.54, 0.42, -0.14], len: 0.34, w: 0.11, curl: 0.30, tex: 1, phase: 6.9 }
  ];

  // ---------- Dynamic State ----------
  let time = 0;
  let lastNow = performance.now();
  let bloomRaw = 0.02; // [0..1]
  let isAutoBlooming = true;
  let windStrength = parseFloat(windSlider.value);
  let pointerX = 0;
  let pointerY = 0;
  let pointerVelX = 0;
  let pointerVelY = 0;
  let lastPointerX = 0;
  let lastPointerY = 0;
  let hasPointer = false;

  // Controls Wiring
  function restartBloom() {
    bloomRaw = 0.02;
    isAutoBlooming = true;
    bloomSlider.value = "0.02";
  }

  replayBloomBtn.addEventListener("click", restartBloom);

  bloomSlider.addEventListener("input", () => {
    isAutoBlooming = false;
    bloomRaw = parseFloat(bloomSlider.value);
  });

  windSlider.addEventListener("input", () => {
    windStrength = parseFloat(windSlider.value);
  });

  function setHudHidden(hidden) {
    hud.classList.toggle("hidden", hidden);
    showHudBtn.classList.toggle("hidden", !hidden);
  }

  toggleHudBtn.addEventListener("click", () => setHudHidden(true));
  showHudBtn.addEventListener("click", () => setHudHidden(false));

  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyH") {
      setHudHidden(!hud.classList.contains("hidden"));
    } else if (e.code === "Space") {
      e.preventDefault();
      restartBloom();
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    const nx = (e.clientX / window.innerWidth) * 2 - 1;
    const ny = -((e.clientY / window.innerHeight) * 2 - 1);
    if (hasPointer) {
      pointerVelX = clamp(pointerVelX + (nx - lastPointerX) * 2.2, -1.2, 1.2);
      pointerVelY = clamp(pointerVelY + (ny - lastPointerY) * 1.6, -0.8, 0.8);
    }
    pointerX = nx;
    pointerY = ny;
    lastPointerX = nx;
    lastPointerY = ny;
    hasPointer = true;
  });

  // ---------- Wind Field ----------
  function sampleWind(x, y, t) {
    // Traveling multi-harmonic breeze sweeping gently across the bouquet
    const gust =
      Math.sin(t * 0.85 - x * 1.4 - y * 0.6) * 0.55 +
      Math.sin(t * 1.55 - x * 2.3 + y * 0.9) * 0.30 +
      Math.cos(t * 2.45 + x * 1.8 - y * 1.3) * 0.15;

    const eddy =
      Math.cos(t * 1.15 + x * 1.7 + y * 1.1) * 0.5 +
      Math.sin(t * 2.05 - x * 1.2) * 0.35;

    const wx = (0.28 + gust * 0.72) * windStrength * 0.13 + pointerVelX * 0.08;
    const wy = eddy * windStrength * 0.055 + pointerVelY * 0.05;
    return [wx, wy];
  }

  // ---------- Dynamic Ribbon Geometry Builder ----------
  let ribbonFloatIdx = 0;
  const ribbonDraws = [];

  function resetRibbons() {
    ribbonFloatIdx = 0;
    ribbonDraws.length = 0;
  }

  function pushRibbonVertex(pos, u, v, shade) {
    if (ribbonFloatIdx + 6 > MAX_RIBBON_FLOATS) return;
    ribbonData[ribbonFloatIdx++] = pos[0];
    ribbonData[ribbonFloatIdx++] = pos[1];
    ribbonData[ribbonFloatIdx++] = pos[2];
    ribbonData[ribbonFloatIdx++] = u;
    ribbonData[ribbonFloatIdx++] = v;
    ribbonData[ribbonFloatIdx++] = shade;
  }

  function addCurveRibbon(p0, p1, p2, p3, widthBase, widthTip, segments, tex, zSort) {
    const startVert = ribbonFloatIdx / 6;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const p = evalCubicBezier(p0, p1, p2, p3, t);
      const tan = v3Norm(evalCubicBezierTangent(p0, p1, p2, p3, t));
      // Billboard side normal perpendicular to tangent and view Z
      let side = v3Cross(tan, [0, 0, 1]);
      if (Math.hypot(side[0], side[1], side[2]) < 1e-4) {
        side = [1, 0, 0];
      } else {
        side = v3Norm(side);
      }
      const w = lerp(widthBase, widthTip, t);
      const half = w * 0.5;
      const left = v3Add(p, v3Scale(side, -half));
      const right = v3Add(p, v3Scale(side, half));
      const shade = 0.92 + 0.08 * t;
      pushRibbonVertex(left, 0.0, t, shade);
      pushRibbonVertex(right, 1.0, t, shade);
    }
    const vertCount = ribbonFloatIdx / 6 - startVert;
    ribbonDraws.push({
      type: "ribbon",
      startVert,
      vertCount,
      tex,
      z: zSort,
      tint: 1.0
    });
  }

  function addBillboardQuad(center, dir, width, length, tex, zSort, tint) {
    const startVert = ribbonFloatIdx / 6;
    const up = v3Norm(dir);
    let side = v3Cross(up, [0, 0, 1]);
    if (Math.hypot(side[0], side[1], side[2]) < 1e-4) side = [1, 0, 0];
    else side = v3Norm(side);

    const hw = width * 0.5;
    const hl = length * 0.5;

    const bl = v3Add(v3Sub(center, v3Scale(up, hl)), v3Scale(side, -hw));
    const br = v3Add(v3Sub(center, v3Scale(up, hl)), v3Scale(side, hw));
    const tl = v3Add(v3Add(center, v3Scale(up, hl)), v3Scale(side, -hw));
    const tr = v3Add(v3Add(center, v3Scale(up, hl)), v3Scale(side, hw));

    pushRibbonVertex(bl, 0, 0, 1.0);
    pushRibbonVertex(br, 1, 0, 1.0);
    pushRibbonVertex(tl, 0, 1, 1.0);
    pushRibbonVertex(tr, 1, 1, 1.0);

    ribbonDraws.push({
      type: "ribbon",
      startVert,
      vertCount: 4,
      tex,
      z: zSort,
      tint: tint ?? 1.0
    });
  }

  // ---------- Resize, Scroll-Zoom & Camera Parallax Handling ----------
  let projMat = mat4Identity();
  let baseCamDist = 3.45;
  let userZoom = 1.0;
  let camDist = 3.45;
  let viewProj = mat4Identity();
  let camYaw = 0;
  let camPitch = 0;

  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      userZoom = clamp(userZoom * (1 + e.deltaY * 0.001), 0.62, 1.65);
    },
    { passive: false }
  );

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.floor(window.innerWidth * dpr));
    const h = Math.max(1, Math.floor(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl.viewport(0, 0, w, h);

    const aspect = w / h;
    const fov = (30 * Math.PI) / 180;
    // Zoomed-in framing so the lush blooms fill the viewport closely like the reference image
    baseCamDist = aspect < 0.92 ? 3.55 / aspect : 3.45;
    projMat = mat4Perspective(fov, aspect, 0.5, 20.0);
  }

  function updateViewProj(dt) {
    const targetDist = baseCamDist * userZoom;
    camDist += (targetDist - camDist) * (1 - Math.exp(-dt * 8.0));

    const targetYaw = hasPointer ? pointerX * 0.06 : Math.sin(time * 0.25) * 0.02;
    const targetPitch = hasPointer ? -pointerY * 0.04 : Math.cos(time * 0.22) * 0.012;
    const follow = 1 - Math.exp(-dt * 4.5);
    camYaw += (targetYaw - camYaw) * follow;
    camPitch += (targetPitch - camPitch) * follow;

    const cy = Math.cos(camYaw);
    const sy = Math.sin(camYaw);
    const cp = Math.cos(camPitch);
    const sp = Math.sin(camPitch);

    // Camera view matrix: translate back by camDist, apply subtle yaw & pitch around bouquet center
    const rot = new Float32Array(16);
    rot[0] = cy;
    rot[1] = sy * sp;
    rot[2] = -sy * cp;
    rot[4] = 0;
    rot[5] = cp;
    rot[6] = sp;
    rot[8] = sy;
    rot[9] = -cy * sp;
    rot[10] = cy * cp;
    rot[12] = 0;
    rot[13] = -0.02;
    rot[14] = -camDist;
    rot[15] = 1;

    viewProj = mat4Multiply(projMat, rot);
  }

  window.addEventListener("resize", resize);
  resize();

  // ---------- Main Frame Loop ----------
  function render(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) * 0.001));
    lastNow = now;
    time += dt;
    updateViewProj(dt);

    // Decay pointer breeze velocity smoothly
    pointerVelX *= Math.pow(0.08, dt);
    pointerVelY *= Math.pow(0.08, dt);

    // Advance blooming animation on load
    if (isAutoBlooming) {
      bloomRaw = clamp(bloomRaw + dt / 5.4, 0, 1);
      bloomSlider.value = bloomRaw.toFixed(3);
      if (bloomRaw >= 1) {
        isAutoBlooming = false;
      }
    }

    // Gentle living breathing micro-pulse once petals open
    const breathe = Math.sin(time * 0.95) * 0.022 * smoothstep(0.4, 1.0, bloomRaw);

    resetRibbons();
    const petalDraws = [];

    // 1. Main Central & Supporting Bouquet Stems
    const stemBase0 = [0.02, -1.25, -0.08];
    const stemBase1 = [0.06, -0.48, -0.06];
    const stemBase2 = [0.09, 0.16, -0.04];
    const stemBase3 = [0.12, 0.56, -0.02];

    function getMainStemPoint(t) {
      const p = evalCubicBezier(stemBase0, stemBase1, stemBase2, stemBase3, t);
      const w = sampleWind(p[0], p[1], time);
      const bend = Math.pow(t, 1.55);
      return [
        p[0] + w[0] * bend * 0.95,
        p[1] + w[1] * bend * 0.35 - Math.abs(w[0]) * bend * 0.12,
        p[2] + w[0] * bend * 0.25
      ];
    }

    const s0 = getMainStemPoint(0.0);
    const s1 = getMainStemPoint(0.33);
    const s2 = getMainStemPoint(0.67);
    const s3 = getMainStemPoint(1.0);
    addCurveRibbon(s0, s1, s2, s3, 0.068, 0.044, 24, textures.stem, -0.07);

    // Secondary paired lower stems for fuller bouquet base
    const sec0 = [-0.06, -1.35, -0.10];
    const sec1 = [-0.03, -0.82, -0.09];
    const sec2 = [0.01, -0.52, -0.07];
    const sec3 = getMainStemPoint(0.45);
    addCurveRibbon(sec0, sec1, sec2, sec3, 0.056, 0.040, 14, textures.stem, -0.09);

    const thr0 = [0.10, -1.35, -0.10];
    const thr1 = [0.11, -0.80, -0.09];
    const thr2 = [0.10, -0.45, -0.07];
    const thr3 = getMainStemPoint(0.50);
    addCurveRibbon(thr0, thr1, thr2, thr3, 0.054, 0.038, 14, textures.stem, -0.09);

    // 2. Two Upright Ribbed Green Top Buds
    const topBudSpecs = [
      { attach: s3, dir: [0.14, 1.0, 0.06], len: 0.31, w: 0.135, phase: 0.2, stalk: false },
      { attach: null, attachT: 0.76, end: [-0.18, 0.54, -0.05], dir: [-0.20, 0.96, 0.04], len: 0.26, w: 0.115, phase: 1.6, stalk: true }
    ];
    for (let b = 0; b < topBudSpecs.length; b++) {
      const tb = topBudSpecs[b];
      let anchor = tb.attach;
      if (tb.stalk) {
        const stemPt = getMainStemPoint(tb.attachT);
        const bw = sampleWind(tb.end[0], tb.end[1], time);
        anchor = [
          tb.end[0] + bw[0] * 0.9,
          tb.end[1] + bw[1] * 0.35,
          tb.end[2]
        ];
        addCurveRibbon(
          stemPt,
          v3Add(stemPt, [-0.08, 0.10, -0.01]),
          v3Add(anchor, [0.06, -0.08, 0.0]),
          anchor,
          0.034,
          0.028,
          10,
          textures.stem,
          anchor[2] - 0.02
        );
      }
      const budWind = sampleWind(anchor[0], anchor[1] + 0.15, time);
      const budScale = 1.0 + 0.06 * easeOutCubic(bloomRaw) + Math.sin(time * 1.1 + tb.phase) * 0.01;
      const budDir = v3Norm([
        tb.dir[0] + budWind[0] * 1.35,
        tb.dir[1] + budWind[1] * 0.35,
        tb.dir[2]
      ]);
      const budMat = mat4FromBasis(anchor, [0, 0, 1], budDir, 0);
      petalDraws.push({
        model: budMat,
        tex: textures.topBud,
        bloom: 1.0,
        wind: budWind,
        length: tb.len * budScale,
        width: tb.w * budScale,
        az: 0,
        baseP: Math.PI * 0.5,
        openP: Math.PI * 0.5,
        curl: 0.06,
        twist: 0.02,
        cup: 0.0,
        ruff: 0.0,
        phase: tb.phase,
        z: anchor[2],
        tint: 1.0
      });
    }

    // 3. Two Nodding Chartreuse-Rose Buds (Bottom-Right & Bottom-Left flanks)
    const noddingSpecs = [
      { attachT: 0.36, end: [0.49, -0.42, 0.12], c1: [0.18, 0.02, 0.04], c2: [0.42, -0.20, 0.10], facingX: 0.18, phase: 2.2, scale: 0.96 },
      { attachT: 0.32, end: [-0.54, -0.38, 0.08], c1: [-0.18, 0.03, 0.03], c2: [-0.46, -0.18, 0.07], facingX: -0.18, phase: 3.7, scale: 0.88 }
    ];
    for (let n = 0; n < noddingSpecs.length; n++) {
      const nb = noddingSpecs[n];
      const nodAttach = getMainStemPoint(nb.attachT);
      const nodWind = sampleWind(nb.end[0], nb.end[1], time);
      const nodEnd = [
        nb.end[0] + nodWind[0] * 0.85,
        nb.end[1] + nodWind[1] * 0.35,
        nb.end[2] + nodWind[0] * 0.2
      ];
      const nodC1 = v3Add(nodAttach, nb.c1);
      const nodC2 = [nb.c2[0] + nodWind[0] * 0.45, nb.c2[1], nb.c2[2]];
      addCurveRibbon(nodAttach, nodC1, nodC2, nodEnd, 0.036, 0.025, 16, textures.stem, 0.05);

      const nodFacing = v3Norm([
        nb.facingX + nodWind[0] * 1.5,
        -0.96,
        0.20
      ]);
      const nodMat = mat4FromBasis(nodEnd, nodFacing, [0, 0, 1], 0);
      const nodBloom = easeOutCubic(smoothstep(0.15, 1.0, bloomRaw)) * 0.34 + Math.sin(time * 1.2 + nb.phase) * 0.015;
      for (let p = 0; p < 4; p++) {
        const az = (p - 1.5) * 0.85;
        petalDraws.push({
          model: nodMat,
          tex: textures.noddingBudPetals[p % 2],
          bloom: nodBloom,
          wind: nodWind,
          length: 0.35 * nb.scale,
          width: 0.15 * nb.scale,
          az,
          baseP: 0.14,
          openP: 0.92,
          curl: 0.22,
          twist: (p % 2 === 0 ? 1 : -1) * 0.08,
          cup: -0.05,
          ruff: 0.012,
          phase: nb.phase + p * 0.7,
          z: nodEnd[2] + (p === 1 || p === 2 ? 0.04 : -0.02),
          tint: 1.0
        });
      }
    }

    // 4. Arching Ribbed Leaves
    for (let i = 0; i < LEAVES.length; i++) {
      const lf = LEAVES[i];
      const anchor = getMainStemPoint(lf.attachT);
      const lWind = sampleWind(anchor[0] + lf.dir[0] * 0.25, anchor[1] + lf.dir[1] * 0.25, time);
      const lDir = v3Norm([
        lf.dir[0] + lWind[0] * 0.9,
        lf.dir[1] + lWind[1] * 0.5,
        lf.dir[2]
      ]);
      // Orient leaf so local +Y points out along lDir, facing roughly toward viewer
      const leafMat = mat4FromBasis(anchor, [0, 0, 1], lDir, 0);
      petalDraws.push({
        model: leafMat,
        tex: textures.leaves[lf.tex],
        bloom: 1.0,
        wind: [lWind[0] * 0.85, lWind[1] * 0.85],
        length: lf.len,
        width: lf.w,
        az: 0,
        baseP: Math.PI * 0.5,
        openP: Math.PI * 0.5,
        curl: lf.curl,
        twist: lf.side * 0.14,
        cup: 0.04,
        ruff: 0.015,
        phase: lf.phase,
        z: anchor[2] + lf.dir[2] * 0.12 - 0.06,
        tint: 1.0
      });
    }

    // 5. Three Main Stargazer Lily Blooms + Curved Pedicels + Stamens + Anthers + Pistil
    for (let f = 0; f < FLOWERS.length; f++) {
      const fl = FLOWERS[f];
      const attach = getMainStemPoint(fl.pedicelAttachT);
      const fWind = sampleWind(fl.basePos[0], fl.basePos[1], time);
      const headSwayX = fWind[0] * 0.95 * fl.swayScale + Math.sin(time * 1.3 + fl.phase) * 0.01 * windStrength;
      const headSwayY = fWind[1] * 0.65 * fl.swayScale;

      const headPos = [
        fl.basePos[0] + headSwayX,
        fl.basePos[1] + headSwayY,
        fl.basePos[2] + headSwayX * 0.2
      ];

      // Pedicel stalk connecting main stem to flower base
      const pCtrl1 = v3Add(attach, [
        fl.pedicelCtrl1[0] + headSwayX * 0.25,
        fl.pedicelCtrl1[1],
        fl.pedicelCtrl1[2]
      ]);
      const pCtrl2 = [
        fl.pedicelCtrl2[0] + headSwayX * 0.65,
        fl.pedicelCtrl2[1] + headSwayY * 0.5,
        fl.pedicelCtrl2[2]
      ];
      addCurveRibbon(attach, pCtrl1, pCtrl2, headPos, 0.042, 0.032, 14, textures.stem, headPos[2] - 0.05);

      const facing = v3Norm([
        fl.facing[0] + headSwayX * 1.4,
        fl.facing[1] + headSwayY * 1.2,
        fl.facing[2]
      ]);
      const flowerMat = mat4FromBasis(headPos, facing, fl.upHint, 0);

      // Staggered bloom curve per flower
      const localBloom = clamp(
        easeOutCubic(smoothstep(fl.bloomStart, fl.bloomEnd, bloomRaw)) + breathe,
        0.0,
        1.04
      );

      // Depth-based brightness layering: recessed blooms stay velvety, front blooms shine
      const depthTint = clamp(0.88 + headPos[2] * 0.85, 0.86, 1.07);

      // Add 6 petals
      for (let p = 0; p < fl.petals.length; p++) {
        const pt = fl.petals[p];
        // Outer petals (odd indices) open slightly ahead of inner petals (even)
        const layerOffset = (p % 2 === 1 ? 0.06 : -0.04) * (1.0 - localBloom);
        const pBloom = clamp(localBloom + layerOffset, 0.0, 1.05);
        // Subtle depth offset so overlapping petals layer naturally
        const zOff = (p % 2 === 0 ? 0.025 : -0.015) + Math.sin(pt.az) * 0.01;
        petalDraws.push({
          model: flowerMat,
          tex: textures.petals[pt.tex],
          bloom: pBloom,
          wind: [fWind[0] * 1.15, fWind[1] * 1.15],
          length: pt.len,
          width: pt.w,
          az: pt.az,
          baseP: pt.baseP,
          openP: pt.openP,
          curl: pt.curl,
          twist: pt.twist,
          cup: pt.cup,
          ruff: pt.ruff,
          phase: pt.phase + fl.phase,
          z: headPos[2] + zOff,
          tint: (p % 2 === 1 ? 0.96 : 1.03) * depthTint
        });
      }

      // Add 6 arching lime-green stamens + velvety orange pollen anthers
      const stamenOpen = smoothstep(0.18, 0.95, localBloom);
      for (let s = 0; s < 6; s++) {
        const ang = (s / 6) * Math.PI * 2 + fl.phase * 0.4;
        const spread = lerp(0.05, 0.34, stamenOpen);
        const sLagX = Math.sin(time * 2.1 + s * 1.1 + fl.phase) * (0.012 + Math.abs(fWind[0]) * 0.22);
        const sLagY = Math.cos(time * 1.8 + s * 1.4 + fl.phase) * (0.010 + Math.abs(fWind[1]) * 0.18);

        const radial = [
          Math.cos(ang) * spread + fl.stamenBias[0] * stamenOpen,
          Math.sin(ang) * spread + fl.stamenBias[1] * stamenOpen,
          fl.stamenBias[2]
        ];
        const tipDir = v3Norm(v3Add(facing, radial));
        const len = fl.stamenLen * lerp(0.55, 1.0, stamenOpen);
        const sp0 = v3Add(headPos, v3Scale(facing, 0.02));
        const sp1 = v3Add(sp0, v3Scale(facing, len * 0.42));
        const sp2 = v3Add(sp0, v3Add(v3Scale(tipDir, len * 0.72), [sLagX * 0.5, sLagY * 0.5, 0.04]));
        const sp3 = v3Add(sp0, v3Add(v3Scale(tipDir, len), [sLagX, sLagY - 0.03 * stamenOpen, 0.03]));

        addCurveRibbon(sp0, sp1, sp2, sp3, 0.016, 0.010, 8, textures.filament, sp3[2] - 0.01);

        // Anther pod at stamen tip
        const antherDir = v3Norm([
          Math.cos(ang + 0.8) * 0.75 + sLagX * 4.0,
          Math.sin(ang + 0.8) * 0.65 - 0.35,
          0.25
        ]);
        const antherScale = lerp(0.55, 1.0, stamenOpen);
        addBillboardQuad(
          sp3,
          antherDir,
          0.042 * antherScale,
          0.072 * antherScale,
          textures.anther,
          sp3[2] + 0.02,
          1.04
        );
      }

      // Central Pistil + 3-lobed emerald Stigma
      const pLen = fl.stamenLen * 1.06 * lerp(0.52, 1.0, stamenOpen);
      const pLagX = Math.sin(time * 1.7 + fl.phase) * 0.01 * (1 + windStrength);
      const pDir = v3Norm(v3Add(facing, [fl.stamenBias[0] * 0.9 * stamenOpen + pLagX, fl.stamenBias[1] * 0.85 * stamenOpen, 0.25]));
      const pp0 = v3Add(headPos, v3Scale(facing, 0.02));
      const pp1 = v3Add(pp0, v3Scale(facing, pLen * 0.45));
      const pp2 = v3Add(pp0, v3Scale(pDir, pLen * 0.78));
      const pp3 = v3Add(pp0, v3Scale(pDir, pLen));
      addCurveRibbon(pp0, pp1, pp2, pp3, 0.022, 0.015, 8, textures.filament, pp3[2]);
      addBillboardQuad(pp3, pDir, 0.038, 0.038, textures.stigma, pp3[2] + 0.03, 1.0);
    }

    // Sort back-to-front for translucent pass
    petalDraws.sort((a, b) => a.z - b.z);
    ribbonDraws.sort((a, b) => a.z - b.z);

    // Upload dynamic ribbons
    gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, ribbonData.subarray(0, ribbonFloatIdx));

    // ---------- Render Frame (Pure #000000 Black Background) ----------
    gl.clearColor(0.0, 0.0, 0.0, 1.0);
    gl.clearDepth(1.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    function drawSinglePetal(d) {
      gl.bindTexture(gl.TEXTURE_2D, d.tex);
      gl.uniformMatrix4fv(petalLoc.uModel, false, d.model);
      gl.uniform1f(petalLoc.uBloom, d.bloom);
      gl.uniform2f(petalLoc.uWind, d.wind[0], d.wind[1]);
      gl.uniform1f(petalLoc.uLength, d.length);
      gl.uniform1f(petalLoc.uWidth, d.width);
      gl.uniform1f(petalLoc.uAzimuth, d.az);
      gl.uniform1f(petalLoc.uBasePitch, d.baseP);
      gl.uniform1f(petalLoc.uOpenPitch, d.openP);
      gl.uniform1f(petalLoc.uCurl, d.curl);
      gl.uniform1f(petalLoc.uTwist, d.twist);
      gl.uniform1f(petalLoc.uCup, d.cup);
      gl.uniform1f(petalLoc.uRuffle, d.ruff);
      gl.uniform1f(petalLoc.uPhase, d.phase);
      gl.uniform1f(petalLoc.uTint, d.tint);
      gl.drawElements(gl.TRIANGLES, gridMesh.count, gl.UNSIGNED_SHORT, 0);
    }

    function setupPetalProgram(passVal) {
      gl.useProgram(petalProg);
      gl.bindVertexArray(gridMesh.vao);
      gl.uniformMatrix4fv(petalLoc.uViewProj, false, viewProj);
      gl.uniform1f(petalLoc.uTime, time);
      gl.uniform1f(petalLoc.uPass, passVal);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(petalLoc.uTex, 0);
    }

    function setupRibbonProgram(passVal) {
      gl.useProgram(ribbonProg);
      gl.bindVertexArray(ribbonVAO);
      gl.uniformMatrix4fv(ribbonLoc.uViewProj, false, viewProj);
      gl.uniform1f(ribbonLoc.uPass, passVal);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(ribbonLoc.uTex, 0);
    }

    // Pass 1: Opaque solid core writes depth buffer cleanly
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    setupRibbonProgram(0.0);
    for (let i = 0; i < ribbonDraws.length; i++) {
      const r = ribbonDraws[i];
      gl.bindTexture(gl.TEXTURE_2D, r.tex);
      gl.uniform1f(ribbonLoc.uTint, r.tint);
      gl.drawArrays(gl.TRIANGLE_STRIP, r.startVert, r.vertCount);
    }

    setupPetalProgram(0.0);
    for (let i = 0; i < petalDraws.length; i++) {
      drawSinglePetal(petalDraws[i]);
    }

    // Pass 2: Unified back-to-front translucent cilia hairs & soft borders
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const allTranslucent = [];
    for (let i = 0; i < ribbonDraws.length; i++) {
      allTranslucent.push({ kind: 0, z: ribbonDraws[i].z, item: ribbonDraws[i] });
    }
    for (let i = 0; i < petalDraws.length; i++) {
      allTranslucent.push({ kind: 1, z: petalDraws[i].z, item: petalDraws[i] });
    }
    allTranslucent.sort((a, b) => a.z - b.z);

    let activeKind = -1;
    for (let i = 0; i < allTranslucent.length; i++) {
      const entry = allTranslucent[i];
      if (entry.kind === 0) {
        if (activeKind !== 0) {
          setupRibbonProgram(1.0);
          activeKind = 0;
        }
        const r = entry.item;
        gl.bindTexture(gl.TEXTURE_2D, r.tex);
        gl.uniform1f(ribbonLoc.uTint, r.tint);
        gl.drawArrays(gl.TRIANGLE_STRIP, r.startVert, r.vertCount);
      } else {
        if (activeKind !== 1) {
          setupPetalProgram(1.0);
          activeKind = 1;
        }
        drawSinglePetal(entry.item);
      }
    }

    gl.depthMask(true);
    requestAnimationFrame(render);
  }

  requestAnimationFrame(render);
})();
