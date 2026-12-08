"""Cookie sessions, tenant-scoped history, immutable approvals and operational metrics."""

import hashlib, hmac, json, os, secrets, time, threading
from collections import defaultdict, deque
from typing import Literal
from urllib.parse import urlsplit
from fastapi import Depends, HTTPException, Request, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import (
    Column as C,
    String,
    Integer,
    BigInteger,
    JSON,
    Table,
    LargeBinary,
    select,
    insert,
    update,
    delete,
    Date,
    MetaData,
    func,
)
from sqlalchemy.exc import IntegrityError
from agents import Question, stream
import reports
from voice import router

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
entries = Table(
    "workspace_ledger",
    meta,
    C("id", Integer, primary_key=True),
    org(),
    C("day", Date),
    C("category", String),
    C("customer", Integer),
    C("cents", Integer),
)
turns = Table(
    "turns", meta, pk(), org(), owner(), C("created", BigInteger), C("payload", JSON)
)
drafts = Table(
    "drafts",
    meta,
    pk(),
    org(),
    owner(),
    C("turn", String),
    C("envelope", JSON),
    C("attachment", LargeBinary),
    C("status", String),
)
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


class Preferences(BaseModel):
    remember: bool = True
    months: int = Field(default=6, ge=1, le=12)
    speak: bool = True


class Envelope(BaseModel):
    recipient: EmailStr
    subject: str = Field(min_length=1, max_length=130, pattern=r"^[^\r\n]+$")
    body: str = Field(min_length=1, max_length=3000)


class Decision(BaseModel):
    decision: Literal["approve", "reject"]
    fingerprint: str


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


def fingerprint(d):
    return hashlib.sha256(
        json.dumps(d["envelope"], sort_keys=True).encode() + d["attachment"]
    ).hexdigest()


def install(app, engine, source, snapshot):
    @app.middleware("http")
    async def protect(request: Request, call_next):
        origin = request.headers.get("origin")
        if (
            request.method not in ("GET", "HEAD")
            and origin
            and urlsplit(origin).netloc != request.headers.get("host")
        ):
            return Response(status_code=403)
        started = now()
        result = await call_next(request)
        if request.url.path == "/transcribe" and hasattr(request.state, "actor"):
            with engine().begin() as db:
                log(
                    db,
                    request.state.actor,
                    "Voice transcription",
                    str(result.status_code),
                    now() - started,
                )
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
        request.state.actor = dict(user)
        return request.state.actor

    def analyst(u=Depends(current)):
        require(u, "admin", "analyst", "demo")
        limit(("agent", u["id"]), 24)
        limit(("workspace", u["org"]), 80)
        limit("provider", 120)
        return u

    app.include_router(router, dependencies=[Depends(analyst)])

    def profile(u):
        return dict(
            name=u["name"],
            role=u["role"],
            org=u["org"],
            prefs=u["prefs"],
            delivery=u["role"] == "admin" and reports.configured(u["org"]),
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
        if not tenant:
            from sqlalchemy import literal

            db.execute(
                insert(entries).from_select(
                    ["org", "day", "category", "customer", "cents"],
                    select(
                        literal(u["org"]),
                        source.c.day,
                        source.c.category,
                        source.c.customer,
                        source.c.cents,
                    ),
                )
            )
        return u

    def session(db, u, response):
        db.execute(delete(sessions).where(sessions.c.expires <= now()))
        expired = select(users.c.org).where(
            users.c.role == "demo",
            ~users.c.id.in_(select(sessions.c.owner)),
            users.c.id != u["id"],
        )
        for table in (drafts, turns, entries, audit, users):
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

    @app.post("/preferences")
    def prefs(body: Preferences, u=Depends(current)):
        with engine().begin() as db:
            db.execute(
                update(users)
                .where(users.c.id == u["id"])
                .values(prefs=body.model_dump())
            )
            log(db, u, "Preferences updated")
        return profile(dict(u, prefs=body.model_dump()))

    @app.get("/overview")
    def overview(months: int = 6, u=Depends(current)):
        if not 1 <= months <= 12:
            raise HTTPException(422, "Invalid period.")
        return snapshot(months, tenant=u["org"])

    @app.get("/history")
    def history(u=Depends(current)):
        with engine().connect() as db:
            rows = db.execute(
                select(turns).where(scope(turns, u)).order_by(turns.c.created.desc())
            ).mappings()
            return [
                dict(
                    id=r["id"],
                    created=r["created"],
                    question=r["payload"]["question"],
                    **r["payload"]["result"],
                )
                for r in rows
            ]

    @app.delete("/history/{id}")
    def forget(id: str, u=Depends(current)):
        with engine().begin() as db:
            owned(db, turns, u, id)
            db.execute(delete(drafts).where(scope(drafts, u), drafts.c.turn == id))
            db.execute(delete(turns).where(scope(turns, u), turns.c.id == id))
            log(db, u, "Saved analysis deleted")
        return {"ok": True}

    @app.post("/ask")
    def ask(q: Question, u=Depends(analyst)):
        start = now()
        if q.parent and u["prefs"]["remember"]:
            with engine().connect() as db:
                q._context = owned(db, turns, u, q.parent)["payload"]["plan"]

        def save(result, plan, data):
            id = uid() if u["prefs"]["remember"] else None
            with engine().begin() as db:
                if id:
                    db.execute(
                        insert(turns).values(
                            id=id,
                            org=u["org"],
                            owner=u["id"],
                            created=now(),
                            payload=dict(
                                question=q.question,
                                result=result,
                                plan=plan,
                                data=data,
                                parent=q.parent,
                            ),
                        )
                    )
                log(
                    db,
                    u,
                    "Analysis completed",
                    "Dashboard guide"
                    if result.get("guide")
                    else ("Local fallback" if result["warning"] else "Groq"),
                    now() - start,
                    q._tokens,
                )
            return dict(id=id)

        def run():
            for line in stream(
                q, lambda months, end: snapshot(months, end, tenant=u["org"]), save
            ):
                if "error" in json.loads(line):
                    with engine().begin() as db:
                        log(db, u, "Analysis unavailable", "", now() - start, q._tokens)
                yield line

        return StreamingResponse(
            run(),
            media_type="application/x-ndjson",
            headers={"X-Accel-Buffering": "no"},
        )

    def document(db, u, id):
        p = owned(db, turns, u, id)["payload"]
        return reports.pdf(dict(**p["result"], data=p["data"]))

    def download(data):
        return Response(
            data,
            media_type="application/pdf",
            headers={"Content-Disposition": 'inline; filename="VoiceOps-report.pdf"'},
        )

    @app.get("/reports/{id}")
    def report(id: str, u=Depends(analyst)):
        with engine().begin() as db:
            data = document(db, u, id)
            log(db, u, "PDF opened", id)
        return download(data)

    @app.post("/reports/{id}/draft")
    def draft(id: str, body: Envelope, u=Depends(analyst)):
        require(u, "admin", "demo")
        with engine().begin() as db:
            d = dict(
                id=uid(),
                org=u["org"],
                owner=u["id"],
                turn=id,
                envelope=body.model_dump(),
                attachment=document(db, u, id),
                status="pending",
            )
            db.execute(insert(drafts).values(**d))
            log(db, u, "Email prepared", d["id"])
            return dict(id=d["id"], fingerprint=fingerprint(d), **d["envelope"])

    @app.get("/drafts/{id}/attachment")
    def attachment(id: str, u=Depends(current)):
        with engine().connect() as db:
            return download(owned(db, drafts, u, id)["attachment"])

    @app.post("/drafts/{id}/decision")
    def decide(id: str, body: Decision, u=Depends(current)):
        require(u, "admin", "demo")
        sending = body.decision == "approve"
        with engine().begin() as db:
            d = owned(db, drafts, u, id)
            if not hmac.compare_digest(fingerprint(d), body.fingerprint):
                raise HTTPException(409, "Review the current attachment and recipient.")
            if sending and not profile(u)["delivery"]:
                raise HTTPException(403, "Gmail delivery is disabled.")
            status = "sending" if sending else "rejected"
            changed = db.execute(
                update(drafts)
                .where(
                    scope(drafts, u), drafts.c.id == id, drafts.c.status == "pending"
                )
                .values(status=status)
            )
            if changed.rowcount != 1:
                raise HTTPException(409, "This request was already handled.")
            log(db, u, "Email approved" if sending else "Email rejected", id)
        if sending:
            try:
                reports.deliver(d["envelope"], d["attachment"])
                status = "sent"
            except Exception:
                status = "unconfirmed"
            with engine().begin() as db:
                db.execute(
                    update(drafts).where(drafts.c.id == id).values(status=status)
                )
                log(db, u, "Email " + status, id)
        return dict(status=status)

    @app.get("/activity")
    def activity(u=Depends(current)):
        condition = audit.c.org == u["org"] if u["role"] == "admin" else scope(audit, u)
        with engine().connect() as db:
            rows = db.execute(
                select(audit, users.c.name)
                .join(users, users.c.id == audit.c.owner)
                .where(condition)
                .order_by(audit.c.created.desc())
                .limit(100)
            ).mappings()
            return [
                dict(r, name="Demo" if r["name"].startswith("demo-") else r["name"])
                for r in rows
            ]
