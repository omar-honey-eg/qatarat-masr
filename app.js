/* مواعيد القطارات — تطبيق قراءة فقط لمواعيد سكك حديد مصر
   البيانات كلها جوه data.js، مفيش أي طلب شبكة وقت التشغيل. */
(function () {
  "use strict";

  var D = window.ENR_DATA || { stations: [], pairs: {}, dates: [], updated: "" };
  var ST = {};
  D.stations.forEach(function (s) { ST[s.id] = s; });

  var state = { from: null, to: null, date: null };

  var AR_DAYS = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
  var AR_MONTHS = ["يناير", "فبراير", "مارس", "إبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];

  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }

  function dateObj(dstr) { return new Date(dstr + "T12:00:00+02:00"); }
  function wd(dstr) { return dateObj(dstr).getDay(); }
  function fmtDate(dstr) {
    var d = dateObj(dstr);
    return AR_DAYS[d.getDay()] + " " + d.getDate() + " " + AR_MONTHS[d.getMonth()];
  }
  function shortDate(dstr) {
    var d = dateObj(dstr);
    return d.getDate() + " " + AR_MONTHS[d.getMonth()];
  }
  function mins(t) { var p = t.split(":"); return (+p[0]) * 60 + (+p[1]); }
  function fmtDur(m) {
    var h = Math.floor(m / 60), r = m % 60;
    if (h && r) return h + " س " + r + " د";
    if (h) return h + " ساعة";
    return r + " دقيقة";
  }

  /* ---------- الحفظ المحلي ---------- */
  var LS_KEY = "enr_lines_v1";
  function loadLines() {
    try { return JSON.parse(localStorage.getItem(LS_KEY) || "[]"); } catch (e) { return []; }
  }
  function saveLines(arr) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(arr)); } catch (e) {}
  }
  function isSaved(a, b) {
    return loadLines().some(function (l) { return l.from === a && l.to === b; });
  }
  function toggleLine(a, b) {
    var lines = loadLines();
    var i = lines.findIndex(function (l) { return l.from === a && l.to === b; });
    if (i >= 0) lines.splice(i, 1);
    else lines.push({ from: a, to: b });
    saveLines(lines);
    renderLines();
    renderResults();
  }

  /* ---------- البيانات ---------- */
  function tripsFor(a, b, dstr) {
    var key = a + "|" + b;
    var raw = D.pairs[key];
    if (!raw) return null;
    var mask = 1 << wd(dstr);
    var out = [];
    raw.forEach(function (r) {
      // [n, dep, arr, dur, km, ty, daysMask, "cls:price|cls:price"]
      if (!(r[6] & mask)) return;
      var dep = r[1], arr = r[2];
      var plus = mins(arr) < mins(dep) ? 1 : 0;
      out.push({
        n: r[0], dep: dep, arr: arr, plus: plus,
        dur: r[3], km: r[4], ty: r[5],
        cls: r[7] ? r[7].split("|").filter(Boolean).map(function (c) {
          var q = c.split(":");
          return { name: q[0], price: q[1] };
        }) : []
      });
    });
    out.sort(function (x, y) { return mins(x.dep) - mins(y.dep); });
    return out;
  }

  /* ---------- شيت المحطات ---------- */
  var sheetFor = null;
  function openSheet(which) {
    sheetFor = which;
    $("sheetTitle").textContent = which === "from" ? "محطة القيام" : "محطة الوصول";
    $("sheetSearch").value = "";
    renderStationList("");
    $("sheet").hidden = false;
    setTimeout(function () { $("sheetSearch").focus(); }, 50);
  }
  function closeSheet() { $("sheet").hidden = true; sheetFor = null; }
  function renderStationList(q) {
    var list = $("sheetList");
    var cur = sheetFor === "from" ? state.from : state.to;
    var items = D.stations.filter(function (s) {
      if (!q) return true;
      q = q.trim();
      return s.ar.indexOf(q) >= 0 || (s.en || "").toLowerCase().indexOf(q.toLowerCase()) >= 0;
    });
    if (!items.length) { list.innerHTML = '<p class="no-res">مفيش محطة بالاسم ده</p>'; return; }
    list.innerHTML = items.map(function (s) {
      return '<button type="button" class="st" data-id="' + s.id + '"' + (s.id === cur ? ' data-cur="1"' : "") + ">" +
        "<span>" + s.ar + (s.id === cur ? " ✓" : "") + "</span><small>" + (s.en || "") + "</small></button>";
    }).join("");
  }
  function pickStation(id) {
    if (sheetFor === "from") state.from = id;
    else state.to = id;
    closeSheet();
    renderPickers();
  }

  /* ---------- الرسم ---------- */
  function renderPickers() {
    var f = $("fromVal"), t = $("toVal");
    f.textContent = state.from ? ST[state.from].ar : "اختار محطة القيام";
    t.textContent = state.to ? ST[state.to].ar : "اختار محطة الوصول";
    $("fromBtn").classList.toggle("unset", !state.from);
    $("toBtn").classList.toggle("unset", !state.to);
  }

  function renderDates() {
    var box = $("dateChips");
    box.innerHTML = D.dates.map(function (d) {
      return '<button type="button" class="chip" data-d="' + d + '" aria-pressed="' + (d === state.date) + '">' +
        "<b>" + AR_DAYS[wd(d)] + "</b><span>" + shortDate(d) + "</span></button>";
    }).join("");
  }

  function renderLines() {
    var box = $("myLines"), lines = loadLines();
    $("myLinesHint").textContent = lines.length ? "" : "احفظ خط بتضغط ★ في النتائج";
    if (!lines.length) {
      box.innerHTML = '<div class="empty">لسه مفيش خطوط محفوظة. دوّر على خط واضغط ★ جنبه.</div>';
      return;
    }
    box.innerHTML = lines.map(function (l) {
      var a = ST[l.from], b = ST[l.to];
      var trips = tripsFor(l.from, l.to, state.date) || [];
      var nowM = new Date().getHours() * 60 + new Date().getMinutes();
      var isToday = state.date === D.dates[0];
      var upcoming = trips.filter(function (t) { return !isToday || mins(t.dep) >= nowM; }).slice(0, 3);
      var rows = upcoming.length
        ? upcoming.map(function (t) {
            return '<div class="next-row"><span class="tnum">قطر ' + t.n + "</span>" +
              "<span>" + t.dep + " → " + t.arr + (t.plus ? " <span class='day-plus'>+يوم</span>" : "") + "</span></div>";
          }).join("")
        : '<div class="tnone">مفيش قطارات باقية النهاردة</div>';
      return '<div class="line-card">' +
        '<div class="line-top"><div class="line-title">' + a.ar + " ← " + b.ar +
        "<small>" + fmtDate(state.date) + "</small></div>" +
        '<div class="line-actions">' +
        '<button type="button" class="icon-btn" data-open="' + l.from + "|" + l.to + '">اعرض الكل</button>' +
        '<button type="button" class="icon-btn" data-del="' + l.from + "|" + l.to + '">✕</button>' +
        "</div></div>" + '<div class="next">' + rows + "</div></div>";
    }).join("");
  }

  function tripHTML(t) {
    var cls = t.cls.map(function (c) {
      return '<span class="tag cls">' + c.name + (c.price ? " · " + c.price + " ج" : "") + "</span>";
    }).join("");
    return '<div class="trip"><div class="trip-main">' +
      '<div class="t-no">قطر<br><b>' + t.n + "</b></div>" +
      '<div class="times"><div><div class="t-dep">' + t.dep + "</div></div>" +
      '<div class="t-mid"><b>' + fmtDur(t.dur) + "</b>" + (t.km ? t.km + " كم" : "") + "</div>" +
      '<div><div class="t-arr">' + t.arr + (t.plus ? ' <span class="day-plus">+يوم</span>' : "") + "</div></div></div>" +
      "</div>" +
      '<div class="trip-foot">' + (t.ty ? '<span class="tag type">' + t.ty + "</span>" : "") + cls +
      '<button type="button" class="icon-btn" data-star="' + state.from + "|" + state.to + '">' +
      (isSaved(state.from, state.to) ? "★ محفوظ" : "☆ احفظ الخط") + "</button>" +
      "</div></div>";
  }

  function renderResults() {
    if ($("results").hidden) return;
    var trips = tripsFor(state.from, state.to, state.date);
    $("resTitle").textContent = ST[state.from].ar + " ← " + ST[state.to].ar;
    $("resSub").textContent = fmtDate(state.date) + (trips ? " · " + trips.length + " قطر" : "");
    var box = $("resList");
    if (trips === null) {
      box.innerHTML = '<div class="empty">الخط ده مش محمّل في التطبيق.<br>البيانات المتاحة حاليًا بين ' +
        D.stations.length + " محطة رئيسية.</div>";
      return;
    }
    if (!trips.length) {
      box.innerHTML = '<div class="empty">مفيش قطارات مباشرة على الخط ده يوم ' + AR_DAYS[wd(state.date)] + ".</div>";
      return;
    }
    box.innerHTML = trips.map(tripHTML).join("");
  }

  function showResults() {
    $("home").hidden = true;
    $("results").hidden = false;
    renderResults();
    window.scrollTo(0, 0);
  }
  function showHome() {
    $("results").hidden = true;
    $("home").hidden = false;
    renderLines();
    window.scrollTo(0, 0);
  }

  /* ---------- الأحداث ---------- */
  $("fromBtn").addEventListener("click", function () { openSheet("from"); });
  $("toBtn").addEventListener("click", function () { openSheet("to"); });
  $("sheetClose").addEventListener("click", closeSheet);
  $("sheet").addEventListener("click", function (e) { if (e.target === $("sheet")) closeSheet(); });
  $("sheetSearch").addEventListener("input", function (e) { renderStationList(e.target.value); });
  $("sheetList").addEventListener("click", function (e) {
    var b = e.target.closest(".st");
    if (b) pickStation(b.getAttribute("data-id"));
  });
  $("swapBtn").addEventListener("click", function () {
    var t = state.from; state.from = state.to; state.to = t;
    renderPickers();
  });
  $("dateChips").addEventListener("click", function (e) {
    var b = e.target.closest(".chip");
    if (!b) return;
    state.date = b.getAttribute("data-d");
    renderDates(); renderLines();
  });
  $("searchBtn").addEventListener("click", function () {
    if (!state.from || !state.to) { $("searchNote").textContent = "اختار محطة القيام والوصول الأول"; return; }
    if (state.from === state.to) { $("searchNote").textContent = "المحطتين نفس الحاجة"; return; }
    $("searchNote").textContent = "";
    showResults();
  });
  $("backBtn").addEventListener("click", showHome);
  $("results").addEventListener("click", function (e) {
    var s = e.target.closest("[data-star]");
    if (s) {
      var p = s.getAttribute("data-star").split("|");
      toggleLine(p[0], p[1]);
    }
  });
  $("myLines").addEventListener("click", function (e) {
    var o = e.target.closest("[data-open]");
    if (o) {
      var p = o.getAttribute("data-open").split("|");
      state.from = p[0]; state.to = p[1];
      renderPickers(); showResults(); return;
    }
    var d = e.target.closest("[data-del]");
    if (d) {
      var q = d.getAttribute("data-del").split("|");
      toggleLine(q[0], q[1]);
    }
  });

  /* ---------- البداية ---------- */
  function init() {
    state.date = D.dates[0];
    // اختيار مبدئي: القاهرة ← الإسكندرية لو موجودين
    var cairo = D.stations.find(function (s) { return s.ar === "القاهره"; });
    var alex = D.stations.find(function (s) { return s.ar === "الاسكندريه"; });
    if (cairo) state.from = cairo.id;
    if (alex) state.to = alex.id;

    renderDates(); renderPickers(); renderLines();
    $("updatedLine").textContent = "آخر تحديث للبيانات: " + D.updated + " · " + D.stations.length + " محطة · " + D.dates.length + " يوم";
    $("aboutText").textContent =
      "المواعيد مسحوبة من موقع سكك حديد مصر الرسمي (enr.gov.eg) بتاريخ " + D.updated +
      ". التطبيق للقراءة بس: مفيش حجز ولا دفع ولا أسعار نهائية — السعر المعروض هو سعر الموقع وقت السحب.";
    $("coverageText").textContent =
      "التغطية: " + D.stations.length + " محطة رئيسية وأيام " + shortDate(D.dates[0]) + " → " + shortDate(D.dates[D.dates.length - 1]) +
      ". المواعيد بتتكرر حسب أيام الأسبوع، فالتطبيق بيوريك القطارات اللي بتشتغل في اليوم اللي تختاره. باقي المحطات مش محمّلة.";
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("sw.js").catch(function () {});
    }
  }
  init();
})();
