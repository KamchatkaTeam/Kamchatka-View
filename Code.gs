/**
 * Бэкенд для сайта онлайн-записи на Google Apps Script.
 * Хранилище — таблица Google Sheets (листы: Config, Services, Codes, Bookings).
 *
 * Установка:
 * 1. Создайте новую таблицу на sheets.google.com
 * 2. Расширения → Apps Script → вставьте весь этот файл → сохраните
 * 3. Deploy (Развернуть) → New deployment (Новое развёртывание) → тип: Web app
 *    Execute as (Выполнять как): Me
 *    Who has access (Кто имеет доступ): Anyone
 * 4. Скопируйте URL вида https://script.google.com/macros/s/.../exec
 * 5. На сайте: откройте ссылку-сайт с #admin → Настройки → вставьте URL → Сохранить
 * 6. Обновите страницу сайта (F5)
 *
 * Внимание: не публикуйте ссылку на админ-действия — PIN проверяется на сервере.
 */

var SHEETS = { config: "Config", services: "Services", codes: "Codes", bookings: "Bookings" };
var DOW = ["0", "1", "2", "3", "4", "5", "6"];

function onOpen() {
  SpreadsheetApp.getUi().createMenu("Запись").addItem("Подготовить таблицу", "initSheets").addToUi();
}

function initSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(ss, SHEETS.config, ["key", "value"]);
  ensureSheet_(ss, SHEETS.services, ["name", "duration", "price"]);
  ensureSheet_(ss, SHEETS.codes, ["code", "type", "value", "expires", "uses", "used", "created"]);
  ensureSheet_(ss, SHEETS.bookings, ["id", "created", "date", "time", "service", "duration", "name", "contact", "note", "code"]);
  // Начальные настройки, если пусто
  var cfg = readConfig_();
  var defaults = {
    name: "Онлайн-запись",
    desc: "Выберите услугу и удобное время — запись занимает полминуты.",
    avatar: "М",
    phone: "", telegram: "", maps: "", footer: "",
    slotInterval: 60, daysAhead: 14,
    services: '[{"name":"Консультация","duration":60,"price":2000},{"name":"Массаж, 60 мин","duration":60,"price":3500},{"name":"Массаж, 90 мин","duration":90,"price":4500}]',
    weekly: '{"0":{"off":true},"1":{"off":false,"from":"10:00","to":"19:00"},"2":{"off":false,"from":"10:00","to":"19:00"},"3":{"off":false,"from":"10:00","to":"19:00"},"4":{"off":false,"from":"10:00","to":"19:00"},"5":{"off":false,"from":"10:00","to":"19:00"},"6":{"off":true}}',
    pinHash: ""
  };
  for (var k in defaults) if (!(k in cfg)) setConfigValue_(k, defaults[k]);
}

/* ================= Вспомогательные ================= */
function ensureSheet_(ss, name, header) {
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, header.length).setValues([header]);
    sh.setFrozenRows(1);
  }
  return sh;
}
function readConfig_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.config);
  var out = {};
  if (!sh) return out;
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) out[vals[i][0]] = vals[i][1];
  return out;
}
function setConfigValue_(key, value) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ensureSheet_(ss, SHEETS.config, ["key", "value"]);
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (vals[i][0] === key) { sh.getRange(i + 1, 2).setValue(value); return; }
  }
  sh.appendRow([key, value]);
}
function serviceSheetValues_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.services);
  if (!sh) return [];
  var vals = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    if (!vals[i][0]) continue;
    out.push({ name: String(vals[i][0]), duration: +vals[i][1] || 60, price: +vals[i][2] || 0 });
  }
  return out;
}

function configOut_() {
  var cfg = readConfig_();
  return {
    ok: true,
    config: {
      name: cfg.name || "Онлайн-запись",
      desc: cfg.desc || "",
      avatar: cfg.avatar || "М",
      phone: cfg.phone || "",
      telegram: cfg.telegram || "",
      maps: cfg.maps || "",
      footer: cfg.footer || "",
      services: serviceSheetValues_(),
      weekly: JSON.parse(cfg.weekly || "{}"),
      slotInterval: +cfg.slotInterval || 60,
      daysAhead: +cfg.daysAhead || 14
    }
  };
}

/* ================= Слоты ================= */
function buildSlots_(days) {
  var cfg = readConfig_();
  var interval = Math.max(10, +cfg.slotInterval || 60);
  var weekly = {};
  try { weekly = JSON.parse(cfg.weekly || "{}"); } catch (e) {}
  var bookings = readBookings_();
  var busy = {};
  bookings.forEach(function (b) {
    if (b.status === "canceled") return;
    busy[b.date] = busy[b.date] || [];
    busy[b.date].push(b.time);
  });
  var out = [];
  var now = new Date();
  var tz = Session.getScriptTimeZone();
  for (var i = 0; i < days; i++) {
    var d = new Date(now.getTime() + i * 86400000);
    var iso = Utilities.formatDate(d, tz, "yyyy-MM-dd");
    var w = weekly[String(d.getDay())];
    var slots = [];
    if (w && !w.off && w.from && w.to) {
      var f = w.from.split(":"), t = w.to.split(":");
      var start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +f[0], +f[1]).getTime();
      var end = new Date(d.getFullYear(), d.getMonth(), d.getDate(), +t[0], +t[1]).getTime();
      for (var ts = start; ts + 60000 <= end; ts += interval * 60000) {
        var hm = Utilities.formatDate(new Date(ts), tz, "HH:mm");
        if (i === 0) {
          // не предлагать прошедшие слоты сегодня
          if (new Date(ts).getTime() < now.getTime() + 30 * 60000) continue;
        }
        if ((busy[iso] || []).indexOf(hm) >= 0) continue;
        slots.push(hm);
      }
    }
    out.push({ date: iso, slots: slots });
  }
  return out;
}

function readBookings_() {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.bookings);
  if (!sh) return [];
  var vals = sh.getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    if (!vals[i][0]) continue;
    out.push({
      id: String(vals[i][0]), created: String(vals[i][1]), date: String(vals[i][2]),
      time: String(vals[i][3]), service: String(vals[i][4]), duration: +vals[i][5],
      name: String(vals[i][6]), contact: String(vals[i][7]), note: String(vals[i][8]),
      code: String(vals[i][9] || ""), status: String(vals[i][10] || "ok")
    });
  }
  return out;
}

/* ================= Коды ================= */
function findCode_(code) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.codes);
  if (!sh) return null;
  var vals = sh.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (String(vals[i][0]).toUpperCase() === String(code).toUpperCase()) {
      return { row: i + 1, code: String(vals[i][0]), type: String(vals[i][1]), value: vals[i][2], expires: String(vals[i][3] || ""), uses: +vals[i][4] || 1, used: +vals[i][5] || 0 };
    }
  }
  return null;
}
function validateCode_(code) {
  var c = findCode_(code);
  if (!c) return { ok: true, valid: false };
  if (c.used >= c.uses) return { ok: true, valid: false };
  if (c.expires && new Date(c.expires + "T23:59:59") < new Date()) return { ok: true, valid: false };
  return { ok: true, valid: true, type: c.type, value: c.value, expires: c.expires, usesLeft: c.uses - c.used };
}
function useCode_(code) {
  var c = findCode_(code);
  if (!c) return false;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.codes);
  sh.getRange(c.row, 6).setValue(c.used + 1);
  return true;
}
function randomCode_() {
  var abc = "3456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  var part = function (n) { var s = ""; for (var i = 0; i < n; i++) s += abc[Math.floor(Math.random() * abc.length)]; return s; };
  return part(4) + "-" + part(4);
}

/* ================= PIN ================= */
function pinHash_(pin) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(pin), Utilities.Charset.UTF_8)
    .map(function (x) { return ("0" + (x & 0xFF).toString(16)).slice(-2); }).join("");
}
function checkPin_(pin) {
  var cfg = readConfig_();
  return cfg.pinHash && pinHash_(pin) === cfg.pinHash;
}

/* ================= GET API ================= */
function doGet(e) {
  var action = e.parameter.action || "";
  try {
    if (action === "config") return json_(configOut_());
    if (action === "slots") {
      var days = Math.min(60, Math.max(1, +(e.parameter.days || 14)));
      return json_({ ok: true, days: buildSlots_(days) });
    }
    if (action === "validate") {
      return json_(validateCode_(String(e.parameter.code || "")));
    }
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

/* ================= POST API ================= */
function doPost(e) {
  var body = {};
  try { body = JSON.parse(e.postData.contents || "{}"); } catch (err) { return json_({ ok: false, error: "bad json" }); }
  var action = body.action || "";
  var payload = body.payload || {};
  try {
    if (action === "auth") {
      var cfg = readConfig_();
      if (!cfg.pinHash) {
        // Первый вход: задаём PIN
        if (!body.newPin) return json_({ ok: false, setupRequired: true });
        setConfigValue_("pinHash", pinHash_(body.newPin));
        return json_({ ok: true, setup: true });
      }
      return json_({ ok: checkPin_(body.pin) });
    }
    // Всё дальнейшее — только с верным PIN
    if (!checkPin_(body.pin)) return json_({ ok: false, error: "auth" });

    if (action === "saveConfig") {
      for (var k in payload) {
        if (k === "pinHash") continue;
        setConfigValue_(k, typeof payload[k] === "object" ? JSON.stringify(payload[k]) : payload[k]);
      }
      return json_({ ok: true });
    }
    if (action === "createCodes") {
      var sh = ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), SHEETS.codes, ["code", "type", "value", "expires", "uses", "used", "created"]);
      var n = Math.min(50, Math.max(1, +payload.count || 1));
      for (var i = 0; i < n; i++) {
        sh.appendRow([randomCode_(), payload.type, payload.value, payload.expires || "", +payload.uses || 1, 0, new Date().toISOString()]);
      }
      return json_({ ok: true, count: n });
    }
    if (action === "listCodes") {
      var csh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.codes);
      var out = [];
      if (csh) {
        var vals = csh.getDataRange().getValues();
        for (var j = 1; j < vals.length; j++) {
          if (!vals[j][0]) continue;
          out.push({ code: String(vals[j][0]), type: String(vals[j][1]), value: vals[j][2], expires: String(vals[j][3] || ""), uses: +vals[j][4] || 1, used: +vals[j][5] || 0, created: String(vals[j][6] || "") });
        }
      }
      return json_({ ok: true, codes: out });
    }
    if (action === "book") {
      var bs = ensureSheet_(SpreadsheetApp.getActiveSpreadsheet(), SHEETS.bookings, ["id", "created", "date", "time", "service", "duration", "name", "contact", "note", "code", "status"]);
      var id = Utilities.getUuid().slice(0, 8);
      // если код — проверяем и отмечаем использованием
      if (payload.code) {
        var v = validateCode_(payload.code);
        if (!v.valid) return json_({ ok: false, error: "Код не найден, истёк или уже использован." });
        useCode_(payload.code);
      }
      bs.appendRow([id, new Date().toISOString(), payload.date, payload.time, payload.service, +payload.duration || 0, payload.name, payload.contact, payload.note || "", payload.code || "", "ok"]);
      // Письмо-уведомление владельцу (необязательно): настроить в триггерах не требуется
      return json_({ ok: true, bookingId: id });
    }
    if (action === "listBookings") {
      var list = readBookings_().reverse();
      return json_({ ok: true, bookings: list });
    }
    if (action === "cancelBooking") {
      var bsh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEETS.bookings);
      var vals2 = bsh.getDataRange().getValues();
      for (var m = 1; m < vals2.length; m++) {
        if (String(vals2[m][0]) === String(payload.id)) {
          bsh.getRange(m + 1, 11).setValue("canceled");
          return json_({ ok: true });
        }
      }
      return json_({ ok: false, error: "not found" });
    }
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
