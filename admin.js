/* Админ-панель: настройка страницы, расписания, услуг; выдача сертификатов и промокодов */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };
  var url = localStorage.getItem("bk_api_url") || "";
  var pin = "";
  var codesCache = [];

  function apiUrl() { return localStorage.getItem("bk_api_url") || ""; }
  function hasApi() { return !!apiUrl(); }

  function show(t, ok) {
    t.classList.remove("hidden");
    if (ok) setTimeout(function () { t.classList.add("hidden"); }, 2200);
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function money(v) { return Number(v) ? Number(v).toLocaleString("ru-RU") + " ₽" : "—"; }
  function typeLabel(t, value) {
    if (t === "cert_amount") return "Сертификат " + money(value);
    if (t === "cert_service") return "Сертификат: " + value;
    if (t === "promo_percent") return "Промокод −" + value + "%";
    if (t === "promo_fixed") return "Промокод −" + money(value);
    return t;
  }
  async function hash(s) {
    var b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
    return Array.from(new Uint8Array(b)).map(function (x) { return x.toString(16).padStart(2, "0"); }).join("");
  }
  function post(payload) {
    return fetch(apiUrl(), {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(Object.assign({ pin: pin }, payload))
    }).then(function (r) { return r.json(); });
  }
  function get(action, params) {
    var q = new URLSearchParams(Object.assign({ action: action }, params || {}));
    return fetch(apiUrl() + "?" + q.toString()).then(function (r) { return r.json(); });
  }

  /* ============ Вход ============ */
  function tryLogin(value) {
    $("adminLoginError").classList.add("hidden");
    if (hasApi()) {
      post({ action: "auth", newPin: "" }).then(function (r) {
        if (r && r.ok) { pin = value; openPanel(); }
        else if (r && r.setupRequired) {
          // Первый вход: задаём PIN
          post({ action: "auth", newPin: value }).then(function (r2) {
            if (r2 && r2.ok) { pin = value; openPanel(); }
            else { $("adminLoginError").textContent = "Не удалось задать PIN."; $("adminLoginError").classList.remove("hidden"); }
          });
        } else {
          $("adminLoginError").textContent = "Неверный PIN или нет связи с бэкендом.";
          $("adminLoginError").classList.remove("hidden");
        }
      }).catch(function () {
        $("adminLoginError").textContent = "Нет связи с бэкендом. Проверьте URL в настройках.";
        $("adminLoginError").classList.remove("hidden");
      });
    } else {
      // Демо-режим: PIN хранится локально
      var saved = localStorage.getItem("bk_pin_hash");
      if (!saved) {
        hash(value).then(function (h) { localStorage.setItem("bk_pin_hash", h); pin = value; openPanel(); });
      } else {
        hash(value).then(function (h) {
          if (h === saved) { pin = value; openPanel(); }
          else { $("adminLoginError").textContent = "Неверный PIN."; $("adminLoginError").classList.remove("hidden"); }
        });
      }
    }
  }
  function openPanel() {
    $("adminLogin").classList.add("hidden");
    $("adminPanel").classList.remove("hidden");
    loadSettings(); renderServicesAdmin(); renderSchedule(); refreshCodes(); refreshBookings();
  }

  $("adminLoginBtn").addEventListener("click", function () {
    var v = $("adminPin").value.trim();
    if (v) tryLogin(v);
  });
  $("adminPin").addEventListener("keydown", function (e) { if (e.key === "Enter" && $("adminPin").value.trim()) tryLogin($("adminPin").value.trim()); });
  $("adminExit").addEventListener("click", function () { location.hash = ""; location.reload(); });

  /* ============ Вкладки ============ */
  Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
    t.addEventListener("click", function () {
      Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (x) { x.classList.remove("active"); });
      Array.prototype.forEach.call(document.querySelectorAll(".tabpane"), function (x) { x.classList.remove("active"); });
      t.classList.add("active");
      $("tab-" + t.getAttribute("data-tab")).classList.add("active");
    });
  });

  /* ============ Генерация кодов ============ */
  function randomCode() {
    var abc = "3456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    var part = function (n) {
      var s = ""; for (var i = 0; i < n; i++) s += abc[Math.floor(Math.random() * abc.length)];
      return s;
    };
    return part(4) + "-" + part(4);
  }

  $("genType").addEventListener("change", function () {
    var t = $("genType").value;
    $("genAmountWrap").classList.toggle("hidden", !(t === "cert_amount" || t === "promo_fixed"));
    $("genServiceWrap").classList.toggle("hidden", t !== "cert_service");
    $("genPercentWrap").classList.toggle("hidden", t !== "promo_percent");
  });

  function fillServiceSelect() {
    var cfg = localCfg();
    var sel = $("genService");
    sel.innerHTML = (cfg.services || []).map(function (s) { return '<option>' + esc(s.name) + '</option>'; }).join("");
  }
  function localCfg() {
    try { return JSON.parse(localStorage.getItem("bk_config") || "null") || {}; } catch (e) { return {}; }
  }

  $("genBtn").addEventListener("click", function () {
    var t = $("genType").value;
    var value = t === "cert_service" ? $("genService").value
      : t === "promo_percent" ? +$("genPercent").value
      : +$("genAmount").value;
    var count = Math.max(1, +$("genCount").value || 1);
    var expires = $("genExpires").value;
    var uses = Math.max(1, +$("genUses").value || 1);
    if (hasApi()) {
      $("genBtn").disabled = true;
      post({ action: "createCodes", payload: { type: t, value: value, count: count, expires: expires, uses: uses } }).then(function (r) {
        $("genBtn").disabled = false;
        if (r && r.ok) { $("genResult").textContent = "Готово: создано кодов — " + r.count + "."; refreshCodes(); }
        else { $("genResult").textContent = "Ошибка: " + ((r && r.error) || "неизвестная"); }
      }).catch(function () { $("genBtn").disabled = false; $("genResult").textContent = "Нет связи с бэкендом."; });
    } else {
      // Демо: только на этом устройстве
      var list = JSON.parse(localStorage.getItem("bk_codes") || "[]");
      for (var i = 0; i < count; i++) {
        list.unshift({ code: randomCode(), type: t, value: value, expires: expires, uses: uses, used: 0 });
      }
      localStorage.setItem("bk_codes", JSON.stringify(list));
      $("genResult").textContent = "Демо-режим: коды сохранены только на этом устройстве. Подключите бэкенд, чтобы коды работали у клиентов.";
      refreshCodes();
    }
  });

  function renderCodes() {
    var filter = ($("codesFilter").value || "").toUpperCase();
    var tb = $("codesTable").querySelector("tbody");
    tb.innerHTML = codesCache.filter(function (c) { return !filter || c.code.indexOf(filter) >= 0; }).map(function (c, i) {
      var st = c.used >= c.uses ? '<span class="badge used">использован</span>'
        : (c.expires && new Date(c.expires + "T23:59:59") < new Date() ? '<span class="badge expired">истёк</span>'
        : '<span class="badge active">активен</span>');
      var print = (c.type === "cert_amount" || c.type === "cert_service")
        ? '<button class="btn btn-mini btn-ghost cert-print" data-i="' + i + '">сертификат 🖨</button>' : "";
      return '<tr><td class="mono">' + esc(c.code) + '</td><td>' + esc(typeLabel(c.type, c.value)) + '</td>' +
        '<td>' + esc(c.expires || "—") + '</td><td>' + (c.used || 0) + '/' + (c.uses || 1) + '</td><td>' + st + '</td>' +
        '<td>' + print + '</td></tr>';
    }).join("");
    Array.prototype.forEach.call(tb.querySelectorAll(".cert-print"), function (b) {
      b.addEventListener("click", function () { showCert(codesCache.filter(function (c) { return !filter || c.code.indexOf(filter) >= 0; })[+b.getAttribute("data-i")]); });
    });
  }
  function refreshCodes() {
    fillServiceSelect();
    if (hasApi()) {
      post({ action: "listCodes" }).then(function (r) {
        if (r && r.ok) { codesCache = r.codes || []; renderCodes(); }
      }).catch(function () {});
    } else {
      codesCache = JSON.parse(localStorage.getItem("bk_codes") || "[]");
      renderCodes();
    }
  }
  $("codesFilter").addEventListener("input", renderCodes);
  $("codesExport").addEventListener("click", function () {
    var rows = [["Код", "Тип", "Значение", "Действует до", "Применений", "Использовано"]];
    codesCache.forEach(function (c) { rows.push([c.code, c.type, c.value, c.expires || "", c.uses || 1, c.used || 0]); });
    var csv = "\ufeff" + rows.map(function (r) { return r.join(";"); }).join("\n");
    var a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "codes.csv";
    a.click();
  });

  /* ============ Сертификат на печать ============ */
  function showCert(c) {
    if (!c) return;
    var cfg = localCfg();
    $("certBrandName").textContent = cfg.name || "Онлайн-запись";
    if (c.type === "cert_service") {
      $("certTitle").textContent = "Подарочный сертификат";
      $("certValue").textContent = "«" + c.value + "»";
    } else {
      $("certTitle").textContent = "Подарочный сертификат";
      $("certValue").textContent = money(c.value);
    }
    $("certCode").textContent = c.code;
    $("certMeta").textContent = "Неименованный сертификат · Действителен до " + (c.expires || "—") + " · Предъявите код при записи";
    $("certOverlay").classList.remove("hidden");
  }
  $("certPrint").addEventListener("click", function () { window.print(); });
  $("certClose").addEventListener("click", function () { $("certOverlay").classList.add("hidden"); });

  /* ============ Записи ============ */
  function refreshBookings() {
    if (hasApi()) {
      post({ action: "listBookings" }).then(function (r) {
        if (r && r.ok) renderBookings(r.bookings || []);
      }).catch(function () {});
    } else {
      renderBookings(JSON.parse(localStorage.getItem("bk_bookings") || "[]"));
    }
  }
  function renderBookings(list) {
    var tb = $("bookingsTable").querySelector("tbody");
    tb.innerHTML = list.length ? list.map(function (b) {
      return '<tr><td>' + esc(b.date) + '</td><td>' + esc(b.time) + '</td><td>' + esc(b.name) + '</td><td>' + esc(b.contact) + '</td>' +
        '<td>' + esc(b.service) + '</td><td class="mono">' + esc(b.code || "—") + '</td><td>' + esc(b.note || "") + '</td>' +
        '<td><button class="btn btn-mini btn-ghost bkm-cancel" data-id="' + esc(b.id) + '">отменить</button></td></tr>';
    }).join("") : '<tr><td colspan="8" class="muted">Пока нет записей.</td></tr>';
    Array.prototype.forEach.call(tb.querySelectorAll(".bkm-cancel"), function (b) {
      b.addEventListener("click", function () {
        if (!confirm("Отменить эту запись? Слот снова станет свободным.")) return;
        if (hasApi()) {
          post({ action: "cancelBooking", payload: { id: b.getAttribute("data-id") } }).then(function (r) { if (r && r.ok) refreshBookings(); });
        } else {
          var list2 = JSON.parse(localStorage.getItem("bk_bookings") || "[]").filter(function (x) { return x.id !== b.getAttribute("data-id"); });
          localStorage.setItem("bk_bookings", JSON.stringify(list2));
          refreshBookings();
        }
      });
    });
  }
  $("bookingsRefresh").addEventListener("click", refreshBookings);

  /* ============ Услуги ============ */
  function renderServicesAdmin() {
    var cfg = localCfg();
    var box = $("servicesAdmin");
    box.innerHTML = (cfg.services || []).map(function (s, i) {
      return '<div class="svc-row" data-i="' + i + '">' +
        '<input type="text" class="sv-name" value="' + esc(s.name) + '" placeholder="Название" />' +
        '<input type="number" class="sv-dur" value="' + esc(s.duration) + '" placeholder="Минут" min="5" />' +
        '<input type="number" class="sv-price" value="' + esc(s.price || 0) + '" placeholder="Цена ₽" min="0" />' +
        '<input type="text" class="sv-note" value="" placeholder="" style="display:none" />' +
        '<button class="btn btn-mini btn-ghost sv-del">✕</button></div>';
    }).join("");
    Array.prototype.forEach.call(box.querySelectorAll(".sv-del"), function (b) {
      b.addEventListener("click", function () {
        b.parentElement.remove();
        if (!box.children.length) addServiceRow();
      });
    });
  }
  function addServiceRow() {
    var box = $("servicesAdmin");
    var row = document.createElement("div");
    row.className = "svc-row";
    row.innerHTML = '<input type="text" class="sv-name" placeholder="Название" />' +
      '<input type="number" class="sv-dur" placeholder="Минут" min="5" />' +
      '<input type="number" class="sv-price" placeholder="Цена ₽" min="0" />' +
      '<input type="text" style="display:none" />' +
      '<button class="btn btn-mini btn-ghost sv-del">✕</button>';
    row.querySelector(".sv-del").addEventListener("click", function () {
      row.remove();
      if (!box.children.length) addServiceRow();
    });
    box.appendChild(row);
  }
  $("addService").addEventListener("click", addServiceRow);
  $("saveServices").addEventListener("click", function () {
    var services = [];
    Array.prototype.forEach.call($("servicesAdmin").querySelectorAll(".svc-row"), function (row) {
      var name = row.querySelector(".sv-name").value.trim();
      var dur = +row.querySelector(".sv-dur").value || 30;
      var price = +row.querySelector(".sv-price").value || 0;
      if (name) services.push({ name: name, duration: dur, price: price });
    });
    saveConfigField("services", services, $("servicesSaved"));
  });

  /* ============ Расписание ============ */
  var DOW = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
  function renderSchedule() {
    var cfg = localCfg();
    $("slotInterval").value = cfg.slotInterval || 60;
    $("daysAhead").value = cfg.daysAhead || 14;
    var box = $("weeklyHours");
    box.innerHTML = [1, 2, 3, 4, 5, 6, 0].map(function (d) {
      var w = cfg.weekly[d] || { off: true };
      return '<div class="hours-row" data-d="' + d + '">' +
        '<b>' + DOW[d] + '</b>' +
        '<input type="time" class="hr-from" value="' + esc(w.from || "10:00") + '" />' +
        '<input type="time" class="hr-to" value="' + esc(w.to || "19:00") + '" />' +
        '<label class="off-label"><input type="checkbox" class="hr-off"' + (w.off ? " checked" : "") + ' /> выходной</label></div>';
    }).join("");
  }
  $("saveSchedule").addEventListener("click", function () {
    var weekly = {};
    Array.prototype.forEach.call($("weeklyHours").querySelectorAll(".hours-row"), function (r) {
      weekly[r.getAttribute("data-d")] = {
        off: r.querySelector(".hr-off").checked,
        from: r.querySelector(".hr-from").value,
        to: r.querySelector(".hr-to").value
      };
    });
    var cfg = localCfg();
    saveConfigFields({ weekly: weekly, slotInterval: +$("slotInterval").value || 60, daysAhead: +$("daysAhead").value || 14 }, $("scheduleSaved"));
  });

  /* ============ Настройки ============ */
  function loadSettings() {
    var cfg = localCfg();
    $("setName").value = cfg.name || "";
    $("setDesc").value = cfg.desc || "";
    $("setAvatar").value = cfg.avatar || "";
    $("setPhone").value = cfg.phone || "";
    $("setTelegram").value = cfg.telegram || "";
    $("setMaps").value = cfg.maps || "";
    $("setFooter").value = cfg.footer || "";
    $("setApiUrl").value = apiUrl();
  }
  function collectSettings() {
    return {
      name: $("setName").value.trim(),
      desc: $("setDesc").value.trim(),
      avatar: ($("setAvatar").value || "М").slice(0, 1),
      phone: $("setPhone").value.trim(),
      telegram: $("setTelegram").value.trim(),
      maps: $("setMaps").value.trim(),
      footer: $("setFooter").value.trim()
    };
  }
  function saveConfigFields(fields, noteEl) {
    if (hasApi()) {
      post({ action: "saveConfig", payload: fields }).then(function (r) {
        if (r && r.ok) { show(noteEl, true); loadPublic(); }
      }).catch(function () { alert("Нет связи с бэкендом."); });
    } else {
      var cfg = localCfg();
      Object.assign(cfg, fields);
      localStorage.setItem("bk_config", JSON.stringify(cfg));
      show(noteEl, true);
      loadPublic();
    }
  }
  function saveConfigField(k, v, noteEl) { var f = {}; f[k] = v; saveConfigFields(f, noteEl); }
  $("saveSettings").addEventListener("click", function () { saveConfigFields(collectSettings(), $("settingsSaved")); });
  $("saveApi").addEventListener("click", function () {
    var u = $("setApiUrl").value.trim();
    localStorage.setItem("bk_api_url", u);
    show($("apiSaved"), true);
    url = u;
    if (u) $("genResult").textContent = "URL сохранён. Обновите страницу (F5), чтобы подключиться к бэкенду.";
  });

  function loadPublic() {
    // Перезагружаем публичную часть: проще всего перезагрузить страницу — но без перезагрузки админка закроется;
    // поэтому тихо обновляем через app.js-состояние, если оно доступно.
    if (window.__bk && window.__bk.state && window.__bk.state.config) {
      var merged = Object.assign({}, localCfg());
      if (hasApi()) {
        get("config").then(function (r) {
          if (r && r.ok && r.config) merged = r.config;
          window.__bk.state.config = merged;
        }).catch(function () {});
      } else {
        window.__bk.state.config = merged;
      }
    }
  }

  /* Показ админки по хэшу */
  function route() {
    if (location.hash === "#admin") {
      $("public").classList.add("hidden");
      $("admin").classList.remove("hidden");
    } else {
      $("public").classList.remove("hidden");
      $("admin").classList.add("hidden");
    }
  }
  window.addEventListener("hashchange", route);
  route();
})();
