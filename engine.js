"use strict";
/* محرك الفحص جوه المتصفح — نسخة مطابقة لكود البايثون في backend/app/core
   (الاختبار backend/tests/parity.mjs بيقارن الاتنين على آلاف العينات). */
(function (G) {
  const COUNTRY_CODES = "ABW AFG AGO AIA ALA ALB AND ARE ARG ARM ASM ATA ATF ATG AUS AUT AZE BDI BEL BEN BES BFA BGD BGR BHR BHS BIH BLM BLR BLZ BMU BOL BRA BRB BRN BTN BVT BWA CAF CAN CCK CHE CHL CHN CIV CMR COD COG COK COL COM CPV CRI CUB CUW CXR CYM CYP CZE D DEU DJI DMA DNK DOM DZA ECU EGY ERI ESH ESP EST ETH EUE FIN FJI FLK FRA FRO FSM GAB GBD GBN GBO GBP GBR GBS GEO GGY GHA GIB GIN GLP GMB GNB GNQ GRC GRD GRL GTM GUF GUM GUY HKG HMD HND HRV HTI HUN IDN IMN IND IOT IRL IRN IRQ ISL ISR ITA JAM JEY JOR JPN KAZ KEN KGZ KHM KIR KNA KOR KWT LAO LBN LBR LBY LCA LIE LKA LSO LTU LUX LVA MAC MAF MAR MCO MDA MDG MDV MEX MHL MKD MLI MLT MMR MNE MNG MNP MOZ MRT MSR MTQ MUS MWI MYS MYT NAM NCL NER NFK NGA NIC NIU NLD NOR NPL NRU NZL OMN PAK PAN PCN PER PHL PLW PNG POL PRI PRK PRT PRY PSE PYF QAT REU RKS ROU RUS RWA SAU SDN SEN SGP SGS SHN SJM SLB SLE SLV SMR SOM SPM SRB SSD STP SUR SVK SVN SWE SWZ SXM SYC SYR TCA TCD TGO THA TJK TKL TKM TLS TON TTO TUN TUR TUV TWN TZA UGA UKR UMI UNA UNK UNO URY USA UTO UZB VAT VCT VEN VGB VIR VNM VUT WLF WSM XCC XOM XPO XXA XXB XXC XXX YEM ZAF ZMB ZWE".split(" ");
  const CODES = new Set(COUNTRY_CODES);
  const AR = { EGY: "مصر", SAU: "السعودية", ARE: "الإمارات", JOR: "الأردن", KWT: "الكويت", QAT: "قطر", BHR: "البحرين", OMN: "عُمان", SDN: "السودان", LBY: "ليبيا", TUN: "تونس", DZA: "الجزائر", MAR: "المغرب", IRQ: "العراق", SYR: "سوريا", LBN: "لبنان", PSE: "فلسطين", YEM: "اليمن", TUR: "تركيا", FRA: "فرنسا", GBR: "بريطانيا", USA: "أمريكا", D: "ألمانيا", DEU: "ألمانيا", ITA: "إيطاليا", ESP: "إسبانيا", CAN: "كندا", CHN: "الصين", IND: "الهند", UTO: "دولة عينة ICAO (Utopia)" };
  const RULES = { EGY: { passport_no: /^[A-Z][0-9]{8}$/, note: "حرف لاتيني وبعده 8 أرقام" } };
  const CFG = { weights: { critical: 60, high: 45, medium: 20, low: 5 }, read_error_weight: 5, levels: [[15, "clean"], [40, "notice"], [70, "suspicious"], [101, "high"]] };
  const LEVEL_AR = { clean: "سليم", notice: "تنبيه", suspicious: "مشبوه", high: "عالي الاشتباه" };

  // ---------- أرقام التحقق ----------
  const val = (c) => (c >= "0" && c <= "9" ? +c : c >= "A" && c <= "Z" ? c.charCodeAt(0) - 55 : 0);
  const compute = (s) => String([...s].reduce((t, c, i) => t + val(c) * [7, 3, 1][i % 3], 0) % 10);
  const compositeSource = (l2) => l2.slice(0, 10) + l2.slice(13, 20) + l2.slice(21, 43);

  // ---------- التقسيم ----------
  const FIELDS = { doc_type: [1, 0, 1], subtype: [1, 1, 2], issuer: [1, 2, 5], name: [1, 5, 44], passport_no: [2, 0, 9], passport_cd: [2, 9, 10], nationality: [2, 10, 13], dob: [2, 13, 19], dob_cd: [2, 19, 20], sex: [2, 20, 21], expiry: [2, 21, 27], expiry_cd: [2, 27, 28], personal_no: [2, 28, 42], personal_cd: [2, 42, 43], composite_cd: [2, 43, 44] };
  const normalize = (s) => (s || "").toUpperCase().trim().replace(/[‹«<＜〈]/g, "<").replace(/\s+/g, "");
  const fit = (s) => (s.replace(/[^A-Z0-9<]/g, "<") + "<".repeat(44)).slice(0, 44);
  const rstripLt = (s) => s.replace(/<+$/, "");
  function splitName(n) {
    const raw = rstripLt(n);
    let sur = raw, given = "";
    const k = raw.indexOf("<<");
    if (k >= 0) { sur = raw.slice(0, k); given = raw.slice(k + 2); }
    const c = (x) => x.replace(/<+/g, " ").trim();
    return [c(sur), c(given)];
  }
  function parse(a, b) {
    const lines = [fit(a), fit(b)], p = { lines };
    for (const [k, [ln, s, e]] of Object.entries(FIELDS)) p[k] = lines[ln - 1].slice(s, e);
    [p.surname, p.given_names] = splitName(p.name);
    return p;
  }

  // ---------- تصحيح القراءة ----------
  const TO_DIGIT = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };
  const TO_ALPHA = { 0: "O", 1: "I", 2: "Z", 5: "S", 8: "B", 6: "G" };
  const NUMERIC = ["passport_cd", "dob", "dob_cd", "expiry", "expiry_cd", "composite_cd"];
  const ALPHA = ["doc_type", "issuer", "name", "nationality", "sex"];
  const CONF = { 0: "OQD8", O: "0QD", Q: "0O", D: "0O", 1: "IL7T", I: "1L", L: "1I", 7: "1Z", T: "1", M: "RN", R: "M", N: "HM", H: "N", U: "V0", V: "U", W: "V", 2: "Z", Z: "27", 5: "S6", S: "58", 8: "B3", B: "8", 6: "G5", G: "6", 3: "8", 4: "A", A: "4", "<": "KC", K: "<", C: "<" };
  const fixFillers = (s) => s.replace(/[<KLC]{4,}/g, (m) => "<".repeat(m.length)).replace(/(?<=<)[KLC](?=<)/g, "<");
  function clean(l1, l2) {
    const fixes = [];
    const n1 = l1.slice(0, 5) + fixFillers(l1.slice(5)), n2 = l2.slice(0, 28) + fixFillers(l2.slice(28));
    [[l1, n1], [l2, n2]].forEach(([o, n], k) => { for (let i = 0; i < o.length; i++) if (o[i] !== n[i]) fixes.push({ line: k + 1, pos: i, from: o[i], to: n[i], field: "filler" }); });
    const l = [[...n1], [...n2]];
    for (const [group, table] of [[NUMERIC, TO_DIGIT], [ALPHA, TO_ALPHA]]) for (const f of group) {
      const [ln, a, b] = FIELDS[f];
      for (let i = a; i < b; i++) { const c = l[ln - 1][i]; if (table[c]) { l[ln - 1][i] = table[c]; fixes.push({ line: ln, pos: i, from: c, to: table[c], field: f }); } }
    }
    return [[l[0].join(""), l[1].join("")], fixes];
  }

  // ---------- الفحوصات ----------
  function R(id, status, severity, field, message, expected = null, found = null, positions = null) {
    if (positions === null) positions = field.split(",").filter((f) => FIELDS[f]).map((f) => [...FIELDS[f]]);
    return { id, status, severity, field, message, expected, found, positions };
  }
  function vFormat(l1, l2) {
    const out = [];
    [[1, l1], [2, l2]].forEach(([n, s]) => {
      out.push(s.length === 44 ? R(`FMT_LEN_${n}`, "pass", "critical", `line${n}`, `طول السطر ${n} صحيح (44 حرف)`, "44", "44", [])
        : R(`FMT_LEN_${n}`, "fail", "critical", `line${n}`, `طول السطر ${n} غلط: لازم 44 حرف`, "44", String([...s].length), [[n, 0, 44]]));
      const bad = [...s.matchAll(/[^A-Z0-9<]/g)].map((m) => [m.index, m[0]]);
      out.push(bad.length ? R(`FMT_CHARS_${n}`, "fail", "high", `line${n}`, `في السطر ${n} حروف مش مسموحة في الـ MRZ (المسموح A-Z و0-9 و<)`, "A-Z 0-9 <", bad.map((x) => x[1]).join("").slice(0, 10), bad.filter(([p]) => p < 44).map(([p]) => [n, p, p + 1]))
        : R(`FMT_CHARS_${n}`, "pass", "high", `line${n}`, `حروف السطر ${n} كلها مسموحة`, null, null, []));
    });
    out.push(l1[0] === "P" ? R("FMT_DOCTYPE", "pass", "high", "doc_type", "نوع الوثيقة جواز سفر (P)", "P", "P")
      : R("FMT_DOCTYPE", "fail", "high", "doc_type", "السطر الأول لازم يبدأ بـ P (جواز سفر)", "P", l1[0] || "—"));
    return out;
  }
  const LABELS = { passport_no: "رقم الجواز", dob: "تاريخ الميلاد", expiry: "تاريخ الانتهاء", personal_no: "الرقم الشخصي" };
  const CDMAP = { passport_no: "passport_cd", dob: "dob_cd", expiry: "expiry_cd", personal_no: "personal_cd" };
  function suggest(p, f, cdf) {
    const data = p[f], cd = p[cdf], [ln, start] = FIELDS[f], cdPos = FIELDS[cdf][1], fixes = [], raw = [];
    [...data].forEach((c, i) => [...(CONF[c] || "")].forEach((alt) => {
      if (compute(data.slice(0, i) + alt + data.slice(i + 1)) === cd) { fixes.push(`«${c}» في الخانة ${start + i + 1} يمكن تكون «${alt}»`); raw.push([ln, start + i, alt]); }
    }));
    [...(CONF[cd] || "")].forEach((alt) => { if (compute(data) === alt) { fixes.push(`رقم التحقق «${cd}» يمكن يكون «${alt}»`); raw.push([ln, cdPos, alt]); } });
    return [fixes.slice(0, 3), raw];
  }
  function vChecks(p) {
    const out = [];
    for (const [f, label] of Object.entries(LABELS)) {
      const cdf = CDMAP[f], data = p[f], cd = p[cdf], exp = compute(data);
      let ok = cd === exp;
      if (f === "personal_no" && /^<+$/.test(data) && (cd === "<" || cd === "0")) ok = true;
      const id = "CD_" + f.toUpperCase().replace("_NO", "");
      if (ok) out.push(R(id, "pass", "high", `${f},${cdf}`, `رقم التحقق بتاع ${label} صحيح`, exp, cd));
      else { const r = R(id, "fail", "high", `${f},${cdf}`, `رقم التحقق بتاع ${label} غلط`, exp, cd); [r.suggestions, r.repair] = suggest(p, f, cdf); out.push(r); }
    }
    const exp = compute(compositeSource(p.lines[1])), found = p.composite_cd, pos = [[2, 0, 10], [2, 13, 20], [2, 21, 44]];
    out.push(exp === found ? R("CD_COMPOSITE", "pass", "high", "composite_cd", "رقم التحقق النهائي (المجمّع) صحيح", exp, found, pos)
      : R("CD_COMPOSITE", "fail", "high", "composite_cd", "رقم التحقق النهائي (المجمّع) غلط — في حاجة اتغيّرت في السطر التاني", exp, found, pos));
    return out;
  }
  const mk = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t : null; };
  const iso = (t) => t.toISOString().slice(0, 10);
  const p2 = (n) => String(n).padStart(2, "0");
  function parseDate(s, kind, today) {
    if (!/^\d{6}$/.test(s)) return [null, "التاريخ لازم يبقى 6 أرقام (سنة شهر يوم)"];
    const yy = +s.slice(0, 2), mm = +s.slice(2, 4), dd = +s.slice(4);
    if (mm < 1 || mm > 12) return [null, `الشهر ${p2(mm)} مش موجود`];
    let y = 2000 + yy;
    if (kind === "dob" && mk(y, mm, 1) > today) y -= 100;
    const t = mk(y, mm, dd);
    return t ? [t, null] : [null, `اليوم ${p2(dd)} مش موجود في شهر ${p2(mm)}`];
  }
  const DAY = 86400000;
  function vLogic(p, today) {
    const out = [], [dob, e1] = parseDate(p.dob, "dob", today), [exp, e2] = parseDate(p.expiry, "expiry", today);
    if (dob) out.push(dob > today ? R("LG_DOB_FUTURE", "fail", "high", "dob", "تاريخ الميلاد في المستقبل", null, iso(dob)) : R("LG_DOB_VALID", "pass", "high", "dob", "تاريخ الميلاد تاريخ صحيح", null, iso(dob)));
    else out.push(R("LG_DOB_VALID", "fail", "high", "dob", "تاريخ الميلاد مش صحيح: " + e1, null, p.dob));
    out.push(exp ? R("LG_EXP_VALID", "pass", "high", "expiry", "تاريخ الانتهاء تاريخ صحيح", null, iso(exp)) : R("LG_EXP_VALID", "fail", "high", "expiry", "تاريخ الانتهاء مش صحيح: " + e2, null, p.expiry));
    if (dob && exp) out.push(exp <= dob ? R("LG_EXP_AFTER_DOB", "fail", "high", "dob,expiry", "تاريخ الانتهاء قبل تاريخ الميلاد") : R("LG_EXP_AFTER_DOB", "pass", "high", "dob,expiry", "تاريخ الانتهاء بعد الميلاد"));
    if (exp) {
      if (exp < today) out.push(R("LG_EXPIRED", "warn", "low", "expiry", "الجواز منتهي الصلاحية", null, iso(exp)));
      else if ((exp - today) / DAY > 366 * 10 + 3) out.push(R("LG_EXP_TOO_FAR", "fail", "medium", "expiry", "تاريخ الانتهاء بعيد أكتر من 10 سنين — مفيش جواز بالصلاحية دي", null, iso(exp)));
      else out.push(R("LG_EXPIRED", "pass", "low", "expiry", "الجواز ساري"));
    }
    if (dob && dob <= today) {
      const age = Math.floor(Math.round((today - dob) / DAY) / 365);
      out.push(age > 120 ? R("LG_AGE", "fail", "medium", "dob", `العمر مش منطقي (${age} سنة)`, "0–120", String(age)) : R("LG_AGE", "pass", "medium", "dob", `العمر منطقي (${age} سنة)`));
    }
    out.push("MF<".includes(p.sex) && p.sex.length === 1 ? R("LG_SEX", "pass", "high", "sex", "خانة النوع صحيحة", "M / F / <", p.sex) : R("LG_SEX", "fail", "high", "sex", "خانة النوع لازم تبقى M أو F أو <", "M / F / <", p.sex));
    for (const [f, label] of [["issuer", "الدولة المُصدِرة"], ["nationality", "الجنسية"]]) {
      const code = p[f].replace(/</g, "");
      out.push(CODES.has(code) ? R(`LG_${f.toUpperCase()}`, "pass", "medium", f, `كود ${label} موجود (${code})`, null, code) : R(`LG_${f.toUpperCase()}`, "fail", "medium", f, `كود ${label} مش موجود في قايمة الدول`, null, code || "—"));
    }
    if (p.issuer.replace(/</g, "") !== p.nationality.replace(/</g, "")) out.push(R("LG_ISSUER_NAT", "warn", "low", "issuer,nationality", "الجنسية مختلفة عن الدولة المُصدِرة (ممكن تبقى طبيعية، بس تستاهل نظرة)"));
    if (!p.surname) out.push(R("LG_NAME", "fail", "medium", "name", "الاسم الأخير فاضي"));
    else if (/[^A-Z<]/.test(p.name)) out.push(R("LG_NAME", "fail", "medium", "name", "خانة الاسم فيها أرقام أو رموز"));
    else if (/[A-Z]<{3,}[A-Z]/.test(rstripLt(p.name))) out.push(R("LG_NAME", "warn", "low", "name", "في فراغ غريب جوه الاسم"));
    else out.push(R("LG_NAME", "pass", "medium", "name", "صيغة الاسم صحيحة"));
    return out;
  }
  function vCountry(p) {
    const code = p.issuer.replace(/</g, ""), rule = RULES[code];
    if (!rule) return [];
    const num = rstripLt(p.passport_no);
    return [rule.passport_no.test(num) ? R("CT_PASSPORT_FMT", "pass", "medium", "passport_no", `رقم الجواز مطابق لشكل جوازات ${code} (${rule.note})`, null, num)
      : R("CT_PASSPORT_FMT", "fail", "medium", "passport_no", `رقم الجواز مش مطابق لشكل جوازات ${code} (${rule.note})`, rule.note, num)];
  }
  const runAll = (a, b, p, today) => [...vFormat(a, b), ...vChecks(p), ...vLogic(p, today), ...vCountry(p)];

  // ---------- الدرجة والتقرير ----------
  function score(checks) {
    let s = 0;
    for (const c of checks) { if (c.status === "fail" || c.status === "warn") s += CFG.weights[c.severity]; else if (c.status === "read_error") s += CFG.read_error_weight; }
    s = Math.min(100, s);
    return [s, CFG.levels.find(([lim]) => s < lim)[1]];
  }
  function markRead(checks, low) {
    const weak = new Set(low.filter((x) => x.length < 3).map(([l, p]) => l + ":" + p));
    for (const c of checks) if (c.status === "fail" && c.positions.some(([ln, a, b]) => { for (let i = a; i < b; i++) if (weak.has(ln + ":" + i)) return true; return false; })) {
      c.status = "read_error"; c.message += " — غالباً خطأ في قراءة الصورة، راجع الحرف ده";
    }
  }
  function tryRepair(a, b, checks, today, lowConf) {
    // الحرف لازم يكون ضعيف، ولو القراءة قالت الحروف اللي شافتها، البديل لازم يكون منهم
    const weak = lowConf ? new Map(lowConf.map(([l, p, seen]) => [l + ":" + p, seen == null ? null : String(seen)])) : null;
    const allowed = ([l, p, alt]) => !weak || (weak.has(l + ":" + p) && (weak.get(l + ":" + p) === null || weak.get(l + ":" + p).includes(alt)));
    const reps = checks.filter((c) => c.status === "fail").flatMap((c) => (c.repair || []).filter(allowed).slice(0, 1));
    if (!reps.length) return;
    const l = [[...fit(a)], [...fit(b)]];
    reps.forEach(([ln, pos, alt]) => { l[ln - 1][pos] = alt; });
    const r1 = l[0].join(""), r2 = l[1].join("");
    const again = Object.fromEntries(runAll(r1, r2, parse(r1, r2), today).map((c) => [c.id, c.status]));
    for (const c of checks) if (c.status === "fail" && again[c.id] === "pass") { c.status = "read_error"; c.message += " — غالباً خطأ في قراءة الصورة؛ راجع الحرف المقترح"; }
  }
  function todayUTC() { const n = new Date(); return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate())); }

  function check(line1, line2, source = "text", lowConf = null, today = todayUTC()) {
    let a = normalize(line1), b = normalize(line2), fixes = [];
    if (source === "image") {
      let f1, f2; [[f1, f2], fixes] = clean(fit(a), fit(b));
      if ([...a].length === 44) a = f1;
      if ([...b].length === 44) b = f2;
    }
    const p = parse(a, b), checks = runAll(a, b, p, today);
    if (lowConf && lowConf.length) markRead(checks, lowConf);
    if (source === "image") tryRepair(a, b, checks, today, lowConf);
    const [s, level] = score(checks);
    const [dob] = parseDate(p.dob, "dob", today), [exp] = parseDate(p.expiry, "expiry", today), nat = p.nationality.replace(/</g, "");
    const fields = { surname: p.surname, given_names: p.given_names, passport_no: rstripLt(p.passport_no), nationality: nat, nationality_ar: AR[nat] || "", issuer: p.issuer.replace(/</g, ""), dob: dob ? iso(dob) : p.dob, sex: { M: "ذكر", F: "أنثى", "<": "غير محدد" }[p.sex] || p.sex, expiry: exp ? iso(exp) : p.expiry, personal_no: rstripLt(p.personal_no) };
    const fails = checks.filter((c) => c.status === "fail"), warns = checks.filter((c) => c.status === "warn"), reads = checks.filter((c) => c.status === "read_error");
    let summary;
    if (!fails.length && !reads.length) summary = "كل الفحوصات عدّت." + (warns.length ? ` فيه ${warns.length} ملاحظة بسيطة.` : "");
    else {
      const parts = [...(fails.length ? [`${fails.length} فحص فشل`] : []), ...(reads.length ? [`${reads.length} غالباً خطأ قراءة (راجع الحروف الملوّنة)`] : [])];
      summary = "فيه " + parts.join(" و") + ": " + [...fails, ...reads].slice(0, 3).map((c) => c.message.split(" — ")[0]).join("، ");
    }
    return { level, level_ar: LEVEL_AR[level], risk_score: s, summary, lines: p.lines, input_lengths: [[...a].length, [...b].length], fields, checks, ocr_fixes: fixes,
      counts: { pass: checks.filter((c) => c.status === "pass").length, fail: fails.length, warn: warns.length, read_error: reads.length, total: checks.length },
      disclaimer: "النتيجة مؤشر اشتباه مبني على فحص الـ MRZ، مش حكم قانوني نهائي." };
  }

  // ---------- مولّد العينات والتلاعب (للعرض) ----------
  const SURN = ["HASSAN", "IBRAHIM", "MOSTAFA", "ELSAYED", "MAHMOUD", "ABDELRAHMAN", "SALEH", "KAMAL", "YOUSSEF", "NASSER", "FARID", "ADEL", "SMITH", "MUELLER", "ROSSI", "GARCIA", "MARTIN"];
  const GIV = ["AHMED", "MOHAMED", "OMAR", "ALI", "KHALED", "YASSIN", "MONA", "SARA", "NOUR", "MARIAM", "HANA", "LAILA", "JOHN", "ANNA", "MARIA", "LUCAS", "EMMA", "AYA"];
  const CTR = ["EGY", "EGY", "EGY", "EGY", "SAU", "ARE", "JOR", "KWT", "SDN", "MAR", "TUN", "FRA", "GBR", "USA", "ITA"];
  const rnd = (n) => Math.floor(Math.random() * n), pick = (a) => a[rnd(a.length)];
  const pad = (s, n) => (s + "<".repeat(n)).slice(0, n);
  const yymmdd = (t) => iso(t).slice(2).replace(/-/g, "");
  function build(sur, given, c, nat, pno, dob, sex, exp, pers) {
    const l1 = pad("P<" + pad(c, 3) + sur + "<<" + given.split(" ").join("<"), 44), p9 = pad(pno, 9), pr = pad(pers, 14);
    const body = p9 + compute(p9) + pad(nat, 3) + dob + compute(dob) + sex + exp + compute(exp) + pr + (pers ? compute(pr) : "<");
    return [l1, body + compute(compositeSource(body + "0"))];
  }
  function randomMrz() {
    const t = todayUTC(), c = pick(CTR);
    const pno = c === "EGY" ? pick([..."ABCDEFGHJKLMNPRSTUVWXYZ"]) + Array.from({ length: 8 }, () => rnd(10)).join("") : Array.from({ length: 8 }, () => pick([..."ABCDEFGHJKLMNPRSTUVWXYZ0123456789"])).join("");
    const dob = new Date(t - (365 + rnd(84 * 365)) * DAY), exp = new Date(+t + (30 + rnd(9 * 365)) * DAY);
    const pers = Math.random() < 0.5 ? Array.from({ length: 14 }, () => rnd(10)).join("") : "";
    return build(pick(SURN), pick(GIV) + (Math.random() < 0.5 ? " " + pick(GIV) : ""), c, c, pno, yymmdd(dob), pick(["M", "F"]), yymmdd(exp), pers);
  }
  const swap = (s, i, ch) => s.slice(0, i) + ch + s.slice(i + 1);
  const otherDigit = (d) => pick([..."0123456789"].filter((x) => x !== d));
  const TAMPER = {
    dob_digit: "تغيير رقم في تاريخ الميلاد", expiry_digit: "تغيير رقم في تاريخ الانتهاء (تمديد الصلاحية)",
    passport_digit: "تغيير رقم في رقم الجواز", recompute: "تزوير محترف: تغيير الميلاد وإعادة حساب أرقام التحقق",
  };
  function tamper([l1, l2], kind) {
    if (kind === "dob_digit" || kind === "expiry_digit") { const i = (kind === "dob_digit" ? 13 : 21) + pick([1, 5]); return [l1, swap(l2, i, otherDigit(l2[i]))]; }
    if (kind === "passport_digit") { const idx = [...Array(9).keys()].filter((i) => /\d/.test(l2[i])); const i = pick(idx); return [l1, swap(l2, i, otherDigit(l2[i]))]; }
    let s = swap(l2, 14, otherDigit(l2[14]));
    s = swap(s, 9, compute(s.slice(0, 9))); s = swap(s, 19, compute(s.slice(13, 19))); s = swap(s, 27, compute(s.slice(21, 27)));
    if (!/^<+$/.test(s.slice(28, 42))) s = swap(s, 42, compute(s.slice(28, 42)));
    return [l1, swap(s, 43, compute(compositeSource(s)))];
  }
  function samples() {
    const out = [{ label: "عينة ICAO الرسمية (Doc 9303)", line1: "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<", line2: "L898902C36UTO7408122F1204159ZE184226B<<<<<10" }];
    const [a, b] = randomMrz(); out.push({ label: "جواز وهمي سليم", line1: a, line2: b });
    for (const [k, lab] of Object.entries(TAMPER)) { const [x, y] = tamper(randomMrz(), k); out.push({ label: "متلاعب فيه: " + lab, line1: x, line2: y }); }
    return out;
  }

  G.MRZEngine = { check, samples, compute, randomMrz, isCountry: (c) => CODES.has(c) };
  if (typeof module !== "undefined") module.exports = G.MRZEngine;
})(typeof window !== "undefined" ? window : globalThis);
