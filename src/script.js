/*
 * Hero map: contour lines of the Kathmandu valley, drawn with marching squares
 * from an approximate elevation model (valley floor plus the surrounding
 * peaks and a little noise). Illustrative, not survey data.
 */
(function () {
  const hero = document.querySelector(".hero");
  const canvas = document.querySelector(".hero__map");
  if (!hero || !canvas || !canvas.getContext) return;

  const ctx = canvas.getContext("2d");
  const coordsEl = document.querySelector(".readout__coords");
  const elevEl = document.querySelector(".readout__elev");
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  const ORIGIN = { lat: 27.7172, lon: 85.324 }; // Kathmandu Durbar Square
  const KM_PER_DEG_LAT = 110.9;
  const KM_PER_DEG_LON = 98.6; // at ~27.7° N

  // Peaks around the valley: [x km east, y km north, height m, spread km]
  const PEAKS = [
    [5.8, 11.1, 2732, 5.5], // Shivapuri
    [7.6, -16.2, 2782, 4.5], // Phulchowki
    [-11.7, -5.7, 2551, 4.5], // Chandragiri
    [-6.8, 3.2, 2128, 2.6], // Nagarjun
    [19.3, 0.5, 2175, 4.0], // Nagarkot
  ];

  // ---- Noise ----
  function hash(i, j) {
    let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967295;
  }
  function smooth(t) {
    return t * t * (3 - 2 * t);
  }
  function noise(x, y) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const u = smooth(x - xi);
    const v = smooth(y - yi);
    const a = hash(xi, yi);
    const b = hash(xi + 1, yi);
    const c = hash(xi, yi + 1);
    const d = hash(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function smoothstep(e0, e1, x) {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return smooth(t);
  }

  // ---- Elevation (metres) at x, y km from the origin ----
  function elevation(x, y) {
    const r = Math.hypot((x - 3) / 14, (y + 1) / 9);
    let e = 1290 + 650 * smoothstep(0.55, 1.5, r);
    for (const [px, py, h, s] of PEAKS) {
      const d2 = (x - px) ** 2 + (y - py) ** 2;
      e += (h - 1700) * Math.exp(-d2 / (2 * s * s));
    }
    const n =
      (noise(x / 3.2 + 11, y / 3.2 + 7) - 0.5) * 160 +
      (noise(x / 1.1 + 3, y / 1.1 + 19) - 0.5) * 30;
    return e + n * smoothstep(0.3, 1.0, r) + n * 0.15;
  }

  // ---- View ----
  let view = null;

  function computeView() {
    const rect = hero.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    const narrow = w < 760;
    const widthKm = narrow ? 28 : Math.min(52, Math.max(38, w / 32));
    return {
      w,
      h,
      narrow,
      kmPerPx: widthKm / w,
      mx: w * (narrow ? 0.62 : 0.64),
      my: h * (narrow ? 0.3 : 0.42),
    };
  }

  function toKm(px, py) {
    return {
      x: (px - view.mx) * view.kmPerPx,
      y: -(py - view.my) * view.kmPerPx,
    };
  }

  // ---- Marching squares ----
  const LEVEL_STEP = 100;
  const LEVEL_MIN = 1300;
  const LEVEL_MAX = 2800;

  function buildContours() {
    const step = view.narrow ? 7 : 6;
    const cols = Math.ceil(view.w / step) + 1;
    const rows = Math.ceil(view.h / step) + 1;
    const grid = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const { x, y } = toKm(i * step, j * step);
        grid[j * cols + i] = elevation(x, y);
      }
    }

    const levels = [];
    for (let L = LEVEL_MIN; L <= LEVEL_MAX; L += LEVEL_STEP) {
      const path = new Path2D();
      let any = false;
      for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < cols - 1; i++) {
          const tl = grid[j * cols + i];
          const tr = grid[j * cols + i + 1];
          const br = grid[(j + 1) * cols + i + 1];
          const bl = grid[(j + 1) * cols + i];
          const code =
            (tl >= L ? 8 : 0) | (tr >= L ? 4 : 0) | (br >= L ? 2 : 0) | (bl >= L ? 1 : 0);
          if (code === 0 || code === 15) continue;

          const x0 = i * step;
          const y0 = j * step;
          const top = () => [x0 + step * ((L - tl) / (tr - tl)), y0];
          const right = () => [x0 + step, y0 + step * ((L - tr) / (br - tr))];
          const bottom = () => [x0 + step * ((L - bl) / (br - bl)), y0 + step];
          const left = () => [x0, y0 + step * ((L - tl) / (bl - tl))];
          const seg = (a, b) => {
            path.moveTo(a[0], a[1]);
            path.lineTo(b[0], b[1]);
            any = true;
          };

          switch (code) {
            case 1: case 14: seg(left(), bottom()); break;
            case 2: case 13: seg(bottom(), right()); break;
            case 3: case 12: seg(left(), right()); break;
            case 4: case 11: seg(top(), right()); break;
            case 6: case 9: seg(top(), bottom()); break;
            case 7: case 8: seg(left(), top()); break;
            case 5: seg(left(), top()); seg(bottom(), right()); break;
            case 10: seg(top(), right()); seg(left(), bottom()); break;
          }
        }
      }
      if (any) levels.push({ level: L, path, index: L % 500 === 0 });
    }
    return levels;
  }

  // ---- Drawing ----
  let levels = [];
  let frame = 0;

  function draw(progress) {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, view.w, view.h);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";

    // Contours appear from the valley floor upward.
    const shown = progress * levels.length;
    levels.forEach((lv, k) => {
      const a = Math.min(1, Math.max(0, shown - k));
      if (a <= 0) return;
      ctx.strokeStyle = lv.index
        ? `rgba(94, 113, 101, ${0.9 * a})`
        : `rgba(126, 146, 133, ${0.6 * a})`;
      ctx.lineWidth = lv.index ? 1.5 : 1;
      ctx.stroke(lv.path);
    });

    // Knock the lines back behind the name so the text stays legible.
    ctx.globalCompositeOperation = "destination-out";
    const fade = (g, stops) => {
      stops.forEach(([at, alpha]) => g.addColorStop(at, `rgba(0,0,0,${alpha})`));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, view.w, view.h);
    };
    if (view.narrow) {
      fade(ctx.createLinearGradient(0, view.h, 0, view.h * 0.3), [[0, 1], [0.55, 0.92], [1, 0]]);
    } else {
      const cx = Math.min(view.w * 0.2, 300);
      fade(ctx.createRadialGradient(cx, view.h * 0.72, 0, cx, view.h * 0.72, Math.max(560, view.w * 0.48)),
        [[0, 0.95], [0.6, 0.85], [1, 0]]);
      // Legend in the bottom-right corner.
      fade(ctx.createRadialGradient(view.w, view.h, 0, view.w, view.h, 380),
        [[0, 0.95], [0.6, 0.8], [1, 0]]);
    }
    ctx.globalCompositeOperation = "source-over";
  }

  function layout(animate) {
    cancelAnimationFrame(frame);
    view = computeView();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(view.w * dpr);
    canvas.height = Math.round(view.h * dpr);

    hero.style.setProperty("--mx", `${view.mx}px`);
    hero.style.setProperty("--my", `${view.my}px`);
    hero.style.setProperty("--scale", `${5 / view.kmPerPx}px`);

    levels = buildContours();

    if (!animate || reduceMotion.matches) {
      draw(1);
      return;
    }
    const duration = 1600;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      draw(1 - Math.pow(1 - t, 3));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  // ---- Pointer readout ----
  const fmt = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

  function showReadout(px, py) {
    const { x, y } = toKm(px, py);
    const lat = ORIGIN.lat + y / KM_PER_DEG_LAT;
    const lon = ORIGIN.lon + x / KM_PER_DEG_LON;
    const e = Math.round(elevation(x, y) / 10) * 10;
    coordsEl.textContent =
      `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}, ` +
      `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;
    elevEl.textContent = `about ${fmt.format(e)} m`;
  }

  if (coordsEl && elevEl && window.matchMedia("(pointer: fine)").matches) {
    hero.addEventListener("pointermove", (ev) => {
      const r = hero.getBoundingClientRect();
      showReadout(ev.clientX - r.left, ev.clientY - r.top);
    });
    hero.addEventListener("pointerleave", () => showReadout(view.mx, view.my));
  }

  // ---- Init ----
  layout(true);
  if (coordsEl && elevEl) showReadout(view.mx, view.my);

  let resizeTimer = 0;
  let lastWidth = window.innerWidth;
  window.addEventListener("resize", () => {
    // Ignore mobile toolbar show/hide (height-only changes).
    if (window.innerWidth === lastWidth && view && Math.abs(hero.offsetHeight - view.h) < 120) return;
    lastWidth = window.innerWidth;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      layout(false);
      showReadout(view.mx, view.my);
    }, 150);
  });
})();
