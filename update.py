#!/usr/bin/env python3
"""
تحديث بيانات تطبيق مواعيد القطارات من موقع سكك حديد مصر الرسمي.

المصدر: واجهة الموقع الرسمي enr.gov.eg (نفس اللي بيستخدمها موقع الحجز بتاعهم).
مفيش أي تسجيل دخول ولا كتابة — قراءة بس (GET).

طريقة التشغيل (محتاج نت + بايثون 3، مفيش مكتبات خارجية):

    python3 update.py                 # 7 أيام من بكرة + 18 محطة رئيسية
    python3 update.py --days 14
    python3 update.py --out data.js

بعد ما يخلص، ارفع data.js مع باقي الملفات على الاستضافة.
"""

import argparse
import json
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from concurrent.futures import ThreadPoolExecutor

BASE = "https://enr.gov.eg/api/v1"
SEARCH = BASE + "/tickets/search"
STATIONS = BASE + "/serviceTripPoints/stations?type=0&usedInTrips=true"
FIELDS = BASE + "/fields/support?key=enr_coach_class&key=enr_train_type&extended=true&acl=false"
UA = "Mozilla/5.0 (compatible; enr-schedule-updater/1.0)"

# المحطات الرئيسية اللي التطبيق بيغطيها (نفس اللي في التطبيق)
HUB_NAMES = [
    "CAIRO", "EL-GIZA", "ALEXANDRIA", "TANTA", "EL-MNSOURA", "EL-ZQAZYQ",
    "DAMNHOUR", "EL ESMAILIYAH", "PORT SAID", "SUEZ", "EL FAYOUM",
    "BENI SUEF", "EL-MINIA", "ASYUT", "SOHAG", "QENA", "LUXOR", "ASWAN",
]


def get_json(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if i == tries - 1:
                print(f"  ! فشل: {url} ({e})", file=sys.stderr)
                return None
            time.sleep(1.5 * (i + 1))
    return None


def station_index():
    raw = get_json(STATIONS) or []
    by_en = {}
    for s in raw:
        loc = s.get("localizationMap") or {}
        by_en[(s.get("name") or "").upper()] = {
            "id": s["id"],
            "ar": loc.get("ar") or s.get("name"),
            "en": s.get("name"),
        }
    hubs = [by_en[n] for n in HUB_NAMES if n in by_en]
    missing = [n for n in HUB_NAMES if n not in by_en]
    if missing:
        print(f"  ! محطات مش موجودة في قايمة الموقع: {missing}", file=sys.stderr)
    return hubs


def class_names():
    raw = get_json(FIELDS) or []
    cls, typ = {}, {}
    for f in raw:
        loc = f.get("localizationMap") or {}
        if f.get("key") == "enr_coach_class":
            cls[f["id"]] = loc.get("ar") or f.get("name")
        elif f.get("key") == "enr_train_type":
            typ[f["id"]] = loc.get("ar") or f.get("name")
    return cls, typ


def search(frm, to, d):
    q = urllib.parse.urlencode({
        "from": frm, "to": to, "departureDate": d,
        "project": "enr", "skip_places_information": "true", "transfers": "false",
    })
    return get_json(SEARCH + "?" + q) or []


def compact(trips, cls_map, typ_map, day_bit):
    """يرجّع dict: مفتاح القطر -> صف مضغوط."""
    out = {}
    for trip in trips:
        for st in trip.get("steps", []):
            tr = st.get("train") or {}
            num = str(tr.get("name") or "")
            dep = (st.get("fromDate") or trip.get("timeStart") or "")[11:16]
            arr = (st.get("finishDate") or trip.get("timeFinish") or "")[11:16]
            key = f"{num}|{dep}|{arr}"
            ty = ""
            for f in tr.get("fields") or []:
                if f.get("key") == "enr_train_type":
                    ty = (f.get("localizationMap") or {}).get("ar") or typ_map.get(f.get("id"), "")
            classes = []
            for sp in tr.get("servicePoints") or []:
                cc = sp.get("coachClass") or {}
                nm = (cc.get("localizationMap") or {}).get("ar") or cls_map.get(cc.get("id"), "")
                cost = sp.get("cost") or 0
                if nm and cost:
                    classes.append((nm, round(cost / 100)))
            if not classes:
                for cid, cost in (trip.get("classesCostMap") or {}).items():
                    classes.append((cls_map.get(cid, ""), round((cost or 0) / 100)))
            rec = out.setdefault(key, {
                "n": num, "dep": dep, "arr": arr,
                "dur": st.get("duration") or trip.get("duration") or 0,
                "km": st.get("totalDistance") or trip.get("distance") or 0,
                "ty": ty, "cls": classes, "days": 0,
            })
            rec["days"] |= day_bit
            if not rec["cls"] and classes:
                rec["cls"] = classes
            if not rec["ty"] and ty:
                rec["ty"] = ty
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7, help="عدد الأيام من بكرة (افتراضي 7)")
    ap.add_argument("--out", default="data.js")
    ap.add_argument("--workers", type=int, default=4, help="طلبات متوازية (خليها قليلة)")
    args = ap.parse_args()

    cairo_today = datetime.now(timezone(timedelta(hours=2))).date()
    dates = [(cairo_today + timedelta(days=i)).isoformat() for i in range(1, args.days + 1)]

    print("• المحطات…")
    hubs = station_index()
    print(f"  {len(hubs)} محطة رئيسية")
    print("• أسماء الدرجات…")
    cls_map, typ_map = class_names()

    tasks = [(a["id"], b["id"], d) for a in hubs for b in hubs if a["id"] != b["id"] for d in dates]
    print(f"• {len(tasks)} طلب بحث ({len(hubs)}×{len(hubs)-1} خط × {len(dates)} يوم)")

    buckets = {}   # (from,to) -> {key: rec}
    done = 0
    t0 = time.time()

    def work(t):
        frm, to, d = t
        bit = 1 << (date.fromisoformat(d).isoweekday() % 7)  # 0=الأحد
        res = search(frm, to, d)
        return frm, to, compact(res, cls_map, typ_map, bit)

    with ThreadPoolExecutor(max_workers=args.workers) as ex:
        for frm, to, recs in ex.map(work, tasks):
            done += 1
            if done % 25 == 0 or done == len(tasks):
                print(f"  {done}/{len(tasks)} — {int(time.time()-t0)}ث")
            b = buckets.setdefault((frm, to), {})
            for k, r in recs.items():
                if k in b:
                    b[k]["days"] |= r["days"]
                else:
                    b[k] = r

    pairs = {}
    for (frm, to), recs in buckets.items():
        rows = []
        for r in sorted(recs.values(), key=lambda x: x["dep"]):
            cls = "|".join(f"{n}:{p}" for n, p in r["cls"])
            rows.append([r["n"], r["dep"], r["arr"], r["dur"], r["km"], r["ty"], r["days"], cls])
        if rows:
            pairs[f"{frm}|{to}"] = rows

    data = {
        "updated": cairo_today.isoformat(),
        "source": "https://enr.gov.eg — Egyptian National Railways (official)",
        "dates": dates,
        "stations": hubs,
        "pairs": pairs,
    }
    js = "window.ENR_DATA = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n"
    with open(args.out, "w", encoding="utf-8") as fh:
        fh.write(js)
    print(f"✔ كتبت {args.out} — {len(pairs)} خط، {sum(len(v) for v in pairs.values())} قطر، {len(js)//1024} كيلوبايت")


if __name__ == "__main__":
    main()
