/* Публичная часть: услуги, слоты, запись, проверка кодов */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var api = {
    url: function () { return localStorage.getItem("bk_api_url") || ""; },
    has: function () { return !!this.url(); }
  };

  var state = {
    config: null,
    service: null,
    date: null,
    time: null,
    code: null,        // {code,type,value}
    busySlots: {},     // { "YYYY-MM-DD": ["10:00", ...] }
    demo: false
  };

  /* ---------- Утилиты ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtDate(iso) {
    var d = new Date(iso + "T00:00:00");
    var dow = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][d.getDay()];
    return dow + ", " + d.getDate() + " " + ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"][d.getMonth()];
  }
  function money(v) {
    return Number(v) ? Number(v).toLocaleString("ru-RU") + " ₽" : "—";
  }
  function codeTypeLabel(t, value) {
    if (t === "cert_amount") return "сертификат на " + money(value);
    if (t === "cert_service") return "сертификат: «" + value + "»";
    if (t === "promo_percent") return "промокод: скидка " + value + "%";
    if (t === "promo_fixed") return "промокод: скидка " + money(value);
    return t;
  }
  async function callApi(action, params) {
    params = params || {};
    var q = new URLSearchParams(Object.assign({ action: action }, params));
    var res = await fetch(api.url() + "?" + q.toString());
    if (!res.ok) throw new Error("HTTP " + res.status);
    return await res.json();
  }

  /* ---------- Конфиг ---------- */
  function localConfig() {
    try { return JSON.parse(localStorage.getItem("bk_config") || "null"); } catch (e) { return null; }
  }
  function loadConfig() {
    if (api.has()) {
      return callApi("config").then(function (r) {
        if (r && r.ok && r.config) { return r.config; }
        throw new Error("bad config");
      }).catch(function () { state.demo = true; return localConfig() || defaultConfig(); });
    }
    state.demo = true;
    return Promise.resolve(localConfig() || defaultConfig());
  }
  function defaultConfig() {
    return {
      name: "Онлайн-запись",
      desc: "Выберите услугу и удобное время — запись занимает полминуты.",
      avatar: "М",
      phone: "",
      telegram: "",
      maps: "",
      footer: "",
      services: [
        { name: "Консультация", duration: 60, price: 2000 },
        { name: "Массаж, 60 мин", duration: 60, price: 3500 },
        { name: "Массаж, 90 мин", duration: 90, price: 4500 }
      ],
      weekly: { "0": { off: true }, "1": { off: false, from: "10:00", to: "19:00" }, "2": { off: false, from: "10:00", to: "19:00" }, "3": { off: false, from: "10:00", to: "19:00" }, "4": { off: false, from: "10:00", to: "19:00" }, "5": { off: false, from: "10:00", to: "19:00" }, "6": { off: true } },
      slotInterval: 60,
      daysAhead: 14
    };
  }

  function applyConfig(c) {
    state.config = c;
    document.title = c.name + " — онлайн-запись";
    $("masterName").textContent = c.name;
    $("masterDesc").textContent = c.desc;
    $("avatar").textContent = (c.avatar || "М").slice(0, 1);
    var tg = $("heroTelegram");
    if (c.telegram) { tg.href = /^https?:/.test(c.telegram) ? c.telegram : "https://t.me/" + String(c.telegram).replace("@", ""); tg.classList.remove("hidden"); }
    else tg.classList.add("hidden");
    var wa = $("heroWhatsapp");
    if (c.phone) { wa.href = "https://wa.me/" + c.phone.replace(/\D/g, ""); wa.classList.remove("hidden"); }
    else wa.classList.add("hidden");
    var ph = $("heroPhone");
    if (c.phone) { ph.href = "tel:" + c.phone.replace(/[^\d+]/g, ""); ph.classList.remove("hidden"); }
    else ph.classList.add("hidden");
    if (c.maps) {
      $("siteFooter").innerHTML = '<a href="' + esc(c.maps) + '" target="_blank" rel="noopener">Как нас найти на Яндекс Картах ↗</a>';
    }
    if (c.footer) {
      var f = document.createElement("p");
      f.textContent = c.footer;
      $("siteFooter").appendChild(f);
    }
    renderServices();
    renderServiceList();
  }

  /* ---------- Услуги ---------- */
  function renderServices() {
    var g = $("servicesGrid");
    g.innerHTML = (state.config.services || []).map(function (s, i) {
      return '<div class="card" data-i="' + i + '">' +
        '<div class="svc-name">' + esc(s.name) + '</div>' +
        '<div class="svc-dur">' + esc(s.duration) + ' мин</div>' +
        '<div class="svc-price">' + esc(s.price ? s.price + " ₽" : "по запросу") + '</div></div>';
    }).join("");
    Array.prototype.forEach.call(g.children, function (el) {
      el.addEventListener("click", function () { chooseService(+el.getAttribute("data-i")); });
    });
  }
  function renderServiceList() {
    var l = $("serviceList");
    l.innerHTML = (state.config.services || []).map(function (s, i) {
      return '<button class="btn btn-ghost pick" data-i="' + i + '" style="text-align:left;width:100%;margin:4px 0;border:1px solid var(--line);border-radius:12px;padding:12px 14px;background:var(--card)">' +
        '<b>' + esc(s.name) + '</b> <span class="muted">· ' + esc(s.duration) + ' мин · ' + esc(s.price ? s.price + " ₽" : "по запросу") + '</span></button>';
    }).join("");
    Array.prototype.forEach.call(l.children, function (el) {
      el.addEventListener("click", function () { chooseService(+el.getAttribute("data-i")); });
    });
  }

  function setStep(n) {
    ["stepService", "stepTime", "stepContact"].forEach(function (id, i) {
      $(id).classList.toggle("active", i + 1 === n);
    });
    Array.prototype.forEach.call(document.querySelectorAll("#stepsBar li"), function (li) {
      li.classList.toggle("active", +li.getAttribute("data-step") <= n);
    });
  }

  function chooseService(i) {
    var s = (state.config.services || [])[i];
    if (!s) return;
    state.service = s;
    $("chosenServiceLine").innerHTML = "<b>" + esc(s.name) + "</b> · " + esc(s.duration) + " мин · " + esc(s.price ? s.price + " ₽" : "по запросу");
    setStep(2);
    loadDays();
  }

  /* ---------- Слоты ---------- */
  function localSlots(days) {
    var out = [], d = new Date(), interval = Math.max(10, +state.config.slotInterval || 60);
    for (var i = 0; i < days; i++) {
      var dt = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i);
      var wd = String(dt.getDay());
      var w = state.config.weekly[wd];
      var daySlots = [];
      if (w && !w.off) {
        var from = w.from.split(":"), to = w.to.split(":");
        var start = dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
        var t0 = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), +from[0], +from[1]).getTime();
        var t1 = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate(), +to[0], +to[1]).getTime();
        for (var t = t0; t + 1 < t1; t += interval * 60000) {
          var x = new Date(t);
          daySlots.push(String(x.getHours()).padStart(2, "0") + ":" + String(x.getMinutes()).padStart(2, "0"));
        }
      }
      out.push({ date: start, slots: daySlots });
    }
    return out;
  }

  function loadDays() {
    var days = Math.min(60, Math.max(1, +state.config.daysAhead || 14));
    $("daysRow").innerHTML = "";
    $("slotsRow").innerHTML = '<span class="muted">Загружаю…</span>';
    var p = api.has()
      ? callApi("slots", { days: days }).then(function (r) {
          if (r && r.ok) return r.days;
          throw new Error("bad slots");
        }).catch(function () { return localSlots(days); })
      : Promise.resolve(localSlots(days));

    p.then(function (rows) {
      if (!rows.length) { $("slotsRow").innerHTML = '<span class="muted">Нет доступных дней.</span>'; return; }
      $("daysRow").innerHTML = rows.map(function (r, i) {
        var d = new Date(r.date + "T00:00:00");
        var full = d.getDay() === 0 ? 0 : d.getDay();
        var off = !r.slots.length;
        return '<div class="day' + (off ? " disabled" : "") + '" data-date="' + r.date + '">' +
          '<div class="dow">' + fmtDate(r.date).split(",")[0] + '</div>' +
          '<div class="dom">' + d.getDate() + '</div></div>';
      }).join("");
      Array.prototype.forEach.call($("daysRow").children, function (el) {
        if (el.classList.contains("disabled")) return;
        el.addEventListener("click", function () {
          Array.prototype.forEach.call($("daysRow").children, function (x) { x.classList.remove("selected"); });
          el.classList.add("selected");
          showSlots(el.getAttribute("data-date"), rows);
        });
      });
      var first = Array.prototype.filter.call($("daysRow").children, function (x) { return !x.classList.contains("disabled"); })[0];
      if (first) first.click(); else $("slotsRow").innerHTML = '<span class="muted">Свободного времени пока нет.</span>';
    });
  }

  function showSlots(date, rows) {
    var row = rows.filter(function (r) { return r.date === date; })[0];
    if (!row || !row.slots.length) { $("slotsRow").innerHTML = '<span class="muted">На этот день свободного времени нет.</span>'; return; }
    $("slotsRow").innerHTML = row.slots.map(function (t) {
      return '<button class="slot" data-t="' + t + '">' + t + '</button>';
    }).join("");
    Array.prototype.forEach.call($("slotsRow").children, function (el) {
      el.addEventListener("click", function () {
        Array.prototype.forEach.call($("slotsRow").children, function (x) { x.classList.remove("selected"); });
        el.classList.add("selected");
        state.date = date;
        state.time = el.getAttribute("data-t");
        $("chosenTimeLine").innerHTML = "<b>" + esc(state.service.name) + "</b> · " + fmtDate(date) + " в <b>" + esc(state.time) + "</b>";
        setStep(3);
      });
    });
  }

  /* ---------- Промокод при записи ---------- */
  function checkCodeInput(code) {
    code = (code || "").trim().toUpperCase();
    var st = $("codeStatus");
    state.code = null;
    if (!code) { st.textContent = ""; st.className = "code-status"; return Promise.resolve(); }
    if (!api.has()) {
      st.textContent = "Проверка кода доступна после подключения бэкенда.";
      st.className = "code-status";
      return Promise.resolve();
    }
    return callApi("validate", { code: code }).then(function (r) {
      if (r && r.ok && r.valid) {
        state.code = { code: code, type: r.type, value: r.value };
        st.textContent = "✓ " + codeTypeLabel(r.type, r.value) + (r.expires ? " · до " + r.expires : "");
        st.className = "code-status ok";
      } else {
        st.textContent = "Код не найден или уже использован.";
        st.className = "code-status bad";
      }
    }).catch(function () {
      st.textContent = "Не удалось проверить код.";
      st.className = "code-status bad";
    });
  }

  /* ---------- Отправка записи ---------- */
  function bookingMessage() {
    var c = state.config;
    return "Здравствуйте! Хочу записаться:\n" +
      "• Услуга: " + state.service.name + " (" + state.service.duration + " мин)\n" +
      "• Дата: " + fmtDate(state.date) + ", время: " + state.time + "\n" +
      "• Имя: " + $("fName").value.trim() + "\n" +
      "• Контакт: " + $("fContact").value.trim() +
      ($("fNote").value.trim() ? "\n• Комментарий: " + $("fNote").value.trim() : "") +
      (state.code ? "\n• Код: " + state.code.code : "");
  }

  function submitBooking(ev) {
    ev.preventDefault();
    if (!state.date || !state.time) return;
    var btn = $("submitBooking");
    var err = $("bookingError");
    err.classList.add("hidden");
    btn.disabled = true;
    btn.textContent = "Отправляю…";

    var payload = {
      name: $("fName").value.trim(),
      contact: $("fContact").value.trim(),
      note: $("fNote").value.trim(),
      service: state.service.name,
      duration: state.service.duration,
      date: state.date,
      time: state.time,
      code: state.code ? state.code.code : ""
    };

    var finish = function (usedCodeNote) {
      var st = state.code ? "Код применён: " + codeTypeLabel(state.code.type, state.code.value) + ". " : "";
      $("successText").innerHTML = "<b>" + esc(state.service.name) + "</b> — " + esc(fmtDate(state.date)) + " в <b>" + esc(state.time) + "</b>.<br>" + esc(st) + "Если планы изменятся, свяжитесь со мной заранее.";
      var m = encodeURIComponent(bookingMessage());
      if (state.config.telegram) $("successCodeNote").innerHTML = 'Если что-то пошло не так — <a target="_blank" rel="noopener" href="' + esc(/^https?:/.test(state.config.telegram) ? state.config.telegram : "https://t.me/" + String(state.config.telegram).replace("@", "")) + '">напишите мне в Telegram</a>.';
      btn.disabled = false;
      btn.textContent = "Записаться";
      $("successOverlay").classList.remove("hidden");
      // Сброс формы
      state.date = null; state.time = null; state.code = null;
      $("bookingForm").reset();
      $("codeStatus").textContent = ""; $("codeStatus").className = "code-status";
      setStep(1);
      loadDays();
    };

    if (api.has()) {
      fetch(api.url(), {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "book", payload: payload })
      }).then(function (r) { return r.json(); }).then(function (r) {
        if (r && r.ok) finish(); else throw new Error(r && r.error || "error");
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = "Записаться";
        err.textContent = "Не удалось отправить запись. Напишите мне напрямую — ссылка в шапке страницы.";
        err.classList.remove("hidden");
      });
    } else {
      // Демо-режим: без бэкенда даём готовое сообщение мастеру
      finish();
    }
  }

  /* ---------- Проверка сертификата ---------- */
  function runCheck() {
    var code = $("checkCode").value.trim().toUpperCase();
    var out = $("checkResult");
    out.classList.remove("hidden", "ok", "bad");
    if (!code) { out.textContent = "Введите код."; out.classList.add("bad"); return; }
    if (!api.has()) {
      out.textContent = "Проверка кода доступна после подключения бесплатного бэкенда (инструкция в архиве).";
      return;
    }
    out.textContent = "Проверяю…";
    callApi("validate", { code: code }).then(function (r) {
      if (r && r.ok && r.valid) {
        out.textContent = "✓ " + codeTypeLabel(r.type, r.value) + (r.expires ? " · действует до " + r.expires : "") + (r.usesLeft ? " · применений осталось: " + r.usesLeft : "");
        out.classList.add("ok");
      } else {
        out.textContent = "Такого кода нет, срок истёк или он уже использован.";
        out.classList.add("bad");
      }
    }).catch(function () {
      out.textContent = "Не удалось проверить код — сервис недоступен.";
      out.classList.add("bad");
    });
  }

  /* ---------- Навешивание событий ---------- */
  $("backToService").addEventListener("click", function () { setStep(1); });
  $("backToTime").addEventListener("click", function () { setStep(2); });
  $("bookingForm").addEventListener("submit", submitBooking);
  $("fCode").addEventListener("input", function () {
    clearTimeout($("fCode")._t);
    $("fCode")._t = setTimeout(function () { checkCodeInput($("fCode").value); }, 500);
  });
  $("fCode").addEventListener("change", function () { checkCodeInput($("fCode").value); });
  $("checkBtn").addEventListener("click", runCheck);
  $("checkCode").addEventListener("keydown", function (e) { if (e.key === "Enter") runCheck(); });
  $("successClose").addEventListener("click", function () { $("successOverlay").classList.add("hidden"); });

  /* ---------- Старт ---------- */
  loadConfig().then(applyConfig);

  window.__bk = { state: state, api: api };
})();
