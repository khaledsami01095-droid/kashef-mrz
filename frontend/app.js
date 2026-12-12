"use strict";
const $ = (s) => document.querySelector(s);
let lowConf = null;          // [[line,pos]] من قراءة الصورة
let source = "text";
let lastReport = null;
let vizReadings = null;
let vizUncertain = false;
let imageJob = 0;
let pendingFile = null;
let readingImage = false;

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
  imageJob++; pendingFile = null; vizReadings = null; source = "text"; lowConf = null; $("#confhint").textContent = "";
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
      b.onclick = () => { $("#l1").value = s.line1; $("#l2").value = s.line2; imageJob++; pendingFile = null; vizReadings = null; source = "text"; lowConf = null; updateCount(); runCheck(); };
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
    if (source === "image" && vizReadings !== null) lastReport.viz_comparison = KashefVIZ.compare(vizReadings, lastReport.fields, vizUncertain || !!lowConf?.length || !!lastReport.ocr_fixes.length || lastReport.checks.some(c => c.id.startsWith("CD_") && c.status !== "pass"));
    if (source === "image") { $("#l1").value = lastReport.lines[0]; $("#l2").value = lastReport.lines[1]; updateCount(); }
    // لو القراية من الصورة بايظة (حاجات أساسية مش منطقية زي أول حرف ودولة مش موجودة)، ده غالباً غلط قراية مش تزوير:
    // مابنديش حكم، وبنطلب صورة أوضح أو كتابة السطرين باليد (والكتابة باليد بتدّي الحكم الكامل)
    const BASIC = ["FMT_DOCTYPE", "LG_ISSUER", "LG_NATIONALITY", "LG_DOB_VALID", "LG_EXP_VALID", "LG_SEX"];
    const broken = lastReport.checks.filter((c) => BASIC.includes(c.id) && c.status === "fail").length;
    if (source === "image" && broken >= 2) {
      $("#result").classList.remove("hidden");
      $("#result").innerHTML = `<div class="verdict lv-notice"><div class="vtxt"><h2>📷 الصورة ماتقرتش كويس — مفيش حكم</h2>
        <p>الحروف اللي اتقرت مش منطقية (${broken} حاجات أساسية زي نوع الوثيقة أو كود الدولة أو التواريخ)، وده معناه إن القراية غلط مش إن الجواز مزوّر.</p>
        <p>جرّب: صوّر السطرين اللي تحت الصفحة من قريب، والجواز مفرود ومستقيم، في إضاءة كويسة ومن غير لمعة. أو اكتب السطرين بإيدك فوق ودوس «افحص».</p></div></div>`;
      source = "text"; lowConf = [];
      return;
    }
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

function renderViz(rows) {
  if (!rows) return "";
  const status = {match: "متطابق", different: "غير متطابق · راجع الصورة", review: "راجع اختلاف كتابة الاسم", unread: "القراءة غير مؤكدة"};
  return `<div class="card"><h2>مقارنة البيانات المطبوعة (VIZ) مع MRZ</h2>
    <p class="hint">قراءة مبدئية للحقول حسب اللغة المختارة. الاسم بكتابة مختلفة يحتاج مراجعة. اختلاف الحقول يستدعي المراجعة ولا يثبت التزوير.</p>
    <table><thead><tr><th>الحقل</th><th>المطبوع</th><th>MRZ</th><th>المقارنة</th></tr></thead><tbody>
    ${rows.map(x => `<tr><th>${esc(x.label)}</th><td dir="auto">${esc(x.viz || "—")}${x.derivedFromFullName ? " <small>(من الاسم الكامل)</small>" : ""}</td><td dir="auto">${esc(x.mrz || "—")}</td><td>${status[x.status]}</td></tr>`).join("")}
    </tbody></table></div>`;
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
  ${renderViz(r.viz_comparison)}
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

// ---------- قراءة الصورة (ocr.js) ----------
function setStatus(msg, err) { const s = $("#ocrstatus"); s.classList.remove("hidden"); s.classList.toggle("err", !!err); s.textContent = msg; }
function loadImage(file) {
  return new Promise((ok, no) => { const img = new Image(); img.onload = () => ok(img); img.onerror = () => no(new Error("الصورة مش مقروءة")); img.src = URL.createObjectURL(file); });
}
// نسخّن موديل القراءة أول ما المستخدم يفتح تاب الصورة، علشان أول فحص يبقى أسرع
document.querySelector('[data-tab="image"]').addEventListener("click", () => MRZOCR.getWorker("mrz").catch(() => {}), { once: true });

async function handleFile(file) {
  if (!file || !/^image\//.test(file.type)) return;
  const job = ++imageJob;
  vizReadings = null;
  lastReport = null;
  $("#result").classList.add("hidden");
  $("#result").replaceChildren();
  if (readingImage) { pendingFile = file; return; }
  readingImage = true;
  try {
    const img = await loadImage(file);
    if (job !== imageJob) { URL.revokeObjectURL(img.src); return; }
    const old = $("#preview").getAttribute("src");
    if (old?.startsWith("blob:")) URL.revokeObjectURL(old);
    $("#preview").src = img.src; $("#imgbox").classList.remove("hidden");
    setStatus("بجهّز موديل قراءة حروف الجوازات… (أول مرة بس بياخد ثواني)");
    const r = await MRZOCR.read(img, { onStatus: setStatus });
    if (job !== imageJob) return;
    if (!r) { setStatus("ملقيتش سطري الـ MRZ في الصورة. قرّب الكاميرا على السطرين اللي تحت الصفحة وخليهم مستقيمين، أو اكتبهم بإيدك تحت.", true); return; }
    setStatus("بقرا البيانات المطبوعة أعلى الصفحة للمقارنة…");
    const readings = await MRZOCR.readVIZ(img, r.vizBand, $("#viz-language").value).catch(() => ({}));
    if (job !== imageJob) return;
    vizReadings = readings;
    vizUncertain = r.unclear || r.fallback;
    $("#l1").value = r.line1; $("#l2").value = r.line2;
    lowConf = r.lowConf; source = "image"; updateCount();
    $("#confhint").textContent = r.unclear ? "⚠️ الصورة مش واضحة كفاية — النتيجة ممكن تتأثر. صوّر تاني في إضاءة أحسن والسطرين مستقيمين وقريبين."
      : r.fallback ? "الخط في الصورة مش خط الجوازات المعتاد (OCR-B)، فاتقرت بطريقة عامة — راجع السطرين."
      : lowConf.length ? `في ${lowConf.length} حرف القراءة فيهم مش أكيدة — راجع السطرين لو حابب.` : "";
    setStatus("✓ اتقرا السطرين. راجعهم لو حابب، والفحص شغال دلوقتي.");
    runCheck();
  } catch (err) { if (job === imageJob) setStatus(err.message || "حصلت مشكلة في قراءة الصورة", true); }
  finally { readingImage = false; const next = pendingFile; pendingFile = null; if (next) handleFile(next); }
}
for (const id of ["#file", "#cam"]) $(id).addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; handleFile(f); });
const dz = $("#drop");
["dragenter", "dragover"].forEach(t => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.add("over"); }));
["dragleave", "drop"].forEach(t => dz.addEventListener(t, (e) => { e.preventDefault(); dz.classList.remove("over"); }));
dz.addEventListener("drop", (e) => handleFile(e.dataTransfer.files[0]));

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
