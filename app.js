"use strict";
const $ = (s) => document.querySelector(s);
const TESS = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
const WL = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<";
let lowConf = null;          // [[line,pos]] من قراءة الصورة
let source = "text";
let lastReport = null;

// ---------- التابات ----------
document.querySelectorAll(".tab").forEach((t) => t.addEventListener("click", () => {
  document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
  document.querySelectorAll(".panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + t.dataset.tab));
  const about = t.dataset.tab === "about";
  $("#editor").classList.toggle("hidden", about);
  $("#result").classList.toggle("hidden", about || !lastReport);
  if (about) loadStats();
}));

// ---------- خانات الكتابة ----------
function updateCount() {
  [["#l1", "#c1"], ["#l2", "#c2"]].forEach(([i, c]) => {
    const n = $(i).value.replace(/\s/g, "").length;
    $(c).textContent = n + "/44";
    $(c).className = "count " + (n === 44 ? "ok" : n ? "bad" : "");
  });
}
["#l1", "#l2"].forEach((id) => $(id).addEventListener("input", (e) => {
  const el = e.target, pos = el.selectionStart;
  el.value = el.value.toUpperCase();
  try { el.setSelectionRange(pos, pos); } catch (_) {}
  source = "text"; lowConf = null; $("#confhint").textContent = "";
  updateCount();
}));
updateCount();

// ---------- العينات ----------
async function loadSamples() {
  try {
    const list = MRZEngine.samples();
    const box = $("#samples");
    box.innerHTML = "";
    list.forEach((s) => {
      const b = document.createElement("button");
      b.textContent = s.label;
      b.onclick = () => { $("#l1").value = s.line1; $("#l2").value = s.line2; source = "text"; lowConf = null; updateCount(); runCheck(); };
      box.appendChild(b);
    });
    const more = document.createElement("button");
    more.textContent = "🔄 عينات جديدة";
    more.onclick = loadSamples;
    box.appendChild(more);
  } catch (e) { $("#samples").textContent = "مقدرتش أعمل العينات."; }
}
loadSamples();

// ---------- الفحص ----------
$("#go").addEventListener("click", runCheck);
async function runCheck() {
  const line1 = $("#l1").value, line2 = $("#l2").value;
  if (!line1.trim() && !line2.trim()) { alert("اكتب السطرين الأول أو صوّر الجواز"); return; }
  const btn = $("#go"); btn.disabled = true; btn.textContent = "جاري الفحص…";
  try {
    lastReport = MRZEngine.check(line1, line2, source, lowConf);
    if (source === "image") { $("#l1").value = lastReport.lines[0]; $("#l2").value = lastReport.lines[1]; updateCount(); }
    render(lastReport);
  } catch (e) {
    $("#result").classList.remove("hidden");
    $("#result").innerHTML = `<div class="status err">حصلت مشكلة في الفحص (${esc(e.message)}). جرّب تاني.</div>`;
  } finally { btn.disabled = false; btn.textContent = "افحص"; }
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const ICON = { pass: "✓", fail: "✗", warn: "!", read_error: "؟" };
const LEVEL_ICON = { clean: "✅", notice: "⚠️", suspicious: "🟠", high: "⛔" };

function mrzHtml(lines, checks) {
  const mark = [Array(44).fill(""), Array(44).fill("")];
  const rank = { "": 0, warn: 1, read: 2, fail: 3 };
  checks.forEach((c) => {
    const cls = c.status === "fail" ? "fail" : c.status === "read_error" ? "read" : c.status === "warn" ? "warn" : "";
    if (!cls) return;
    // في رقم التحقق المجمّع بنلوّن الرقم نفسه بس علشان السطر مايبقاش كله أحمر
    const pos = c.id === "CD_COMPOSITE" ? [[2, 43, 44]] : c.positions;
    pos.forEach(([ln, a, b]) => { for (let i = a; i < b && i < 44; i++) if (rank[cls] > rank[mark[ln - 1][i]]) mark[ln - 1][i] = cls; });
  });
  return lines.map((l, k) => [...l].map((ch, i) => mark[k][i] ? `<span class="${mark[k][i]}">${esc(ch)}</span>` : esc(ch)).join("")).join("\n");
}

function render(r) {
  const order = { fail: 0, read_error: 1, warn: 2, pass: 3 };
  const checks = [...r.checks].sort((a, b) => order[a.status] - order[b.status]);
  const f = r.fields;
  const rows = [
    ["الاسم الأخير", f.surname], ["الاسم", f.given_names], ["رقم الجواز", f.passport_no],
    ["الجنسية", f.nationality + (f.nationality_ar ? " — " + f.nationality_ar : "")], ["الدولة المُصدِرة", f.issuer],
    ["تاريخ الميلاد", f.dob], ["النوع", f.sex], ["تاريخ الانتهاء", f.expiry], ["الرقم الشخصي", f.personal_no || "—"],
  ];
  const fixes = r.ocr_fixes.length
    ? `<p class="sugg">اتصلّح ${r.ocr_fixes.length} حرف من القراءة تلقائياً: ${r.ocr_fixes.slice(0, 6).map((x) => `<span dir="ltr">${esc(x.from)}→${esc(x.to)}</span>`).join("، ")}</p>` : "";
  $("#result").classList.remove("hidden");
  $("#result").innerHTML = `
  <div class="verdict lv-${r.level}">
    <div class="gauge">${r.risk_score}</div>
    <div><h2>${LEVEL_ICON[r.level]} ${esc(r.level_ar)}</h2><p>${esc(r.summary)}</p>
    <small>درجة الاشتباه من 100 · ${r.counts.pass} فحص عدّى من ${r.counts.total}</small></div>
  </div>
  <div class="card"><h2>الـ MRZ بعد الفحص</h2>
    <div class="mrzview">${mrzHtml(r.lines, r.checks)}</div>
    <div class="legend"><span><i style="background:var(--bad)"></i>فشل</span><span><i style="background:var(--read)"></i>غالباً خطأ قراءة</span><span><i style="background:#d69e2e"></i>ملاحظة</span></div>
    ${fixes}
  </div>
  <div class="card"><h2>البيانات المقروءة</h2><table>${rows.map(([k, v]) => `<tr><th>${k}</th><td class="v">${esc(v)}</td></tr>`).join("")}</table></div>
  <div class="card"><h2>الفحوصات (${r.counts.total})</h2><ul class="checks">
    ${checks.map((c) => `<li><span class="ic ${c.status}">${ICON[c.status]}</span><div>${esc(c.message)}
      ${c.expected != null && c.status !== "pass" ? `<small>المتوقع: <b dir="ltr">${esc(c.expected)}</b> · الموجود: <b dir="ltr">${esc(c.found)}</b></small>` : ""}
      ${(c.suggestions || []).length ? `<div class="sugg">💡 ${c.suggestions.map(esc).join(" · ")}</div>` : ""}
      <small dir="ltr">${esc(c.id)}</small></div></li>`).join("")}
  </ul></div>
  <div class="actions"><button class="btn" onclick="window.print()">🖨️ حفظ التقرير PDF</button><button class="btn" id="dl">⬇️ تنزيل JSON</button></div>
  <p class="disc">${esc(r.disclaimer)}</p>`;
  $("#dl").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
    a.download = "mrz-report.json"; a.click();
  };
  $("#result").scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---------- قراءة الصورة (OCR جوه المتصفح) ----------
let workerP = null;
function loadScript(src) {
  return new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(new Error("تحميل مكتبة القراءة فشل — محتاج إنترنت أول مرة")); document.head.appendChild(s); });
}
async function getWorker(status) {
  if (!workerP) workerP = (async () => {
    if (!window.Tesseract) await loadScript(TESS);
    const w = await Tesseract.createWorker("eng", 1, { logger: (m) => m.status === "recognizing text" && status(`بقرا الحروف… ${Math.round(m.progress * 100)}%`) });
    await w.setParameters({ tessedit_char_whitelist: WL, tessedit_pageseg_mode: "6", preserve_interword_spaces: "0" });
    return w;
  })().catch((e) => { workerP = null; throw e; });
  return workerP;
}

function setStatus(msg, err) { const s = $("#ocrstatus"); s.classList.remove("hidden"); s.classList.toggle("err", !!err); s.textContent = msg; }

function loadImage(file) {
  return new Promise((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = () => no(new Error("الصورة مش مقروءة")); img.src = URL.createObjectURL(file); });
}

// بيرجع كانفاس لجزء من الصورة بعد تحويله رمادي وتقوية التباين
function region(img, top, height) {
  const scale = Math.min(1, 2200 / img.naturalWidth) * (img.naturalWidth < 1000 ? 2 : 1);
  const w = Math.round(img.naturalWidth * scale), sy = Math.round(img.naturalHeight * top), sh = Math.round(img.naturalHeight * height);
  const h = Math.round(sh * scale);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, sy, img.naturalWidth, sh, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h), p = d.data;
  let lo = 255, hi = 0;
  for (let i = 0; i < p.length; i += 4) { const g = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]; p[i] = g; if (g < lo) lo = g; if (g > hi) hi = g; }
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < p.length; i += 4) { const g = (p[i] - lo) * k; p[i] = p[i + 1] = p[i + 2] = g; }
  x.putImageData(d, 0, 0);
  return c;
}

function linesFrom(data) {
  const out = [];
  (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((pg) => (pg.lines || []).forEach((ln) => {
    const chars = [];
    (ln.words || []).forEach((w) => (w.symbols || []).forEach((s) => {
      [...(s.text || "").toUpperCase()].forEach((ch) => { if (WL.includes(ch)) chars.push([ch, s.confidence]); });
    }));
    if (chars.length) out.push(chars);
  })));
  return out;
}

function pickPair(lines) {
  const cand = lines.filter((l) => l.length >= 30);
  for (let i = 0; i < cand.length - 1; i++) if (cand[i][0][0] === "P") return [cand[i], cand[i + 1]];
  if (cand.length >= 2) return cand.slice(-2);
  return null;
}

function to44(chars) {
  let c = chars.slice(0, 44);
  while (c.length < 44) c.push(["<", 0]);
  return c;
}

$("#file").addEventListener("change", async (e) => {
  const file = e.target.files[0]; if (!file) return;
  e.target.value = "";
  try {
    const img = await loadImage(file);
    $("#preview").src = img.src; $("#imgbox").classList.remove("hidden");
    setStatus("بجهّز نموذج قراءة الحروف… (أول مرة بس بياخد ثواني)");
    const w = await getWorker(setStatus);
    let pair = null;
    for (const [top, h] of [[0.6, 0.4], [0.45, 0.55], [0, 1]]) {
      const { data } = await w.recognize(region(img, top, h), {}, { blocks: true, text: true });
      pair = pickPair(linesFrom(data));
      if (pair) break;
    }
    if (!pair) { setStatus("ملقيتش سطري الـ MRZ في الصورة. قرّب الكاميرا على السطرين اللي تحت الصفحة، أو اكتبهم بإيدك تحت.", true); return; }
    const [a, b] = pair.map(to44);
    $("#l1").value = a.map((x) => x[0]).join("");
    $("#l2").value = b.map((x) => x[0]).join("");
    lowConf = [];
    [a, b].forEach((l, k) => l.forEach(([, conf], i) => { if (conf < 70) lowConf.push([k + 1, i]); }));
    source = "image"; updateCount();
    $("#confhint").textContent = lowConf.length ? `في ${lowConf.length} حرف القراءة فيهم مش أكيدة — راجع السطرين قبل الفحص لو حابب.` : "";
    setStatus("✓ اتقرا السطرين. راجعهم لو حابب، والفحص شغال دلوقتي.");
    runCheck();
  } catch (err) { setStatus(err.message || "حصلت مشكلة في قراءة الصورة", true); }
});

// ---------- صفحة الدقة ----------
let statsLoaded = false;
async function loadStats() {
  if (statsLoaded) return;
  try {
    const s = await (await fetch("eval_results.json")).json();
    if (!s.by_type) { $("#stats").textContent = "شغّل evaluate.py الأول."; return; }
    $("#stats").innerHTML = `
      <p><b>${s.clean_samples.toLocaleString("ar-EG")}</b> جواز سليم ← إنذارات كاذبة: <b>${s.false_positive_rate}%</b></p>
      <table><tr><th>نوع التلاعب (${s.tamper_samples_per_type.toLocaleString("ar-EG")} عينة لكل نوع)</th><th>اتكشف</th></tr>
      ${s.by_type.map((t) => `<tr><td>${esc(t.label)}<div class="bar"><i style="width:${t.flagged}%"></i></div></td><td><b>${t.flagged}%</b></td></tr>`).join("")}</table>`;
    statsLoaded = true;
  } catch (e) { $("#stats").textContent = "مقدرتش أحمّل الأرقام."; }
}
