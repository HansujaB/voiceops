"""Travel fixtures, constrained inventory, cited policy retrieval and public observations."""

import math
import re
import unicodedata
from collections import Counter
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import httpx

IST = timezone(timedelta(hours=5, minutes=30))
CITIES = {
    "BOM": ("Mumbai", "VABB", 19.09, 72.87),
    "DEL": ("New Delhi", "VIDP", 28.56, 77.10),
    "BLR": ("Bengaluru", "VOBL", 13.20, 77.71),
    "HYD": ("Hyderabad", "VOHS", 17.24, 78.43),
    "JAI": ("Jaipur", "VIJP", 26.82, 75.81),
}
SCENARIOS = {
    "cancelled": dict(
        origin="BOM",
        destination="DEL",
        status="Cancelled",
        service="Skyline 204",
        depart="17:30",
        arrive="19:40",
        paid=4850,
        reason="Aircraft rotation",
    ),
    "delayed": dict(
        origin="BLR",
        destination="HYD",
        status="Delayed",
        service="Skyline 618",
        depart="18:15",
        arrive="19:30",
        paid=3200,
        reason="Departure delayed by 4 hours",
    ),
    "connection": dict(
        origin="DEL",
        destination="JAI",
        status="Connection missed",
        service="Skyline 442",
        depart="16:10",
        arrive="17:05",
        paid=2550,
        reason="Inbound service arrived late",
    ),
}
# Fictional offers. Times are minutes from the start of the scenario day.
OFFERS = {
    "cancelled": [
        ("F21", "flight", "Skyline 612", 1200, 1335, 6420),
        ("F22", "flight", "Coast Air 318", 1785, 1915, 5240),
        ("T41", "train", "Western Night Express", 1050, 1950, 2450),
        ("T42", "train", "Capital Express", 1140, 2070, 1890),
        ("B81", "bus", "Northline Sleeper", 990, 2445, 1510),
    ],
    "delayed": [
        ("F31", "flight", "Coast Air 214", 1260, 1340, 4300),
        ("T31", "train", "Deccan Express", 1200, 1815, 1360),
        ("B31", "bus", "Orbit Sleeper", 1290, 1845, 960),
    ],
    "connection": [
        ("F51", "flight", "Coast Air 102", 1280, 1340, 3400),
        ("T51", "train", "Pink City Express", 1110, 1370, 840),
        ("B51", "bus", "Amber Coach", 1190, 1500, 550),
    ],
}


def initial(scenario):
    return dict(
        **SCENARIOS[scenario],
        scenario=scenario,
        date=(datetime.now(IST).date() + timedelta(days=1)).isoformat(),
        budget=None,
        deadline=None,
        mode="any",
        overnight=False,
        language="en",
        booking=None,
        refund=False,
        interrupted=0,
        fail_next=False,
        escalated=False,
    )


def options(s):
    rows = []
    for code, mode, name, dep, arr, price in OFFERS[s["scenario"]]:
        if s["budget"] is not None and price > s["budget"]:
            continue
        if s["deadline"] is not None and arr > s["deadline"]:
            continue
        if s["mode"] not in ("any", mode) or (s["overnight"] and arr < 1440):
            continue
        rows.append(
            dict(code=code, mode=mode, name=name, depart=dep, arrive=arr, price=price)
        )
    return sorted(rows, key=lambda r: (r["arrive"], r["price"]))


def clock(m):
    return f"{m // 60 % 24:02}:{m % 60:02}" + (" next day" if m >= 1440 else "")


POLICIES = [
    (
        "C01",
        "Carrier cancellation",
        "cancel cancelled cancellation refund reimbursement airline रद्द रिफंड पैसा",
        "A carrier cancellation qualifies for the full original fare. A refund and a replacement are separate decisions. No real funds move.",
        "एयरलाइन की रद्द उड़ान का पूरा मूल किराया वापस मिल सकता है। यह केवल डेमो है।",
    ),
    (
        "D02",
        "Long delays",
        "delay delayed late refund compensation देरी लेट",
        "A delay of at least three hours qualifies for a full refund of an unused ticket in this simulator.",
        "इस डेमो में तीन घंटे से अधिक देरी पर अप्रयुक्त टिकट का पूरा किराया वापस मिल सकता है।",
    ),
    (
        "M03",
        "Missed connections",
        "missed connection transfer onward connecting छूट",
        "Missed connections need manual review. Keep both booking references for the support specialist.",
        "कनेक्शन छूटने पर सहायता टीम दोनों बुकिंग की समीक्षा करेगी।",
    ),
    (
        "R04",
        "Refund timing",
        "refund time days timing pending कब कितने दिन",
        "Approved demo refunds are recorded immediately. The illustrative bank processing window is five to seven business days.",
        "डेमो में स्वीकृति तुरंत दर्ज होती है। बैंक के लिए उदाहरण अवधि पाँच से सात कार्यदिवस है।",
    ),
    (
        "B05",
        "Baggage allowance",
        "bag baggage luggage weight cabin suitcase सामान बैग",
        "Demo flights include one 7 kg cabin bag. Rail and coach allowances require operator confirmation.",
        "डेमो उड़ान में सात किलो का एक केबिन बैग शामिल है। रेल और बस के लिए ऑपरेटर से पूछें।",
    ),
    (
        "X06",
        "Replacement approval",
        "rebook change replacement switch approval booking बदल",
        "Replacement fares are separate from the original ticket. A preview never changes a booking. Only explicit approval commits the simulated change.",
        "नई यात्रा का किराया अलग है। पुष्टि के बाद ही डेमो बुकिंग बदलती है।",
    ),
]


def words(s):
    return re.findall(
        r"[a-z0-9]+|[\u0900-\u097f]+", unicodedata.normalize("NFKC", s).lower()
    )


def vector(s):
    # Sparse word and subword vectors support partial matches and spelling variants.
    v = Counter()
    for word in words(s):
        v[word] += 3
        for i in range(len(word) - 2):
            v["#" + word[i : i + 3]] += 1
    return v


@lru_cache
def index():
    vectors = [vector(" ".join(p[1:])) for p in POLICIES]
    df = Counter(k for v in vectors for k in v)
    return vectors, {
        k: 1 + math.log((1 + len(vectors)) / (1 + n)) for k, n in df.items()
    }


def retrieve(query, s):
    docs, idf = index()
    q = vector(query)

    def norm(v):
        return math.sqrt(sum((n * idf.get(k, 0)) ** 2 for k, n in v.items())) or 1

    scores = [
        sum(n * v[k] * idf.get(k, 0) ** 2 for k, n in q.items()) / (norm(q) * norm(v))
        for v in docs
    ]
    key = {"cancelled": "C01", "delayed": "D02", "connection": "M03"}[s["scenario"]]
    candidates = [
        (score, p)
        for score, p in zip(scores, POLICIES)
        if p[0] in (key, "R04", "B05", "X06")
    ]
    score, p = max(candidates, key=lambda pair: pair[0])
    if re.search("bag|luggage|सामान|बैग", query, re.IGNORECASE):
        p = POLICIES[4]
    elif re.search("how long|when|days|कब|दिन|kitne", query, re.IGNORECASE):
        p = POLICIES[3]
    elif re.search("refund|cancel|delay|missed|रिफंड|रद्द", query, re.IGNORECASE):
        p = next(x for x in POLICIES if x[0] == key)
    elif score < 0.09:
        return None
    return dict(
        id=p[0],
        title=p[1],
        text=p[3],
        hi=p[4],
        source="VoiceOps simulated travel rules · v1",
    )


async def weather(city):
    name, icao, lat, lon = CITIES[city]
    async with httpx.AsyncClient(
        timeout=4, headers={"User-Agent": "VoiceOps local portfolio demo/1.0"}
    ) as client:
        try:
            r = await client.get(
                "https://aviationweather.gov/api/data/metar",
                params={"ids": icao, "format": "json"},
            )
            r.raise_for_status()
            obs = r.json()[0]
            return dict(
                city=name,
                station=icao,
                temp=float(obs["temp"]),
                time=obs["reportTime"],
                source="NOAA Aviation Weather",
                url="https://aviationweather.gov/data/metar/?id=" + icao,
                wind=f"{obs.get('wspd', '—')} kt",
                recovered=False,
            )
        except (httpx.HTTPError, ValueError, IndexError, TypeError, KeyError):
            r = await client.get(
                "https://api.open-meteo.com/v1/forecast",
                params={
                    "latitude": lat,
                    "longitude": lon,
                    "current": "temperature_2m,wind_speed_10m",
                },
            )
            r.raise_for_status()
            obs = r.json()["current"]
            return dict(
                city=name,
                station=icao,
                temp=obs["temperature_2m"],
                time=obs["time"] + "Z",
                source="Open-Meteo · model estimate",
                url="https://open-meteo.com/",
                wind=f"{obs['wind_speed_10m']} km/h",
                recovered=True,
            )
