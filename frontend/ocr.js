"use strict";
/* قراءة سطري الـ MRZ من صورة جوه المتصفح.
   - موديل Tesseract متدرب على خط OCR-B بتاع الجوازات (tessdata/).
   - بيجرب كذا معالجة للصورة وكذا منطقة، ويختار القراءة اللي أرقام التحقق فيها بتعدّي أكتر.
   - بيدمج القراءات حرف بحرف (تصويت) لما كذا قراءة تختلف في حرف. */
(function (G) {
  const ROOT = new URL("./", document.currentScript ? document.currentScript.src : location.href);
  const TESS = new URL("vendor/tesseract/tesseract.min.js", ROOT).href;
  const WORKER_OPTIONS = { workerPath: new URL("vendor/tesseract/worker.min.js", ROOT).href, corePath: new URL("vendor/tesseract/tesseract-core-lstm.wasm.js", ROOT).href, workerBlobURL: false };
  const WL = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<";
  const DATA = new URL("tessdata", document.currentScript ? document.currentScript.src : location.href).href;
  const workers = {};
  let vizWorker, vizLanguage;

  function loadScript(src) {
    return new Promise((ok, no) => { if (G.Tesseract) return ok(); const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("تحميل مكتبة القراءة فشل. اتصل بالإنترنت وخلي الصفحة تكمّل تجهيز ملفات القراءة.")); document.head.appendChild(s); });
  }
  function getWorker(lang, onProgress) {
    if (!workers[lang]) workers[lang] = (async () => {
      await loadScript(TESS);
      const opts = { ...WORKER_OPTIONS, langPath: DATA, gzip: lang !== "mrz", logger: (m) => onProgress && m.status === "recognizing text" && onProgress(m.progress) };

      const w = await Tesseract.createWorker(lang, 1, opts);
      await w.setParameters({ tessedit_char_whitelist: WL, tessedit_pageseg_mode: "6", load_system_dawg: "0", load_freq_dawg: "0" });
      return w;
    })().catch((e) => { delete workers[lang]; throw e; });
    return workers[lang];
  }

  // ---------- معالجة الصورة ----------
  function toCanvas(img, top, height, targetW) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const sy = Math.round(ih * top), sh = Math.round(ih * height);
    const scale = targetW / iw, w = Math.round(iw * scale), h = Math.round(sh * scale);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high";
    x.drawImage(img, 0, sy, iw, sh, 0, 0, w, h);
    return c;
  }
  // قص مستطيل من الصورة مع لفّه بزاوية (علشان صور الموبايل المايلة)
  function cropRot(img, r, ang, targetW) {
    const scale = targetW / r.w, w = Math.round(r.w * scale), h = Math.round(r.h * scale);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high"; x.fillStyle = "#fff"; x.fillRect(0, 0, w, h);
    x.translate(w / 2, h / 2); x.rotate(ang); x.scale(scale, scale);
    x.drawImage(img, -(r.x + r.w / 2), -(r.y + r.h / 2));
    return c;
  }
  // الميل: بنجرب زوايا ونختار اللي السطور فيها بتبقى أفقية (توزيع الحبر على الصفوف بيبقى أحدّ)
  function deskew(img, box) {
    let best = 0, bv = -1;
    for (let d = -10; d <= 10; d += 0.5) {
      const a = (d * Math.PI) / 180, c = cropRot(img, box, a, 500), o = gray(c), rows = new Float64Array(o.h);
      for (let y = 0; y < o.h; y++) { let s = 0; for (let x = 0; x < o.w; x++) s += 255 - o.g[y * o.w + x]; rows[y] = s; }
      let v = 0; for (let y = 1; y < o.h; y++) v += (rows[y] - rows[y - 1]) ** 2;
      if (v > bv) { bv = v; best = a; }
    }
    return best;
  }
  // بندوّر على مكان سطري الـ MRZ في الصورة كلها (السطور اللي فيها «<» كتير)، ونرجّع مستطيلهم وميلهم
  async function locate(w, img, minLt = 6) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const out = [];
    for (const [W, pre] of [[1600, (c) => c], [2400, (c) => c], [1600, stretch]]) {
      const k = W / iw, c = pre(toCanvas(img, 0, 1, W));
      const { data } = await w.recognize(c, {}, { blocks: true });
      const L = [];
      (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((pg) => (pg.lines || []).forEach((ln) => {
        const t = (ln.text || "").replace(/\s/g, "");
        if (t.length >= 10) L.push(ln);
      })));
      if (!L.length) continue;
      // أكتر سطر فيه «<» هو غالباً سطر من الـ MRZ؛ بناخد حواليه سطر فوق وسطر تحت والقراية بعد كده بتختار
      const lt = (l) => (l.text.match(/</g) || []).length;
      const best = L.reduce((m, l) => (lt(l) > lt(m) ? l : m));
      if (lt(best) < minLt) continue;
      const lh = best.bbox.y1 - best.bbox.y0;
      const band = L.filter((l) => Math.abs((l.bbox.y0 + l.bbox.y1) / 2 - (best.bbox.y0 + best.bbox.y1) / 2) < lh * 3);
      const x0 = Math.min(...band.map((l) => l.bbox.x0)), x1 = Math.max(...band.map((l) => l.bbox.x1));
      const bl = best.baseline, ang = bl && bl.x1 > bl.x0 ? Math.atan2(bl.y1 - bl.y0, bl.x1 - bl.x0) : 0;
      const cy = (best.bbox.y0 + best.bbox.y1) / 2, px = (x1 - x0) * 0.08;
      const box = { x: (x0 - px) / k, y: (cy - lh * 3.2) / k, w: (x1 - x0 + 2 * px) / k, h: (lh * 6.4) / k };
      out.push({ ...box, ang: deskew(img, box) });
      break;
    }
    return out;
  }
  function gray(c) {
    const x = c.getContext("2d", { willReadFrequently: true }), d = x.getImageData(0, 0, c.width, c.height), p = d.data, g = new Float32Array(c.width * c.height);
    for (let i = 0, j = 0; i < p.length; i += 4, j++) g[j] = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    return { g, d, x, w: c.width, h: c.height };
  }
  function put(o, f) { const p = o.d.data; for (let j = 0, i = 0; j < o.g.length; j++, i += 4) { const v = f(o.g[j], j); p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255; } o.x.putImageData(o.d, 0, 0); }
  // تباين: بنشد بين 2% و98% علشان الإضاءة الوحشة
  function stretch(c) {
    const o = gray(c), hist = new Uint32Array(256);
    o.g.forEach((v) => hist[v | 0]++);
    let lo = 0, hi = 255, acc = 0, n = o.g.length;
    for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > n * 0.02) { lo = i; break; } }
    acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > n * 0.02) { hi = i; break; } }
    const k = 255 / Math.max(1, hi - lo);
    put(o, (v) => Math.max(0, Math.min(255, (v - lo) * k)));
    return c;
  }
  // تحويل أبيض وأسود بعتبة محلية (بيستحمل الظل والإضاءة الغير متساوية)
  function adaptive(c) {
    const o = gray(c), { w, h, g } = o, S = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += g[y * w + x]; S[(y + 1) * (w + 1) + x + 1] = S[y * (w + 1) + x + 1] + row; } }
    const r = Math.max(8, Math.round(w / 40));
    put(o, (v, j) => {
      const x = j % w, y = (j / w) | 0, x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(w, x + r + 1), y1 = Math.min(h, y + r + 1);
      const sum = S[y1 * (w + 1) + x1] - S[y0 * (w + 1) + x1] - S[y1 * (w + 1) + x0] + S[y0 * (w + 1) + x0];
      return v < (sum / ((x1 - x0) * (y1 - y0))) * 0.88 ? 0 : 255;
    });
    return c;
  }

  // ---------- تحويل نتيجة Tesseract لسطور ----------
  function linesFrom(data) {
    const out = [];
    (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((pg) => (pg.lines || []).forEach((ln) => {
      const chars = [];
      (ln.words || []).forEach((w) => (w.symbols || []).forEach((s) => [...(s.text || "").toUpperCase()].forEach((ch) => { if (WL.includes(ch)) chars.push([ch, s.confidence]); })));
      if (chars.length) out.push(chars);
    })));
    return out;
  }
  // لو السطر طويل شوية (حرف زيادة) أو قصير، نحاول نظبطه على 44 من غير ما نبوّظ الأماكن
  function to44(chars) {
    let c = chars.slice();
    while (c.length > 44) { // شيل أضعف حرف «<» في الآخر، وإلا أضعف حرف عموماً
      let idx = -1, worst = 999;
      c.forEach(([ch, cf], i) => { const s = cf + (ch === "<" ? 0 : 50); if (s < worst) { worst = s; idx = i; } });
      c.splice(idx, 1);
    }
    while (c.length < 44) c.push(["<", 0]);
    return c;
  }
  function pairs(lines) {
    const cand = lines.filter((l) => l.length >= 36 && l.length <= 50);
    const out = [];
    for (let i = 0; i < cand.length - 1; i++) out.push([cand[i], cand[i + 1]]);
    return out;
  }
  function rate(l1, l2) {
    const r = MRZEngine.check(l1, l2, "image");
    const cd = r.checks.filter((c) => c.id.startsWith("CD_") && c.status === "pass").length;
    return cd * 10 + (l1[0] === "P" ? 3 : 0) + (r.counts.fail === 0 ? 5 : 0) - r.counts.fail;
  }

  // ---------- القراءة ----------
  async function read(img, { lang = "mrz", onStatus = () => {} } = {}) {
    const iw = img.naturalWidth || img.width;
    const W = Math.max(1400, Math.min(2400, iw));
    const regions = [[0.55, 0.45], [0.4, 0.6], [0, 1]];
    // كذا معالجة: الغلطة في القراية بتختلف من معالجة للتانية، والمطبوع (حتى لو مزوّر) بيتقري زي ما هو
    const variants = [[stretch, 1], [adaptive, 1], [stretch, 1.35], [adaptive, 0.8]];
    const w = await getWorker(lang, (p) => onStatus(`بقرا الحروف… ${Math.round(p * 100)}%`));
    const found = [];
    let step = 0;
    onStatus("بدوّر على مكان السطرين في الصورة…");
    let boxes = await locate(w, img).catch(() => []);
    if (!boxes.length) boxes = await locate(w, img, 3).catch(() => []); // صورة مهزوزة: بنقبل سطر فيه «<» أقل
    const ih = img.naturalHeight || img.height;
    const srcs = [...boxes.map((b) => (tw) => cropRot(img, b, b.ang, tw)), ...regions.map(([top, h]) => (tw) => toCanvas(img, top, h, tw))];
    for (const src of srcs) {
      for (let v = 0; v < variants.length; v++) {
        const [prep, k] = variants[v];
        onStatus(`بقرا الحروف… (قراية ${++step})`);
        const { data } = await w.recognize(prep(src(Math.min(3000, Math.round(W * k)))), {}, { blocks: true, text: true });
        for (const [a, b] of pairs(linesFrom(data))) {
          const A = fixStart(to44(a), b), B = to44(b), l1 = A.map((x) => x[0]).join(""), l2 = B.map((x) => x[0]).join("");
          found.push({ A, B, l1, l2, score: rate(l1, l2) });
        }
        // قرايتين بيتفقوا وكل أرقام التحقق عدّت: كفاية
        const ok = found.filter((f) => f.score >= 58);
        if (ok.length >= 2 && ok[0].l2 === ok[1].l2) return { ...finish(found), vizBand: boxes[0] };
      }
      if (found.length) break; // لقينا السطرين في المنطقة دي
    }
    // خطة بديلة: لو أرقام التحقق ماعدّتش (مثلاً الصورة بخط غير OCR-B زي سكرين شوت)، نجرب الموديل العام
    const bestScore = found.reduce((m, f) => Math.max(m, f.score), -99);
    // لو قرايات موديل الجوازات متفقة (الصورة واضحة وبخط الجوازات)، مفيش داعي للطريقة البديلة
    const agreed = found.length >= 2 && found.filter((f) => f.l2 === found[0].l2).length >= Math.ceil(found.length * 0.75);
    if (lang !== "eng" && bestScore < 58 && !agreed) {
      onStatus("بجرب طريقة قراءة تانية…");
      const alt = await read(img, { lang: "eng", onStatus });
      // الخط مش خط جوازات، فمعلومة «اتفاق القرايات» مش موثوقة: نسيب الحكم لأرقام التحقق
      // بنقبلها بس لو كل أرقام التحقق عدّت فيها، علشان الجواز المزوّر مايعدّيش من الطريق ده
      if (alt && rate(alt.line1, alt.line2) >= 58) return { ...alt, fallback: true };
    }
    return found.length ? { ...finish(found), vizBand: boxes[0] } : null;
  }

  // «P<» أحياناً بيتقري غلط (F أو D بدل P، أو العلامة بتقع)
  function fixStart(A, line2chars) {
    const nat = (line2chars || []).slice(10, 13).map((x) => x[0]).join("");
    const ok = (arr) => arr[0][0] === "P" && arr[1][0] === "<" && (MRZEngine.isCountry(arr.slice(2, 5).map((x) => x[0]).join("").replace(/</g, "")));
    const cands = [A, [["P", 50], ...A.slice(1)], [["P", 50], ["<", 50], ...A.slice(2)], [["P", 50], ["<", 50], ...A.slice(1, 43)], [A[0][0] === "P" ? A[0] : ["P", 50], ["<", 50], ...A.slice(1, 43)]];
    // الدولة اتقرت كود مش موجود (EGU مثلاً) وقريبة من الجنسية اللي في السطر التاني (EGY): غالباً هي نفسها
    const iss = A.slice(2, 5).map((x) => x[0]).join("");
    if (MRZEngine.isCountry(nat) && !MRZEngine.isCountry(iss.replace(/</g, "")) && [...iss].filter((c, i) => c === nat[i]).length >= 2)
      cands.push([["P", 50], ["<", 50], ...[...nat].map((c) => [c, 50]), ...A.slice(5)]);
    const score = (arr) => (ok(arr) ? 2 : 0) + (arr.slice(2, 5).map((x) => x[0]).join("") === nat ? 1 : 0);
    return cands.reduce((m, c) => (score(c) > score(m) ? c : m), A);
  }

  /* تصحيح بأرقام التحقق للسطر التاني: لو رقم تحقق فاشل، بنجرّب نبدّل حرف واحد
     بشبيهه — بس في الحروف «الضعيفة» (القرايات اختلفت عليها).
     الحرف اللي كل القرايات اتفقت عليه مابنلمسوش، علشان الرقم المزوّر يفضل باين. */
  const CONF = { 0: "OQD8", O: "0QD", Q: "0O", D: "0O", 1: "IL7T", I: "1L", L: "1I", 7: "1Z", T: "1", M: "RN", R: "M", N: "HM", H: "N", U: "V0", V: "U", W: "V", 2: "Z", Z: "27", 5: "S6", S: "58", 8: "B3", B: "8", 6: "G5C", C: "6<", G: "6", 3: "8", 4: "A", A: "4", "<": "KC", K: "<" };
  const SPANS = [[0, 9, 9], [13, 19, 19], [21, 27, 27], [28, 42, 42]];
  const DIGITS_ONLY = new Set([9, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 24, 25, 26, 27, 43]);
  const cdOk = (str, [a, b, c]) => { const f = str.slice(a, b), cd = str[c]; return MRZEngine.compute(f) === cd || (c === 42 && /^<+$/.test(f) && (cd === "<" || cd === "0")); };
  const compOk = (str) => MRZEngine.compute(str.slice(0, 10) + str.slice(13, 20) + str.slice(21, 43)) === str[43];
  function autoFix(B, all) {
    B = B.map((x) => x.slice());
    const s = () => B.map((x) => x[0]).join("");
    // بنصلّح بس لو فيه قراية حقيقية من القرايات كان الفحص ده فيها سليم
    const anyOk = (sp) => all.some((f) => cdOk(f.l2, sp)), anyComp = all.some((f) => compOk(f.l2));
    const allOk = (str) => SPANS.every((sp) => cdOk(str, sp)) && compOk(str);
    const tryFix = (positions, ok) => {
      const opts = [];
      for (const i of positions) {
        const [ch, cf, seen] = B[i]; if (cf >= 70) continue;
        for (const alt of (seen != null ? seen : CONF[ch] || "")) {
          if (DIGITS_ONLY.has(i) && !/\d/.test(alt)) continue;
          const t = s(); const cand = t.slice(0, i) + alt + t.slice(i + 1);
          if (ok(cand)) opts.push([cf, i, alt]);
        }
      }
      if (opts.length === 1 || (opts.length > 1 && opts.sort((a, b) => a[0] - b[0])[0][0] + 15 < opts[1][0])) { const [, i, alt] = opts[0]; B[i] = [alt, 40, B[i][0]]; return true; }
      return false;
    };
    for (const sp of SPANS) if (!cdOk(s(), sp) && anyOk(sp)) tryFix([...Array(sp[1] - sp[0] + 1).keys()].map((k) => sp[0] + k), (c) => cdOk(c, sp));
    if (!compOk(s()) && anyComp) tryFix([...Array(44).keys()], allOk);
    return { B };
  }

  // تصويت حرف بحرف بين كل القرايات (القراية اللي أرقام تحققها بتعدّي أكتر وزنها أكبر).
  // «الحرف الضعيف» = الحرف اللي القرايات مختلفة عليه، مش اللي الموديل قال إنه مش متأكد منه.
  function finish(found) {
    const best = found.reduce((m, f) => (f.score > m.score ? f : m));
    // بنصوّت بس بين القرايات اللي شبه أحسن قراية (القراية المزحلقة أو البايظة تتشال)
    const sim = (x, y) => [...x].filter((c, i) => c === y[i]).length / 44;
    const all = found.filter((f) => sim(f.l1, best.l1) >= 0.8 && sim(f.l2, best.l2) >= 0.85);
    const n = all.length;
    const vote = (key) => best[key].map((_, i) => {
      const t = {}; let tot = 0;
      all.forEach((f) => { const wgt = 1 + Math.max(0, f.score) / 10; t[f[key][i][0]] = (t[f[key][i][0]] || 0) + wgt; tot += wgt; });
      const [ch, wv] = Object.entries(t).sort((a, b) => b[1] - a[1])[0];
      const agree = wv / tot, tcf = best[key][i][1];
      const seen = Object.keys(t).filter((c) => c !== ch).join("");
      return [ch, n >= 2 ? (agree >= 0.75 ? 90 : 40) : tcf, n >= 2 ? seen : null];
    });
    let A = vote("A"), B = vote("B");
    const j = (x) => x.map((c) => c[0]).join("");
    if (rate(j(A), j(B)) < best.score) { A = best.A.map((c, i) => [c[0], A[i][1]]); B = best.B.map((c, i) => [c[0], B[i][1]]); }
    B = autoFix(B, all).B;
    // الفحص اللي فشل في كل القرايات (مفيش ولا قراية عدّته) مش غلطة قراءة: الحروف بتاعته تفضل «أكيدة»
    // علشان الحكم يطلع مشبوه. ده بيقفل الطريق إن تصحيح بالصدفة يعدّي رقم مزوّر.
    const l2 = j(B), strict = new Set();
    SPANS.forEach((sp) => { if (!cdOk(l2, sp) && !all.some((f) => cdOk(f.l2, sp))) for (let i = sp[0]; i <= sp[2]; i++) strict.add(i); });
    if (!compOk(l2) && !all.some((f) => compOk(f.l2))) for (let i = 0; i < 44; i++) strict.add(i);
    const low = [];
    [A, B].forEach((l, k) => l.forEach(([, cf, seen], i) => { if (cf < 70 && !(k === 1 && strict.has(i))) low.push(seen ? [k + 1, i, seen] : [k + 1, i]); }));
    // لو حروف كتير في السطر التاني مش متفق عليها، الصورة نفسها مش واضحة:
    // مانعتبرش أي فشل «غلطة قراءة» (علشان مانعدّيش مزوّر)، ونطلب صورة أوضح
    const weak2 = low.filter(([l]) => l === 2).length;
    const unclear = weak2 > 6;
    return { line1: j(A), line2: j(B), lowConf: unclear ? [] : low, unclear, tries: found.length };
  }

  async function readVIZ(img, band, language = "eng") {
    const allowed = ["eng", "ara", "fra", "spa", "deu"];
    const chosen = allowed.includes(language) ? language : "eng";
    if (!vizWorker || vizLanguage !== chosen) {
      if (vizWorker) await (await vizWorker).terminate();
      vizLanguage = chosen;
      vizWorker = (async () => {
        await loadScript(TESS);
        const w = await Tesseract.createWorker(chosen === "eng" ? "eng" : [chosen, "eng"], 1, {...WORKER_OPTIONS, langPath: DATA, gzip: true});
        await w.setParameters({ tessedit_pageseg_mode: "11" });
        return w;
      })().catch(e => { vizWorker = null; throw e; });
    }
    const w = await vizWorker;
    const height = img.naturalHeight || img.height, width = img.naturalWidth || img.width;
    const ratio = band ? Math.min(1, (band.y + band.h * 0.18) / height) : 1;
    if (ratio < 0.12) return {};
    const results = [];
    for (const pixels of [1600,2200]) {
      const image = toCanvas(img, 0, ratio, Math.min(pixels, Math.max(1200, width * 2)));
      const { data } = await w.recognize(image, {}, { blocks: true, text: true });
      results.push(KashefVIZ.extract(data));
    }
    return KashefVIZ.combine(results);
  }
  G.MRZOCR = { read, readVIZ, getWorker, _locate: locate, _crop: cropRot };
})(window);
