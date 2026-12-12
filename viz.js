"use strict";
(function (G) {
  const SPEC = [
    ["passport_no", "رقم الجواز", /(?:passport|document)\s*(?:no\.?|number|n[°º])|رقم\s*(?:جواز\s*السفر|الجواز)|(?:n[°ºo]|num[eé]ro)\s*(?:du|de)?\s*passeport|passeport\s*(?:n[°ºo]|num[eé]ro)|n(?:[úu]mero|[°ºo])\s*(?:de\s*)?pasaporte|passnummer|reisepassnummer/iu, "number"],
    ["surname", "اسم العائلة", /\b(?:surname|family\s*name|last\s*name|apellidos?|(?:familien|nach)name|nom)\b|(?:اسم\s*العائلة|اللقب)/iu, "name"],
    ["given_names", "الأسماء الأولى", /\b(?:given\s*names?|first\s*names?|forenames?|pr[eé]noms?|nombres?|vornamen?)\b|(?:الأسماء\s*الأولى|الاسم\s*الأول)/iu, "name"],
    ["full_name", "الاسم الكامل", /\b(?:full\s*(?:name|nes)|nom\s*complet|nombre\s*completo)\b|الاسم\s*الكامل/iu, "name"],
    ["dob", "تاريخ الميلاد", /\b(?:date\s*of\s*birth|birth\s*date|date\s*de\s*naissance|fecha\s*de\s*nacimiento|geburtsdatum)\b|تاريخ\s*(?:الميلاد|الولادة)/iu, "date"],
    ["expiry", "تاريخ الانتهاء", /\b(?:date\s*of\s*expir[yea](?:tion)?|expir(?:y|ation)\s*date|valid\s*until|date\s*d['’ ]\s*expiration|fecha\s*de\s*(?:caducidad|vencimiento)|g[üu]ltig\s*bis|ablaufdatum)\b|تاريخ\s*(?:الا?نتهاء|انتهاء\s*الصلاحية)/iu, "date"],
  ];
  const MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
  function iso(y, m, d) {
    y = Number(y); m = Number(m); d = Number(d);
    if (y < 1800 || y > 2199 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? dt.toISOString().slice(0, 10) : null;
  }
  function norm(value, type) {
    const s = String(value || "").replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 0x6f0)).trim().toUpperCase();
    if (type === "number") {
      const n = s.replace(/\s+/g, "");
      return /^(?=.*\d)[A-Z0-9]{5,9}$/.test(n) ? n : null;
    }
    if (type === "name") {
      const n = s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (!/^[A-Z][A-Z .'<’-]*[A-Z]$/.test(n)) return null;
      return n.replace(/['’]/g, "").replace(/[ .<\-]+/g, " ");
    }
    let a = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (a) return iso(a[1], a[2], a[3]);
    a = s.match(/^(\d{1,2})[\s./-]+([A-Z]{3})[\s./-]+(\d{4})$/);
    if (a) return iso(a[3], MONTHS.indexOf(a[2]) + 1, a[1]);
    a = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (!a || (Number(a[1]) <= 12 && Number(a[2]) <= 12 && Number(a[1]) !== Number(a[2]))) return null;
    return Number(a[2]) > 12 ? iso(a[3], a[1], a[2]) : iso(a[3], a[2], a[1]);
  }
  function extract(data) {
    const candidates = {};
    function add(key, raw, confidence, type) {
      const canonical = norm(raw, type);
      if (!canonical && !(type === "name" && /^\p{Script=Arabic}+(?:[\s\p{Script=Arabic}])*$/u.test(raw))) return;
      (candidates[key] ??= []).push({raw, confidence, canonical});
    }
    const lines = (data?.blocks || []).flatMap(b => (b.paragraphs || []).flatMap(p =>
      (p.lines || []).map((line, index) => ({...line, next: p.lines[index + 1]}))))
      .filter(l => l.text?.trim() && !/[<>]/.test(l.text));
    const isLabel = value => SPEC.some(([, , pattern]) => pattern.test(value));
    for (const l of lines) for (const [key,, pattern,type] of SPEC) {
      const lineText = l.text.trim(), m = pattern.exec(lineText);
      if (!m) continue;
      // "Nom complet"/"Nombre completo" is one full-name label, not a surname/forename.
      if ((key === "surname" || key === "given_names") && SPEC[3][2].test(lineText)) continue;
      const inline = lineText.slice(m.index + m[0].length).replace(/^[\s:./–-]+/, "").trim();
      if (m.index === 0 && !isLabel(inline)) add(key, inline, l.confidence ?? 0, type);
      const box = l.bbox;
      if (!box) {
        if (!inline && l.next && !isLabel(l.next.text)) add(key, l.next.text.trim(), l.next.confidence ?? 0, type);
        continue;
      }
      const h = Math.max(8, box.y1 - box.y0);
      // In bilingual headers several labels may belong to one OCR line. Anchor
      // the value to the start word of the matched label, not the whole line.
      let matchedBox = box;
      if (l.words?.length) {
        const offset = lineText.slice(0, m.index).trim().split(/\s+/).filter(Boolean).length;
        if (l.words[offset]?.bbox) matchedBox = l.words[offset].bbox;
      }
      const nearby = lines.flatMap(v => {
        if (v === l || !v.bbox || isLabel(v.text)) return [];
        const b = v.bbox, dy = b.y0 - box.y0;
        if (dy < h * 0.35 || dy > h * 3.2) return [];
        const dx = Math.min(Math.abs(b.x0 - matchedBox.x0), Math.abs(b.x1 - matchedBox.x1));
        if (dx > h * 3.5) return [];
        let raw = v.text.trim(), confidence = v.confidence ?? 0;
        if (key === "full_name" && b.x0 >= matchedBox.x0 - h * 2 && norm(raw,type)) {
          const rest = lines.filter(z => z !== v && z.bbox && z.bbox.x0 > b.x0 && Math.abs(z.bbox.y0 - b.y0) < h * 0.5 && z.bbox.x0 - b.x1 < h * 4 && norm(z.text.trim(),type)).sort((q,w)=>q.bbox.x0-w.bbox.x0);
          if (rest.length) { raw += " " + rest[0].text.trim(); confidence = Math.min(confidence, rest[0].confidence ?? 0); }
        }
        if (!norm(raw,type) && !(type === "name" && /^\p{Script=Arabic}+[\s\p{Script=Arabic}]*$/u.test(raw))) return [];
        return [{raw, confidence, rank: dx + dy * 0.4}];
      }).sort((x,y)=>x.rank-y.rank);
      if (nearby.length && (!nearby[1] || nearby[1].rank - nearby[0].rank > h * 0.55))
        add(key, nearby[0].raw, nearby[0].confidence, type);
    }
    return combine(candidates, true);
  }
  function combine(readings, alreadyGrouped = false) {
    const result = {};
    const source = alreadyGrouped ? readings : Object.fromEntries(SPEC.map(([key]) =>
      [key, readings.map(r => r?.[key]).filter(Boolean)]));
    for (const [key, values] of Object.entries(source)) {
      const ordered = [...values].sort((a,b)=>(!!b.canonical - !!a.canonical) || b.confidence - a.confidence);
      const best = ordered[0];
      if (!best) continue;
      if (best.canonical && ordered.some(v => v.canonical && v.canonical !== best.canonical && v.confidence >= 65)) continue;
      result[key] = best;
    }
    return result;
  }
  function compare(readings, fields, uncertainMRZ = false) {
    const rows = SPEC.filter(([key]) => key === "full_name" ? !!readings?.full_name
      : !readings?.full_name || !["surname","given_names"].includes(key) || !!readings?.[key])
      .map(([key, label, , type]) => {
      const viz = readings?.[key], mrz = key === "full_name"
        ? [fields?.given_names, fields?.surname].filter(Boolean).join(" ") : fields?.[key] || "";
      const left = norm(viz?.raw, type), right = norm(mrz, type);
      const reverse = key === "full_name" ? norm([fields?.surname,fields?.given_names].filter(Boolean).join(" "),type) : null;
      let status = "unread";
      if (!uncertainMRZ && right && (viz?.confidence >= 70)) {
        if (left && (left === right || left === reverse)) status = "match";
        else if (type === "name" && viz.raw) status = "review";
        else if (left && viz.confidence >= 85) status = "different";
      }
      return {key, label, status, viz: viz?.raw || "", mrz};
    });
    // Do not invent separate printed fields. A full-name match can, however,
    // show which exact segments were aligned against the two MRZ name fields.
    if (rows.some(row => row.key === "full_name" && row.status === "match")) {
      for (const [key,label] of [["given_names","الأسماء الأولى"],["surname","اسم العائلة"]]) {
        if (!rows.some(row => row.key === key) && fields?.[key]) {
          const value = norm(fields[key],"name");
          if (value) rows.push({key,label,status:"match",viz:value,mrz:fields[key],derivedFromFullName:true});
        }
      }
    }
    return rows;
  }
  G.KashefVIZ = { extract, compare, combine };
})(typeof globalThis === "object" ? globalThis : window);
