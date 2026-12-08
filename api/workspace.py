"""Cookie sessions, tenant-scoped history, immutable approvals and operational metrics."""

import hashlib
import hmac
import os
import secrets
import threading
import time
from collections import defaultdict, deque
from typing import Literal
from urllib.parse import urlsplit

import agents
import travel
import voice
from fastapi import Depends, HTTPException, Request, Response, WebSocket
from pydantic import BaseModel, Field
from sqlalchemy import (
    JSON,
    BigInteger,
    Integer,
    MetaData,
    String,
    Table,
    delete,
    insert,
    select,
    update,
)
from sqlalchemy import (
    Column as C,
)
from sqlalchemy.exc import IntegrityError

meta = MetaData()


def pk():
    return C("id", String, primary_key=True)


def org():
    return C("org", String, nullable=False, index=True)


def owner():
    return C("owner", String, nullable=False, index=True)


users = Table(
    "members",
    meta,
    pk(),
    org(),
    C("name", String, unique=True),
    C("secret", String),
    C("role", String),
    C("prefs", JSON),
)
sessions = Table("sessions", meta, pk(), owner(), C("expires", BigInteger))
audit = Table(
    "activity",
    meta,
    pk(),
    org(),
    owner(),
    C("created", BigInteger),
    C("action", String),
    C("detail", String),
    C("elapsed", Integer),
    C("tokens", Integer),
)


def uid():
    return secrets.token_hex(16)


def now():
    return int(time.time() * 1000)


def digest(s):
    return hashlib.sha256(s.encode()).hexdigest()


def password(value, salt):
    return hashlib.scrypt(value.encode(), salt=salt.encode(), n=16384, r=8, p=1).hex()


def scope(table, u):
    return (table.c.org == u["org"]) & (table.c.owner == u["id"])


def log(db, u, action, detail="", elapsed=0, tokens=0):
    db.execute(
        insert(audit).values(
            id=uid(),
            org=u["org"],
            owner=u["id"],
            created=now(),
            action=action,
            detail=detail,
            elapsed=elapsed,
            tokens=tokens,
        )
    )


def owned(db, t, u, id):
    item = db.execute(select(t).where(scope(t, u), t.c.id == id)).mappings().first()
    if not item:
        raise HTTPException(404, "Item unavailable.")
    return item


def require(u, *roles):
    if u["role"] not in roles:
        raise HTTPException(403, "This role cannot perform that action.")


class Login(BaseModel):
    name: str = Field(pattern=r"^[a-zA-Z0-9_.-]{3,48}$")
    password: str = Field(min_length=10, max_length=128)


class Member(Login):
    role: Literal["viewer", "analyst", "admin"]


playbacks = Table(
    "travel_playback",
    meta,
    pk(),
    org(),
    owner(),
    C("trip", String, index=True),
    C("ms", Integer),
)
calls = Table(
    "travel_calls",
    meta,
    pk(),
    org(),
    owner(),
    C("created", BigInteger),
    C("version", Integer),
    C("payload", JSON),
)


class Preferences(BaseModel):
    speak: bool = True


class Start(BaseModel):
    scenario: Literal["cancelled", "delayed", "connection"] = "cancelled"


class Action(BaseModel):
    version: int
    kind: Literal["book", "refund", "queue", "approve", "failure", "reset"]
    code: str = ""


limits = defaultdict(deque)
lock = threading.Lock()


def limit(key, count):
    with lock:
        bucket = limits[key]
        t = time.monotonic()
        while bucket and bucket[0] < t - 60:
            bucket.popleft()
        if len(bucket) >= count:
            raise HTTPException(
                429,
                "Too many requests. Try again in a minute.",
                headers={"Retry-After": "60"},
            )
        bucket.append(t)


def measured(db, row):
    result = view(row)
    times = dict(
        db.execute(
            select(playbacks.c.id, playbacks.c.ms).where(
                playbacks.c.trip == row["id"],
                playbacks.c.org == row["org"],
                playbacks.c.owner == row["owner"],
            )
        ).all()
    )
    for turn in result["turns"]:
        if turn["id"] in times:
            turn["audio_ms"] = times[turn["id"]]
    return result


def view(row):
    return dict(
        id=row["id"], version=row["version"], created=row["created"], **row["payload"]
    )


def save(db, row, u, action):
    n = db.execute(
        update(calls)
        .where(
            calls.c.id == row["id"], calls.c.version == row["version"], scope(calls, u)
        )
        .values(version=row["version"] + 1, payload=row["payload"])
    )
    if not n.rowcount:
        raise HTTPException(409, "Trip changed. Refresh before confirming.")
    log(db, u, action, row["id"])
    return dict(measured(db, row), version=row["version"] + 1)


def envelope(id, s):
    b = s["booking"]
    subject = (
        f"VoiceOps itinerary | {s['origin']} to {s['destination']} | {id[:8].upper()}"
    )
    body = f"""Your revised journey

{s["origin"]} to {s["destination"]} · {s["date"]} (IST)
{b["name"]} · {b["code"]}
Depart {travel.clock(b["depart"])} · Arrive {travel.clock(b["arrive"])}
Illustrative fare INR {b["price"]:,}

This is a fictional VoiceOps demonstration. No ticket was issued, no payment was taken and no travel was arranged."""
    return dict(
        subject=subject,
        body=body,
        target="Operator’s connected Gmail inbox",
        status="draft",
        fingerprint=digest(subject + "\n" + body),
    )


def deliver(db, id, action, value):
    """Local operator only. Record evidence from the external Gmail connector."""
    row = db.execute(select(calls).where(calls.c.id == id)).mappings().one()
    m = row["payload"]["mail"]
    if (
        action == "claim"
        and m["status"] == "approved"
        and hmac.compare_digest(m["fingerprint"], value)
    ):
        m.update(status="claimed")
    elif action == "receipt" and m["status"] == "claimed" and value.strip():
        m.update(status="verified", message=value, verified=now())
    else:
        raise ValueError("Invalid transition or fingerprint")
    save(db, row, dict(id=row["owner"], org=row["org"]), "Gmail operator " + action)
    return m


def install(app, engine):
    @app.middleware("http")
    async def protect(request: Request, call_next):
        origin = request.headers.get("origin")
        if (
            request.method not in ("GET", "HEAD")
            and origin
            and urlsplit(origin).netloc != request.headers.get("host")
        ):
            return Response(status_code=403)
        result = await call_next(request)
        result.headers["Cache-Control"] = "no-store"
        return result

    def current(request: Request):
        token = digest(request.cookies.get("voiceops", ""))
        with engine().connect() as db:
            user = (
                db.execute(
                    select(users)
                    .join(sessions, users.c.id == sessions.c.owner)
                    .where(sessions.c.id == token, sessions.c.expires > now())
                )
                .mappings()
                .first()
            )
        if not user:
            raise HTTPException(401, "Sign in to continue.")
        return dict(user)

    def analyst(u=Depends(current)):
        require(u, "admin", "analyst", "demo")
        limit(("agent", u["id"]), 24)
        limit(("workspace", u["org"]), 80)
        limit("provider", 120)
        return u

    def profile(u):
        return dict(
            name=u["name"],
            role=u["role"],
            org=u["org"],
            prefs=u["prefs"],
        )

    def create(db, name, secret, role, tenant=None):
        u = dict(
            id=uid(),
            org=tenant or uid(),
            name=name,
            role=role,
            prefs=Preferences().model_dump(),
        )
        try:
            db.execute(insert(users).values(**u, secret=password(secret, u["id"])))
        except IntegrityError:
            raise HTTPException(409, "Choose a different username.")
        return u

    def session(db, u, response):
        db.execute(delete(sessions).where(sessions.c.expires <= now()))
        expired = select(users.c.org).where(
            users.c.role == "demo",
            ~users.c.id.in_(select(sessions.c.owner)),
            users.c.id != u["id"],
        )
        for table in (playbacks, calls, audit, users):
            db.execute(delete(table).where(table.c.org.in_(expired)))
        token = secrets.token_urlsafe(32)
        db.execute(
            insert(sessions).values(
                id=digest(token), owner=u["id"], expires=now() + 86400000
            )
        )
        response.set_cookie(
            "voiceops",
            token,
            httponly=True,
            samesite="strict",
            secure=os.getenv("SECURE_COOKIES") == "1",
            max_age=86400,
        )
        log(db, u, "Signed in")
        return profile(u)

    @app.post("/demo")
    def demo(response: Response):
        limit("demo", 20)
        with engine().begin() as db:
            return session(db, create(db, "demo-" + uid(), uid(), "demo"), response)

    @app.post("/register")
    def register(body: Login, response: Response):
        limit("register", 10)
        with engine().begin() as db:
            return session(
                db, create(db, body.name.lower(), body.password, "admin"), response
            )

    @app.post("/login")
    def login(body: Login, response: Response):
        limit("login", 20)
        with engine().begin() as db:
            u = (
                db.execute(select(users).where(users.c.name == body.name.lower()))
                .mappings()
                .first()
            )
            if not u or not hmac.compare_digest(
                password(body.password, u["id"]), u["secret"]
            ):
                if u:
                    log(db, u, "Sign-in denied")
                response.status_code = 401
                return dict(detail="Invalid username or password.")
            return session(db, u, response)

    @app.post("/logout")
    def logout(request: Request, response: Response, u=Depends(current)):
        with engine().begin() as db:
            db.execute(
                delete(sessions).where(
                    sessions.c.id == digest(request.cookies["voiceops"])
                )
            )
            log(db, u, "Signed out")
        response.delete_cookie("voiceops")
        return {"ok": True}

    @app.get("/me")
    def me(u=Depends(current)):
        return profile(u)

    @app.post("/members")
    def member(body: Member, u=Depends(current)):
        require(u, "admin")
        with engine().begin() as db:
            create(db, body.name.lower(), body.password, body.role, u["org"])
            log(db, u, "Member added", body.role)
        return {"ok": True}

    @app.post("/calls")
    def start(body: Start, u=Depends(analyst)):
        row = dict(
            id=uid(),
            owner=u["id"],
            org=u["org"],
            created=now(),
            version=0,
            payload=dict(
                state=travel.initial(body.scenario), turns=[], events=[], mail=None
            ),
        )
        with engine().begin() as db:
            db.execute(insert(calls).values(**row))
            log(db, u, "Opened trip", row["id"])
        return view(row)

    @app.get("/calls")
    def history(u=Depends(current)):
        with engine().connect() as db:
            return [
                measured(db, r)
                for r in db.execute(
                    select(calls)
                    .where(scope(calls, u))
                    .order_by(calls.c.created.desc())
                    .limit(50)
                ).mappings()
            ]

    @app.get("/calls/{id}")
    def read(id: str, u=Depends(current)):
        with engine().connect() as db:
            return measured(db, owned(db, calls, u, id))

    @app.post("/calls/{id}/action")
    def action(id: str, b: Action, u=Depends(analyst)):
        with engine().begin() as db:
            row = owned(db, calls, u, id)
            p = row["payload"]
            s = p["state"]
            m = p["mail"]
            if b.version != row["version"]:
                raise HTTPException(409, "This preview expired. Refresh the trip.")
            last = (p["turns"] or [{}])[-1]
            if (
                b.kind == "book"
                and not s["booking"]
                and (
                    offer := next(
                        (
                            x
                            for x in last.get("offers", [])
                            if x["code"] == b.code and x in travel.options(s)
                        ),
                        None,
                    )
                )
            ):
                s["booking"] = offer
                p["mail"] = envelope(id, s)
                label = "Simulated replacement confirmed · " + offer["name"]
            elif (
                b.kind == "refund"
                and last.get("eligible") == s["paid"]
                and s["scenario"] != "connection"
                and not s["refund"]
            ):
                s["refund"] = True
                label = f"Simulated refund recorded · ₹{s['paid']}"
            elif b.kind == "queue" and last.get("brief") and not s["escalated"]:
                s["escalated"] = last["brief"]
                label = "Added to local support queue"
            elif (
                b.kind == "approve"
                and m
                and m["status"] == "draft"
                and hmac.compare_digest(m["fingerprint"], b.code)
            ):
                m["status"] = "approved"
                label = "Itinerary approved for operator delivery"
            elif b.kind == "failure":
                s["fail_next"] = not s["fail_next"]
                label = "Timeout drill " + ("armed" if s["fail_next"] else "disabled")
            elif b.kind == "reset":
                s.update(mode="any", budget=None, deadline=None, overnight=False)
                label = "Search filters cleared"
            else:
                raise HTTPException(409, "Action unavailable. Review the latest trip.")
            p["events"].append(dict(label=label, at=now(), after=len(p["turns"])))
            return save(db, row, u, label)

    from fastapi import Query

    @app.post("/calls/{id}/playback/{turn}")
    def playback(
        id: str, turn: str, ms: int = Query(ge=0, le=120000), u=Depends(current)
    ):
        with engine().begin() as db:
            row = owned(db, calls, u, id)
            r = next((x for x in row["payload"]["turns"] if x["id"] == turn), None)
            if r and "audio_ms" not in r:
                try:
                    with db.begin_nested():
                        db.execute(
                            insert(playbacks).values(
                                id=turn, org=u["org"], owner=u["id"], trip=id, ms=ms
                            )
                        )
                except IntegrityError:
                    pass
            return measured(db, row)

    @app.websocket("/listen/{id}")
    async def listen(socket: WebSocket, id: str):
        if socket.headers.get("origin") not in (
            "http://localhost:3000",
            "http://127.0.0.1:3000",
        ):
            return await socket.close(code=1008)
        try:
            read(id, current(socket))
        except HTTPException:
            return await socket.close(code=1008)
        await socket.accept()

        async def answer(q, language, metrics, emit):
            u = analyst(current(socket))
            with engine().connect() as db:
                row = owned(db, calls, u, id)
            p = row["payload"]
            s = p["state"]
            s["language"] = language
            before = (s["booking"], s["refund"], s["escalated"])
            r = dict(id=uid(), question=q, trace=[], at=now(), **metrics)
            started = time.perf_counter()
            result = await agents.graph.ainvoke(
                dict(
                    state=s,
                    turn=r,
                    history=[x["question"] for x in p["turns"][-4:]],
                    emit=emit,
                    started=started,
                )
            )
            r = result["turn"]
            s = result["state"]
            if before != (s["booking"], s["refund"], s["escalated"]):
                raise ValueError("Unexpected transaction")
            r["checks"]["No automatic transaction"] = True
            r["total_ms"] = round((time.perf_counter() - started) * 1000)
            s["interrupted"] += int(metrics.get("interrupted", False))
            p["state"] = s
            p["turns"].append(r)
            current(socket)
            with engine().begin() as db:
                v = save(db, row, u, r["agent"])
            await emit(dict(type="result", call=v))

        def guard():
            u = current(socket)
            limit(("audio", u["id"]), 60)

        await voice.serve(socket, answer, guard)
