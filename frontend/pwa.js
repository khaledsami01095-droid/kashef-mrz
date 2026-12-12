"use strict";
(() => {
  const state = document.querySelector("#offline-status"), button = document.querySelector("#install-app");
  if (!("serviceWorker" in navigator)) { state.textContent = "التشغيل دون إنترنت غير مدعوم في المتصفح الحالي."; return; }
  let prompt = null;
  window.addEventListener("beforeinstallprompt", event => {
    event.preventDefault(); prompt = event; button.hidden = false;
  });
  button.addEventListener("click", async () => {
    if (!prompt) return;
    const current = prompt; prompt = null; button.hidden = true; await current.prompt();
  });
  window.addEventListener("appinstalled", () => { button.hidden = true; });
  navigator.serviceWorker.register("./sw.js").then(reg => {
    const ready = () => { state.textContent = "جاهز للعمل بدون إنترنت، بما في ذلك قراءة الصور. للتثبيت افتح قائمة كروم لو زر التثبيت مش ظاهر."; };
    const stateFor = worker => {
      if (!worker) return;
      const update = () => {
        if (worker.state === "activated") ready();
        if (worker.state === "redundant" && !reg.active) state.textContent = "ملفات القراءة لسه ما اكتملتش. اتصل بالإنترنت وحدّث الصفحة.";
      };
      worker.addEventListener("statechange",update); update();
    };
    if (reg.active?.state === "activated") ready();
    else stateFor(reg.installing || reg.waiting);
    reg.addEventListener("updatefound",() => stateFor(reg.installing));
  }).catch(() => { state.textContent = "تعذّر تجهيز وضع بدون إنترنت. جرّب تحديث الصفحة."; });
})();
