/*!
 * 开屏动画：千万笔水彩，慢慢流成《星月夜》
 *
 * 运动模型（关键）：
 *   每条线只沿**自己的延伸方向**流动——起点是沿自身方向后退的一段直线，
 *   然后顺着这个方向滑进画面，同时**绕自己的中点**慢慢偏转到最终倾角；
 *   形状也从"近乎笔直"逐渐卷成它在画里的弧度。
 *   所以没有"整体绕屏幕中心旋转"，每条线各走各的。
 *
 * 质感：每条笔触两遍——一遍宽的淡彩（水彩的"底水"），一遍窄的浓彩（颜料），
 *       层层叠加出透亮的层次。
 *
 * 退场：幕布，从中间向两侧拉开。
 */
(function () {
  'use strict';

  var overlay = document.getElementById('intro');
  if (!overlay) return;

  var canvas = document.getElementById('intro-canvas');
  var root = document.documentElement;
  var KEY = 'qiublog.intro.seen';

  var params = (function () {
    try { return new URLSearchParams(location.search); } catch (e) { return { get: function () { return null; } }; }
  })();
  var force = params.get('intro');

  var finished = false;
  function finish() {
    if (finished) return;
    finished = true;
    root.classList.remove('intro-active');
    root.classList.add('intro-done');
    overlay.style.display = 'none';
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
  }

  var seen = false;
  try { seen = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
  var reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}

  if (force === '0' || reduce || (seen && force !== '1') || !canvas || !canvas.getContext) {
    finish();
    return;
  }

  var ctx = canvas.getContext('2d');
  if (!ctx) { finish(); return; }

  root.classList.add('intro-active');

  /* ---------------- 时间轴 ---------------- */
  var T_BLUE = 780;
  var T_GLOW = 3050;
  var T_SETTLE = 3750;
  var T_FREEZE = 3950;   // 播到这里定格，等用户点击
  var CURTAIN_MS = 950;  // 点击后拉幕的时长

  var G = {
    swirl:   [520, 1000],
    wind:    [640, 900],
    hill:    [1180, 780],
    cypress: [1320, 700],
    star:    [1220, 780],
    moon:    [1420, 520],
    village: [1520, 700],
    detail:  [1100, 1250]
  };

  var W = 0, H = 0, DPR = 1, CX = 0, CY = 0;
  var strokes = [];
  var fills = [];
  var stars = [];
  var glowSprite = null;
  var freeze = null;
  var curtain = false;
  var startTime = 0;

  /* ---------------- 工具 ---------------- */
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function easeOutCubic(p) { return 1 - Math.pow(1 - p, 3); }
  function easeInOutCubic(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
  function easeInOutSine(p) { return -(Math.cos(Math.PI * p) - 1) / 2; }
  function lerp(a, b, p) { return a + (b - a) * p; }

  function rng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () {
      s = (s * 16807) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  function rgb(c) { return 'rgb(' + c[0] + ',' + c[1] + ',' + c[2] + ')'; }
  function mix(a, b, p) {
    return [
      Math.round(lerp(a[0], b[0], p)),
      Math.round(lerp(a[1], b[1], p)),
      Math.round(lerp(a[2], b[2], p))
    ];
  }

  /* ---------------- 调色板（对着原画取色） ---------------- */
  var SKY_TOP = [9, 23, 46];
  var SKY_MID = [15, 52, 94];
  var SKY_LOW = [25, 92, 137];
  var SKY_HORIZON = [48, 130, 160];
  var SKY_BOTTOM = [18, 60, 94];

  // 冷调（青蓝、月白）与暖调（星黄、米金）分开，画的时候按比例取
  var SWIRL_COOL = [
    [214, 236, 250], [168, 208, 238], [139, 190, 227],
    [196, 226, 245], [122, 172, 214], [178, 214, 240]
  ];
  var SWIRL_WARM = [
    [248, 232, 168], [244, 222, 158], [250, 240, 200],
    [236, 214, 152], [252, 236, 182], [240, 224, 172]
  ];
  var SWIRL_LIGHT = SWIRL_WARM.concat(SWIRL_COOL);
  var SWIRL_DARK = [
    [13, 38, 70], [19, 50, 86], [9, 29, 55], [24, 62, 98]
  ];

  var STAR_CORE = [255, 250, 226];
  var STAR_RAY = [255, 240, 186];
  var MOON = [255, 236, 176];
  var MOON_EDGE = [255, 248, 214];

  var HILL_FAR = [[46, 96, 134], [32, 78, 116], [72, 128, 166], [24, 64, 100]];
  var HILL_NEAR = [[14, 34, 54], [20, 48, 72], [30, 66, 96], [9, 24, 40]];
  var CYPRESS = [[6, 14, 10], [18, 40, 30], [32, 62, 46], [46, 82, 60]];
  var VILLAGE = [10, 24, 40];
  var VILLAGE_EDGE = [26, 50, 72];
  var WINDOW = [246, 208, 122];

  /* 计算：包围盒沿 (dx,dy) 移动多远才完全离开视口 */
  function exitDistance(box, dx, dy, margin) {
    var cands = [];
    if (dx > 1e-6) cands.push((W + margin - box.minX) / dx);
    if (dx < -1e-6) cands.push((-margin - box.maxX) / dx);
    if (dy > 1e-6) cands.push((H + margin - box.minY) / dy);
    if (dy < -1e-6) cands.push((-margin - box.maxY) / dy);
    var best = Infinity;
    for (var i = 0; i < cands.length; i++) {
      if (cands[i] >= 0 && cands[i] < best) best = cands[i];
    }
    return best;
  }

  /* ---------------- 笔触：记录自身方向与偏移 ---------------- */
  function addStroke(pts, width, color, alpha, group, rand, opts) {
    if (!pts || pts.length < 2) return;

    var n = pts.length;
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (var b = 0; b < n; b++) {
      if (pts[b].x < minX) minX = pts[b].x;
      if (pts[b].x > maxX) maxX = pts[b].x;
      if (pts[b].y < minY) minY = pts[b].y;
      if (pts[b].y > maxY) maxY = pts[b].y;
    }
    var box = { minX: minX, maxX: maxX, minY: minY, maxY: maxY };

    var ax = pts[0].x - CX, ay = pts[0].y - CY;
    var bx = pts[n - 1].x - CX, by = pts[n - 1].y - CY;
    var dx = bx - ax, dy = by - ay;
    var len = Math.hypot(dx, dy) || 1;
    var ux = dx / len, uy = dy / len;       // 自身方向
    var vx = -uy, vy = ux;                  // 自身法线

    var midX = (ax + bx) / 2, midY = (ay + by) / 2;
    var along = new Array(n);
    var offs = new Array(n);
    for (var i = 0; i < n; i++) {
      var px = (pts[i].x - CX) - midX;
      var py = (pts[i].y - CY) - midY;
      along[i] = px * ux + py * uy;
      offs[i] = px * vx + py * vy;
    }

    // 入场方向：
    //   'own'  —— 沿自身方向，从最近的那一侧屏幕外滑进来（天空的笔触）
    //   'rise' —— 从屏幕下方升起（柏树、山、村庄：像从地里长出来）
    var entryMode = (opts && opts.entry) ||
      ((group === 'hill' || group === 'cypress' || group === 'village') ? 'rise' : 'own');

    var margin = 60;
    var ex, ey, travel;

    if (entryMode === 'rise') {
      // 起点在所有点下方 margin 处，沿屏幕竖直向上抬
      ex = 0; ey = -1;
      travel = (H + margin) - minY;
    } else {
      var dPlus = exitDistance(box, -ux, -uy, margin);   // 从 +u 端进来
      var dMinus = exitDistance(box, ux, uy, margin);    // 从 -u 端进来
      var dirSign = 1;
      if (isFinite(dPlus) && isFinite(dMinus)) {
        if (dPlus <= dMinus) { dirSign = 1; travel = dPlus; }
        else { dirSign = -1; travel = dMinus; }
      } else if (isFinite(dPlus)) {
        dirSign = 1; travel = dPlus;
      } else if (isFinite(dMinus)) {
        dirSign = -1; travel = dMinus;
      } else {
        dirSign = 1; travel = Math.max(W, H);
      }
      ex = ux * dirSign;
      ey = uy * dirSign;
    }

    var win = G[group] || [0, 0];
    var t0 = win[0] + rand() * win[1];
    var explicit = opts && opts.dur;
    var dur = explicit
      ? explicit + rand() * 160
      : Math.max(680, Math.min(1500, travel * 0.52 + 420 + rand() * 180));

    strokes.push({
      n: n,
      midX: midX, midY: midY,
      ux: ux, uy: uy,
      len: len,
      along: along,
      offs: offs,
      travel: travel,
      ex: ex,
      ey: ey,
      w: width,
      color: rgb(color),
      alpha: alpha,
      t0: t0,
      dur: dur,
      rotSelf: (rand() < 0.5 ? -1 : 1) * (0.25 + rand() * 0.55),
      waveAmp: 0,   // 不做波动：起飞时是笔直的，靠滑入和卷曲成形
      wavePhase: rand() * Math.PI * 2,
      waveFreq: 1.4 + rand() * 1.8,
      bendStart: (opts && opts.straight === false) ? 0.35 : 0.02 + rand() * 0.10,
      wash: width > 2.6
    });
  }

  function addFill(t0, dur, draw, dy) {
    fills.push({ t0: t0, dur: dur || 560, draw: draw, dy: dy || 0 });
  }

  /* ---------------- 漩涡 ---------------- */
  function buildSwirl(cx, cy, radius, dir, seed, sx, sy, density) {
    var rand = rng(seed);
    var bands = Math.max(7, Math.round(11 * density));

    for (var b = 0; b < bands; b++) {
      var p = b / (bands - 1);
      var rBase = radius * (0.13 + p * 0.87);
      var isTrough = (b % 3 === 1);
      var count = Math.max(9, Math.round((16 + (1 - p) * 11) * density));
      var step = Math.PI * 2 / count;
      var offset = rand() * Math.PI * 2;
      var widthBase = radius * (isTrough ? 0.082 : 0.050) * (1 - p * 0.20);

      // 打破同心感
      var cox = cx + (rand() - 0.5) * radius * 0.17;
      var coy = cy + (rand() - 0.5) * radius * 0.17;
      var driftAmp = radius * (0.05 + rand() * 0.09) * (0.45 + p * 0.8);
      var driftFreq = 1 + Math.floor(rand() * 3);
      var driftPhase = rand() * Math.PI * 2;

      for (var k = 0; k < count; k++) {
        var a0 = offset + k * step - step * 0.12;
        var arc = step * (1.30 + rand() * 0.26);
        var rJit = 1 + (rand() - 0.5) * 0.06;
        var pts = [];
        var STEPS = 10;
        for (var s = 0; s <= STEPS; s++) {
          var q = s / STEPS;
          var a = a0 + dir * arc * q;
          var rr = rBase * rJit + Math.sin(a * driftFreq + driftPhase) * driftAmp;
          pts.push({
            x: cox + Math.cos(a) * rr * sx,
            y: coy + Math.sin(a) * rr * sy
          });
        }
        // 暖黄占比调高，贴近原画里那些金黄色的卷云高光
        var pal = isTrough ? SWIRL_DARK
          : (rand() < 0.48 ? SWIRL_WARM : SWIRL_COOL);
        addStroke(pts, Math.max(1.8, widthBase * (0.78 + rand() * 0.45)),
          pal[Math.floor(rand() * pal.length)],
          (isTrough ? 0.10 : 0.14) + rand() * (isTrough ? 0.10 : 0.20),
          'swirl', rand);
      }

      // 暖金高光：贴着这一圈的外缘再扫几笔，像原画里被星光染亮的卷云
      if (!isTrough) {
        var accents = 1 + Math.floor(rand() * 3);
        for (var ac = 0; ac < accents; ac++) {
          var aa0 = offset + rand() * Math.PI * 2;
          var aarc = 0.25 + rand() * 0.5;
          var ar = rBase * (1.02 + rand() * 0.05);
          var apts = [];
          for (var as = 0; as <= 6; as++) {
            var aq = as / 6;
            var anga = aa0 + dir * aarc * aq;
            var arr2 = ar + Math.sin(anga * driftFreq + driftPhase) * driftAmp;
            apts.push({
              x: cox + Math.cos(anga) * arr2 * sx,
              y: coy + Math.sin(anga) * arr2 * sy
            });
          }
          addStroke(apts, Math.max(1.6, widthBase * (0.45 + rand() * 0.3)),
            SWIRL_WARM[Math.floor(rand() * SWIRL_WARM.length)],
            0.10 + rand() * 0.16, 'swirl', rand);
        }
      }
    }

    // 中心补笔
    var core = Math.round(10 * density);
    for (var cc = 0; cc < core; cc++) {
      var cang = rand() * Math.PI * 2;
      var cpts = [];
      for (var cs = 0; cs <= 4; cs++) {
        var cq = cs / 4;
        var cr = radius * (0.02 + 0.10 * cq);
        cpts.push({
          x: cx + Math.cos(cang + dir * cq * 1.6) * cr * sx,
          y: cy + Math.sin(cang + dir * cq * 1.6) * cr * sy
        });
      }
      addStroke(cpts, Math.max(1.6, radius * 0.045), SWIRL_LIGHT[Math.floor(rand() * SWIRL_LIGHT.length)],
        0.08 + rand() * 0.14, 'swirl', rand);
    }

    // 湍流：横穿几笔
    var cross = Math.round(7 * density);
    for (var c = 0; c < cross; c++) {
      var ca = rand() * Math.PI * 2;
      var r0 = radius * (0.2 + rand() * 0.25);
      var r1 = radius * (0.7 + rand() * 0.4);
      var pts2 = [];
      for (var t = 0; t <= 6; t++) {
        var q2 = t / 6;
        var ang = ca + q2 * 0.55;
        var rr2 = lerp(r0, r1, q2);
        pts2.push({
          x: cx + Math.cos(ang) * rr2 * sx,
          y: cy + Math.sin(ang) * rr2 * sy
        });
      }
      addStroke(pts2, Math.max(1.6, radius * 0.026), SWIRL_LIGHT[Math.floor(rand() * SWIRL_LIGHT.length)],
        0.05 + rand() * 0.08, 'swirl', rand);
    }

    // 云团底子：水彩的"铺水"
    addFill(G.swirl[0] + 620, 950, function (g) {
      var grad = g.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.15);
      grad.addColorStop(0, 'rgba(150, 200, 236, 0.16)');
      grad.addColorStop(0.5, 'rgba(92, 150, 196, 0.08)');
      grad.addColorStop(1, 'rgba(60, 110, 160, 0)');
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(cx, cy, radius * 1.2 * sx, radius * 1.2 * sy, 0, 0, Math.PI * 2);
      g.fill();
    });
  }

  function buildWindBands(density) {
    var rand = rng(9173);
    var bands = Math.max(5, Math.round(10 * density));
    for (var i = 0; i < bands; i++) {
      var baseY = H * (0.04 + i * 0.052);
      var amp = H * (0.014 + rand() * 0.05);
      var freq = 1.0 + rand() * 1.9;
      var phase = rand() * Math.PI * 2;
      var warm = i % 3 === 0;
      var segs = Math.max(4, Math.round(8 * density));
      for (var s = 0; s < segs; s++) {
        var x0 = (s / segs) * W + rand() * W * 0.05;
        var span = W * (0.08 + rand() * 0.14);
        var pts = [];
        for (var k = 0; k <= 8; k++) {
          var x = x0 + span * (k / 8);
          pts.push({ x: x, y: baseY + Math.sin((x / W) * Math.PI * 2 * freq + phase) * amp });
        }
        addStroke(pts, Math.max(1.1, H * (0.0022 + rand() * 0.0038)),
          warm ? [238, 224, 184] : [172, 210, 238],
          0.05 + rand() * 0.11, 'wind', rand);
      }
    }
  }

  function buildStars(density) {
    stars = [];
    var defs = [
      [0.150, 0.140, 1.0], [0.238, 0.210, 0.72], [0.418, 0.112, 0.88],
      [0.512, 0.198, 0.62], [0.566, 0.330, 0.68], [0.706, 0.132, 0.78],
      [0.752, 0.288, 0.58], [0.888, 0.238, 0.66], [0.362, 0.392, 0.55],
      [0.918, 0.362, 0.48], [0.072, 0.286, 0.52], [0.795, 0.205, 0.46],
      [0.300, 0.075, 0.40], [0.640, 0.390, 0.42], [0.455, 0.300, 0.36]
    ];
    var base = Math.min(W, H) * 0.006;
    var rand = rng(3307);

    for (var i = 0; i < defs.length; i++) {
      var x = W * defs[i][0], y = H * defs[i][1];
      var r = Math.max(1.1, base * defs[i][2] * 0.42);
      stars.push({ x: x, y: y, r: r, glow: 4.2 + defs[i][2] * 3 });

      for (var c = 0; c < 4; c++) {
        var cx0 = x + (rand() - 0.5) * r * 1.1;
        var cy0 = y + (rand() - 0.5) * r * 1.1;
        addStroke([
          { x: cx0 - r * 0.85, y: cy0 }, { x: cx0, y: cy0 - r * 0.35 }, { x: cx0 + r * 0.85, y: cy0 }
        ], Math.max(1.5, r * 1.3), STAR_CORE, 0.45 + rand() * 0.3, 'star', rand,
          { dur: 700, wave: false, straight: false });
      }

      var rays = Math.max(7, Math.round(13 * density));
      for (var k = 0; k < rays; k++) {
        var a0 = (k / rays) * Math.PI * 2 + rand() * 0.5;
        var arc = 0.16 + rand() * 0.32;
        var rr = r * (1.6 + rand() * 2.6);
        var pts = [];
        for (var s = 0; s <= 5; s++) {
          var a = a0 + arc * (s / 5);
          pts.push({ x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr });
        }
        addStroke(pts, Math.max(0.9, r * (0.22 + rand() * 0.36)),
          STAR_RAY, 0.10 + rand() * 0.22, 'star', rand, { dur: 820 });
      }
    }
  }

  function buildMoon(density) {
    var rand = rng(5519);
    var mx = W * 0.855, my = H * 0.135, mr = Math.min(W, H) * 0.030;

    var outer = [], inner = [];
    var steps = Math.max(10, Math.round(18 * density));
    for (var i = 0; i <= steps; i++) {
      var a = Math.PI * 0.34 + (Math.PI * 1.44) * (i / steps);
      outer.push({ x: mx + Math.cos(a) * mr, y: my + Math.sin(a) * mr });
      inner.push({
        x: mx - mr * 0.66 + Math.cos(a) * mr * 0.86,
        y: my + mr * 0.14 + Math.sin(a) * mr * 0.86
      });
    }
    var per = Math.max(2, Math.floor(steps / 4));
    for (var s = 0; s < steps; s += per) {
      addStroke(outer.slice(s, Math.min(steps + 1, s + per + 1)),
        Math.max(2.0, mr * 0.26), MOON_EDGE, 0.45 + rand() * 0.3, 'moon', rand, { dur: 780 });
      addStroke(inner.slice(s, Math.min(steps + 1, s + per + 1)),
        Math.max(1.6, mr * 0.22), MOON, 0.35 + rand() * 0.28, 'moon', rand, { dur: 780 });
    }

    addFill(1950, 500, function (g) {
      g.beginPath();
      g.arc(mx, my, mr, Math.PI * 0.34, Math.PI * 1.78, false);
      g.arc(mx - mr * 0.66, my + mr * 0.14, mr * 0.86, Math.PI * 1.66, Math.PI * 0.44, true);
      g.closePath();
      g.fillStyle = 'rgba(255, 236, 176, 0.95)';
      g.fill();
    });
  }

  function buildHills(density) {
    var rand = rng(7781);

    var farY = function (x) {
      var p = x / W;
      return H * (0.805 - 0.055 * Math.sin(p * Math.PI * 1.2) - 0.02 * Math.sin(p * Math.PI * 3.1));
    };
    var nearY = function (x) {
      var p = x / W;
      return H * (0.945 - 0.075 * Math.sin(p * Math.PI * 1.05) - 0.015 * Math.sin(p * Math.PI * 4.2));
    };

    function band(yAt, count, colors, yMin, yMax, group) {
      for (var i = 0; i < count; i++) {
        var x = rand() * W;
        var y = H * (yMin + rand() * (yMax - yMin));
        var span = W * (0.025 + rand() * 0.09);
        var pts = [];
        for (var k = 0; k <= 5; k++) {
          var q = k / 5;
          var xx = x + span * q;
          pts.push({ x: xx, y: y + (yAt(xx) - y) * 0.08 * q + Math.sin(q * 3 + i) * H * 0.004 });
        }
        addStroke(pts, Math.max(1.3, H * (0.003 + rand() * 0.008)),
          colors[Math.floor(rand() * colors.length)],
          0.08 + rand() * 0.20, group, rand);
      }
    }

    band(farY, Math.round(140 * density), HILL_FAR, 0.70, 0.98, 'hill');
    band(nearY, Math.round(175 * density), HILL_NEAR, 0.84, 1.0, 'hill');

    for (var x2 = 0; x2 < W; x2 += W / 11) {
      var seg = [];
      for (var k2 = 0; k2 <= 5; k2++) {
        var xx2 = x2 + (W / 11) * (k2 / 5);
        seg.push({ x: xx2, y: farY(xx2) });
      }
      addStroke(seg, Math.max(1.3, H * 0.0032), [162, 208, 238], 0.12, 'hill', rand);
    }

    var ridge = function (yAt) {
      return function (g) {
        g.beginPath();
        g.moveTo(0, yAt(0));
        for (var x = 0; x <= W; x += Math.max(6, W / 90)) g.lineTo(x, yAt(x));
        g.lineTo(W, yAt(W));
        g.lineTo(W, H);
        g.lineTo(0, H);
        g.closePath();
        g.fill();
      };
    };
    addFill(2450, 620, function (g) {
      var grad = g.createLinearGradient(0, H * 0.66, 0, H);
      grad.addColorStop(0, 'rgba(56, 108, 148, 0.90)');
      grad.addColorStop(0.55, 'rgba(26, 66, 100, 0.96)');
      grad.addColorStop(1, 'rgba(14, 38, 62, 1)');
      g.fillStyle = grad;
      ridge(farY)(g);
    }, H * 0.075);
    addFill(2600, 620, function (g) {
      var grad = g.createLinearGradient(0, H * 0.80, 0, H);
      grad.addColorStop(0, 'rgba(16, 44, 68, 0.98)');
      grad.addColorStop(0.5, 'rgba(9, 26, 44, 1)');
      grad.addColorStop(1, 'rgba(5, 16, 28, 1)');
      g.fillStyle = grad;
      ridge(nearY)(g);
    }, H * 0.055);
  }

  function buildCypress(density) {
    var rand = rng(4411);
    var cx = W * 0.112;
    var baseY = H * 1.06;
    var topY = H * 0.05;
    var halfW = W * 0.058;
    var count = Math.round(120 * density);

    for (var i = 0; i < count; i++) {
      var t = rand();
      var y = lerp(baseY, topY, Math.pow(t, 0.92));
      var taper = Math.pow(1 - t, 0.9);
      var wd = halfW * taper;
      var lean = Math.sin(t * 2.6 + 0.3) * halfW * 0.22 * (1 - t) + t * halfW * 0.12;
      var x = cx + lean + (rand() * 2 - 1) * wd * 0.9;
      var len = H * (0.04 + rand() * 0.16);
      var pts = [];
      for (var k = 0; k <= 4; k++) {
        var q = k / 4;
        pts.push({ x: x + Math.sin(q * 2.2 + i) * W * 0.003, y: y - len * q });
      }
      var tone = CYPRESS[rand() < 0.72 ? Math.floor(rand() * 2) : 2 + Math.floor(rand() * 2)];
      addStroke(pts, Math.max(2, W * (0.003 + rand() * 0.007)), tone,
        0.08 + rand() * 0.16, 'cypress', rand);
    }

    var edge = [];
    for (var s = 0; s <= 10; s++) {
      var tt = s / 10;
      var yy = lerp(baseY, topY, Math.pow(tt, 0.92));
      var taper2 = Math.pow(1 - tt, 0.9);
      var lean2 = Math.sin(tt * 2.6 + 0.3) * halfW * 0.22 * (1 - tt) + tt * halfW * 0.12;
      edge.push({ x: cx + lean2 + halfW * taper2 * 0.85, y: yy });
    }
    addStroke(edge, Math.max(1.2, W * 0.0012), [122, 170, 202], 0.12, 'cypress', rand, { dur: 920 });

    addFill(2700, 600, function (g) {
      var N = 60, left = [], right = [];
      for (var i2 = 0; i2 <= N; i2++) {
        var t2 = i2 / N;
        var y2 = lerp(baseY, topY, Math.pow(t2, 0.92));
        var taper3 = Math.pow(1 - t2, 0.9);
        var wd2 = halfW * taper3;
        var spikeL = 0.98 + 0.20 * Math.abs(Math.sin(t2 * 17 + 0.9));
        var spikeR = 0.98 + 0.20 * Math.abs(Math.sin(t2 * 13.5 + 2.4));
        var lean3 = Math.sin(t2 * 2.6 + 0.3) * halfW * 0.22 * (1 - t2) + t2 * halfW * 0.12;
        left.push({ x: cx + lean3 - wd2 * spikeL, y: y2 });
        right.push({ x: cx + lean3 + wd2 * spikeR, y: y2 });
      }
      g.beginPath();
      g.moveTo(left[0].x, left[0].y);
      for (var a = 1; a < left.length; a++) g.lineTo(left[a].x, left[a].y);
      for (var b = right.length - 1; b >= 0; b--) g.lineTo(right[b].x, right[b].y);
      g.closePath();
      g.fillStyle = 'rgba(8, 22, 17, 0.95)';
      g.fill();
    }, H * 0.06);
  }

  function buildVillage(density) {
    var rand = rng(6623);
    var vx = W * 0.595;
    var vy = H * 0.872;
    var s = Math.max(2.0, Math.min(W, H) * 0.0030);

    var houses = [
      [-16, 2, 14, 10], [-1, 0, 12, 12], [12, 2, 16, 10], [29, 0, 13, 12],
      [43, 3, 15, 9], [59, 1, 12, 11], [72, 4, 14, 9], [87, 2, 11, 11]
    ];

    for (var i = 0; i < houses.length; i++) {
      var h = houses[i];
      var x0 = vx + h[0] * s, y0 = vy + h[1] * s;
      var w0 = h[2] * s, h0 = h[3] * s;
      addStroke([{ x: x0, y: y0 }, { x: x0 + w0, y: y0 }], Math.max(2, s * 1.6), VILLAGE, 0.7, 'village', rand, { dur: 720, wave: false });
      addStroke([{ x: x0, y: y0 }, { x: x0, y: y0 + h0 }], Math.max(2, s * 1.4), VILLAGE, 0.65, 'village', rand, { dur: 720, wave: false });
      addStroke([{ x: x0 + w0, y: y0 }, { x: x0 + w0, y: y0 + h0 }], Math.max(2, s * 1.4), VILLAGE, 0.65, 'village', rand, { dur: 720, wave: false });
      addStroke([
        { x: x0 - s * 1.3, y: y0 },
        { x: x0 + w0 / 2, y: y0 - s * 4.2 },
        { x: x0 + w0 + s * 1.3, y: y0 }
      ], Math.max(2, s * 1.8), VILLAGE_EDGE, 0.75, 'village', rand, { dur: 780 });
    }

    addStroke([{ x: vx + 40 * s, y: vy - 12 * s }, { x: vx + 40 * s, y: vy + 12 * s }],
      Math.max(2, s * 1.8), VILLAGE, 0.78, 'village', rand, { dur: 720, wave: false });
    addStroke([{ x: vx + 47 * s, y: vy - 12 * s }, { x: vx + 47 * s, y: vy + 12 * s }],
      Math.max(2, s * 1.8), VILLAGE, 0.78, 'village', rand, { dur: 720, wave: false });
    addStroke([
      { x: vx + 43.5 * s, y: vy - 38 * s },
      { x: vx + 48.4 * s, y: vy - 12 * s },
      { x: vx + 38.6 * s, y: vy - 12 * s }
    ], Math.max(2, s * 2), VILLAGE, 0.82, 'village', rand, { dur: 820 });

    var windows = Math.round(24 * density);
    for (var w = 0; w < windows; w++) {
      var wx = vx + (-14 + rand() * 108) * s;
      var wy = vy + (2.5 + rand() * 7) * s;
      addStroke([{ x: wx, y: wy }, { x: wx + s * 1.5, y: wy }],
        Math.max(1.5, s * 1.5), WINDOW, 0.5 + rand() * 0.4, 'village', rand,
        { dur: 520, wave: false });
    }

    addFill(2850, 560, function (g) {
      var r2 = rng(9911);
      g.fillStyle = 'rgba(8, 20, 34, 0.98)';
      for (var i2 = 0; i2 < houses.length; i2++) {
        var h2 = houses[i2];
        var hx = vx + h2[0] * s, hy = vy + h2[1] * s;
        var hw = h2[2] * s, hh = h2[3] * s;
        g.fillRect(hx, hy, hw, hh);
        g.beginPath();
        g.moveTo(hx - s * 1.3, hy);
        g.lineTo(hx + hw / 2, hy - s * 4.2);
        g.lineTo(hx + hw + s * 1.3, hy);
        g.closePath();
        g.fill();
      }
      g.fillRect(vx + 40 * s, vy - 12 * s, 7 * s, 24 * s);
      g.beginPath();
      g.moveTo(vx + 43.5 * s, vy - 38 * s);
      g.lineTo(vx + 48.4 * s, vy - 12 * s);
      g.lineTo(vx + 38.6 * s, vy - 12 * s);
      g.closePath();
      g.fill();

      g.fillStyle = 'rgba(246, 208, 122, 0.92)';
      for (var j = 0; j < 24; j++) {
        var wx2 = vx + (-14 + r2() * 108) * s;
        var wy2 = vy + (2.5 + r2() * 7) * s;
        g.globalAlpha = 0.4 + r2() * 0.5;
        g.fillRect(wx2, wy2, s * 1.5, s * 1.7);
      }
      g.globalAlpha = 1;
    }, H * 0.04);
  }

  /* 天空的水彩肌理：极淡的短笔触，铺出空气的层次 */
  function buildSkyTexture(density) {
    var rand = rng(2027);
    var count = Math.round(140 * density);
    for (var i = 0; i < count; i++) {
      var x = rand() * W;
      var y = rand() * H * 0.72;
      var w = W * (0.02 + rand() * 0.09);
      var ang = -0.12 + rand() * 0.24;
      var dx = Math.cos(ang) * w, dy = Math.sin(ang) * w;
      var cool = rand() < 0.7;
      addStroke([
        { x: x, y: y }, { x: x + dx * 0.5, y: y + dy * 0.5 }, { x: x + dx, y: y + dy }
      ], Math.max(1, H * (0.0016 + rand() * 0.0032)),
        cool ? [150, 196, 232] : [214, 226, 238],
        0.03 + rand() * 0.06, 'detail', rand, { dur: 1100, wave: false, straight: false });
    }
  }

  /* ---------------- 组装 ---------------- */
  function buildAll() {
    strokes = [];
    fills = [];
    var density = Math.max(0.5, Math.min(1, (W * H) / (1440 * 900)));

    buildSwirl(W * 0.285, H * 0.295, Math.min(W, H) * 0.30, 1, 3301, 1.35, 0.80, density);
    buildSwirl(W * 0.625, H * 0.225, Math.min(W, H) * 0.235, -1, 5507, 1.30, 0.78, density);
    buildSwirl(W * 0.700, H * 0.440, Math.min(W, H) * 0.100, 1, 8123, 1.50, 0.70, density);

    buildWindBands(density);
    buildSkyTexture(density);
    buildStars(density);
    buildMoon(density);
    buildHills(density);
    buildCypress(density);
    buildVillage(density);
  }

  function buildGlowSprite() {
    var size = 128;
    glowSprite = document.createElement('canvas');
    glowSprite.width = glowSprite.height = size;
    var g = glowSprite.getContext('2d');
    var gr = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    gr.addColorStop(0, 'rgba(255, 250, 222, 0.95)');
    gr.addColorStop(0.20, 'rgba(255, 238, 176, 0.40)');
    gr.addColorStop(0.55, 'rgba(226, 228, 176, 0.09)');
    gr.addColorStop(1, 'rgba(200, 220, 255, 0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, size, size);
  }

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    CX = W * 0.5;
    CY = H * 0.46;

    canvas.width = Math.max(1, Math.round(W * DPR));
    canvas.height = Math.max(1, Math.round(H * DPR));
    canvas.style.width = W + 'px';
    canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    buildGlowSprite();
    buildAll();
  }

  /* ---------------- 天空 ---------------- */
  function paintSky(t) {
    var p = easeInOutCubic(clamp01(t / T_BLUE));
    var base = p < 0.6
      ? mix([3, 6, 11], [7, 18, 34], p / 0.6)
      : mix([7, 18, 34], [12, 34, 62], (p - 0.6) / 0.4);
    ctx.fillStyle = rgb(base);
    ctx.fillRect(0, 0, W, H);

    var pSky = clamp01((t - 180) / 2000);
    if (pSky > 0) {
      ctx.save();
      ctx.globalAlpha = easeOutCubic(pSky);
      var sky = ctx.createLinearGradient(0, 0, 0, H);
      sky.addColorStop(0, rgb(SKY_TOP));
      sky.addColorStop(0.30, rgb(SKY_MID));
      sky.addColorStop(0.58, rgb(SKY_LOW));
      sky.addColorStop(0.72, rgb(SKY_HORIZON));
      sky.addColorStop(0.86, rgb(SKY_BOTTOM));
      sky.addColorStop(1, rgb([10, 30, 50]));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);

      ctx.globalAlpha = easeOutCubic(pSky) * 0.8;
      var hz = ctx.createRadialGradient(W * 0.52, H * 0.70, 0, W * 0.52, H * 0.70, Math.max(W, H) * 0.5);
      hz.addColorStop(0, 'rgba(140, 210, 208, 0.22)');
      hz.addColorStop(0.45, 'rgba(96, 168, 186, 0.08)');
      hz.addColorStop(1, 'rgba(30, 70, 110, 0)');
      ctx.fillStyle = hz;
      ctx.fillRect(0, 0, W, H);

      ctx.globalAlpha = easeOutCubic(pSky) * 0.9;
      var up = ctx.createRadialGradient(W * 0.42, H * 0.16, 0, W * 0.42, H * 0.16, Math.max(W, H) * 0.55);
      up.addColorStop(0, 'rgba(76, 140, 196, 0.20)');
      up.addColorStop(1, 'rgba(20, 50, 90, 0)');
      ctx.fillStyle = up;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
  }

  /* ---------------- 笔触：沿自身方向滑入 + 自身偏转 ---------------- */
  function paintStrokes(t) {
    var sec = t / 1000;
    var i, j, st, n;

    for (i = 0; i < strokes.length; i++) {
      st = strokes[i];
      var raw = (t - st.t0) / st.dur;
      if (raw <= 0) continue;
      var e = clamp01(raw);
      var ee = easeOutCubic(e);
      var k = 1 - ee;

      // 入场位移：沿 (ex,ey) 方向，从屏幕外滑到位置（落位时归零）
      var offX = -st.travel * st.ex * k;
      var offY = -st.travel * st.ey * k;
      // 绕自身中点偏转
      var ang = st.rotSelf * k;
      var ca = Math.cos(ang), sa = Math.sin(ang);
      // 起始近乎笔直，落位时卷成最终弧度
      var bend = st.bendStart + (1 - st.bendStart) * ee;
      var waveAmp = st.waveAmp * k * k;
      // 透明度恒定：不做淡入，线条一出现就是它该有的样子
      var alpha = st.alpha;

      // 把自身方向与法线一起旋转，得到这一帧的局部坐标系
      var rx = st.ux * ca - st.uy * sa;
      var ry = st.ux * sa + st.uy * ca;
      var px = -ry, py = rx;   // 法线

      n = st.n;

      // ① 水彩底水：宽而极淡
      if (st.wash) {
        ctx.beginPath();
        for (j = 0; j < n; j++) {
          var s = st.along[j];
          var o = st.offs[j] * bend;
          if (waveAmp) o += Math.sin((st.along[j] / st.len) * Math.PI * 2 * st.waveFreq + st.wavePhase + sec * 3.2) * waveAmp;
          var X = st.midX + s * rx + o * px + offX;
          var Y = st.midY + s * ry + o * py + offY;
          if (j === 0) ctx.moveTo(CX + X, CY + Y); else ctx.lineTo(CX + X, CY + Y);
        }
        ctx.globalAlpha = st.alpha * 0.18;
        ctx.strokeStyle = st.color;
        ctx.lineWidth = st.w * 2.2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // ② 颜料：窄而实
      ctx.beginPath();
      for (j = 0; j < n; j++) {
        var s2 = st.along[j];
        var o2 = st.offs[j] * bend;
        if (waveAmp) o2 += Math.sin((st.along[j] / st.len) * Math.PI * 2 * st.waveFreq + st.wavePhase + sec * 3.2) * waveAmp;
        var X2 = st.midX + s2 * rx + o2 * px + offX;
        var Y2 = st.midY + s2 * ry + o2 * py + offY;
        if (j === 0) ctx.moveTo(CX + X2, CY + Y2); else ctx.lineTo(CX + X2, CY + Y2);
      }
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = st.color;
      ctx.lineWidth = st.w;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------------- 体块 ---------------- */
  function paintFills(t) {
    for (var i = 0; i < fills.length; i++) {
      var f = fills[i];
      var p = clamp01((t - f.t0) / f.dur);
      if (p <= 0) continue;
      ctx.save();
      var fe = easeOutCubic(p);
      ctx.globalAlpha = fe;
      // 体块也跟着从下方抬起，与笔触同步
      if (f.dy) ctx.translate(0, f.dy * (1 - fe));
      f.draw(ctx);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function paintGlows(t) {
    var p = clamp01((t - T_GLOW) / 520);
    if (p <= 0) return;
    var e = easeOutCubic(p);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    var ph = Math.max(0, t - T_SETTLE) / 1000;

    for (var i = 0; i < stars.length; i++) {
      var st = stars[i];
      var tw = 0.5 + 0.5 * Math.sin(ph * 2.0 + i * 1.7);
      ctx.globalAlpha = e * (0.15 + tw * 0.18);
      var size = st.r * st.glow * 4.4;
      ctx.drawImage(glowSprite, st.x - size / 2, st.y - size / 2, size, size);
    }

    ctx.globalAlpha = e * 0.46;
    var mx = W * 0.855, my = H * 0.135, mr = Math.min(W, H) * 0.030;
    var size2 = mr * 16;
    ctx.drawImage(glowSprite, mx - size2 / 2, my - size2 / 2, size2, size2);
    ctx.restore();
  }

  function paintVignette(t) {
    var p = clamp01((t - 900) / 1600);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha = easeOutCubic(p) * 0.85;
    var vig = ctx.createRadialGradient(W * 0.5, H * 0.46, Math.min(W, H) * 0.30,
      W * 0.5, H * 0.5, Math.max(W, H) * 0.82);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,8,16,0.5)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  /* ---------------- 画面上的字 ---------------- */
  var SERIF = '"Iowan Old Style", "Palatino Linotype", "Book Antiqua", Georgia, "Songti SC", "STSong", "SimSun", serif';

  // 手动字距：canvas 的 letterSpacing 兼容性不一，逐字排更稳
  function drawSpaced(g, text, cx, y, spacing) {
    var chars = Array.from(text);
    var widths = [];
    var total = 0;
    for (var i = 0; i < chars.length; i++) {
      widths[i] = g.measureText(chars[i]).width;
      total += widths[i];
    }
    total += spacing * (chars.length - 1);
    var x = cx - total / 2;
    g.textAlign = 'left';
    for (var j = 0; j < chars.length; j++) {
      g.fillText(chars[j], x, y);
      x += widths[j] + spacing;
    }
  }

  function paintTitle(t) {
    // 画面快成形时浮出来
    var p = clamp01((t - 2650) / 950);
    if (p <= 0) return;
    var a = easeOutCubic(p);

    var titleSize = Math.max(30, Math.min(76, W * 0.055));
    var subSize = Math.max(11, Math.min(17, W * 0.0125));
    var cx = W * 0.5;
    var titleY = H * 0.575;                 // 略低于画面中线
    var subY = titleY + titleSize * 0.92;

    ctx.save();
    ctx.globalAlpha = a;

    // 字后面的柔光，保证在深蓝上也能读清
    var glow = ctx.createRadialGradient(cx, titleY - titleSize * 0.15, 0,
      cx, titleY - titleSize * 0.15, Math.max(W * 0.42, titleSize * 7));
    glow.addColorStop(0, 'rgba(3, 12, 24, 0.42)');
    glow.addColorStop(0.55, 'rgba(3, 12, 24, 0.16)');
    glow.addColorStop(1, 'rgba(3, 12, 24, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // 主标题
    ctx.font = '600 ' + titleSize + 'px ' + SERIF;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(2, 10, 20, 0.55)';
    ctx.shadowBlur = titleSize * 0.42;
    ctx.shadowOffsetY = titleSize * 0.06;
    ctx.fillStyle = 'rgba(250, 246, 232, 0.96)';
    ctx.fillText('QIUblog', cx, titleY);

    // 副题
    ctx.shadowBlur = subSize * 0.8;
    ctx.shadowOffsetY = subSize * 0.1;
    ctx.font = '400 ' + subSize + 'px ' + SERIF;
    ctx.fillStyle = 'rgba(246, 238, 214, 0.78)';
    drawSpaced(ctx, '挟星镌云，扶摇荫凉', cx, subY, subSize * 0.42);

    ctx.restore();
  }

  /* ---------------- 幕布 ---------------- */
  function beginCurtain() {
    if (curtain) return;
    curtain = true;
    if (!freeze) freeze = document.createElement('canvas');
    freeze.width = canvas.width;
    freeze.height = canvas.height;
    freeze.getContext('2d').drawImage(canvas, 0, 0);
    overlay.style.background = 'transparent';
    root.classList.add('intro-exit');
  }

  function paintCurtain(p) {
    var off = easeInOutSine(clamp01(p)) * (W * 0.62);
    var halfW = W / 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    var halfPx = Math.floor(freeze.width / 2);
    ctx.drawImage(
      freeze, 0, 0, halfPx, freeze.height,
      Math.round(-off * DPR), 0, Math.round(halfPx), Math.round(freeze.height)
    );
    ctx.drawImage(
      freeze, halfPx, 0, freeze.width - halfPx, freeze.height,
      Math.round((halfW + off) * DPR), 0, Math.round(freeze.width - halfPx), Math.round(freeze.height)
    );
  }

  function drawFrame(t) {
    ctx.clearRect(0, 0, W, H);
    paintSky(t);
    paintFills(t);
    paintStrokes(t);
    paintGlows(t);
    paintVignette(t);
    paintTitle(t);
  }

  /* ---------------- 状态机：播放 → 定格 → 点击拉幕 → 完成 ---------------- */
  var state = 'playing';
  var curtainStart = 0;
  var hintEl = overlay.querySelector('.intro__hint');

  function setHint(text, ready) {
    if (!hintEl) return;
    hintEl.textContent = text;
    if (ready) hintEl.classList.add('is-ready');
    else hintEl.classList.remove('is-ready');
  }

  // 播放结束：停在画面上，等用户点击
  function freezeNow() {
    if (state !== 'playing') return;
    state = 'frozen';
    drawFrame(Math.max(T_FREEZE - 1, 0));
    overlay.classList.add('intro--ready');
    setHint('点击进入', true);
  }

  function startCurtain() {
    if (state !== 'frozen') return;
    state = 'curtain';
    beginCurtain();
    setHint('', false);
    curtainStart = performance.now();
    requestAnimationFrame(curtainFrame);
  }

  function curtainFrame(now) {
    if (finished) return;
    var p = (now - curtainStart) / CURTAIN_MS;
    if (p >= 1) { finish(); return; }
    paintCurtain(p);
    requestAnimationFrame(curtainFrame);
  }

  function frame(now) {
    if (finished || state !== 'playing') return;

    var t = now - startTime;
    if (t < 0) t = 0;

    if (t >= T_FREEZE) { freezeNow(); return; }

    drawFrame(t);
    requestAnimationFrame(frame);
  }

  // 点击/按键：动画中先跳到定格；已定格则进入主界面
  function onTap() {
    if (state === 'playing') { freezeNow(); return; }
    if (state === 'frozen') { startCurtain(); }
  }

  setHint('点击跳过', false);

  resize();
  window.addEventListener('resize', function () {
    if (finished || state === 'curtain') return;
    resize();
    if (state === 'frozen') drawFrame(Math.max(T_FREEZE - 1, 0));
  });
  ['pointerdown', 'keydown', 'wheel'].forEach(function (ev) {
    window.addEventListener(ev, onTap, { passive: true });
  });

  startTime = performance.now();
  window.__introAlive = true;
  requestAnimationFrame(frame);
})();
