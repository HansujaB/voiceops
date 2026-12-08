import os
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from random import Random

from dotenv import load_dotenv
from fastapi import FastAPI, Query
from fastapi.responses import StreamingResponse
from agents import Question, stream
from sqlalchemy import (
    Column,
    Date,
    ForeignKey,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    func,
    select,
)

load_dotenv(Path(__file__).resolve().parents[1] / ".env.local")
engine = create_engine(os.getenv("DATABASE_URL", "sqlite:///voiceops.db"))
schema = MetaData()
customers = Table(
    "customers",
    schema,
    Column("id", Integer, primary_key=True),
    Column("name", String, nullable=False),
)
ledger = Table(
    "ledger",
    schema,
    Column("id", Integer, primary_key=True),
    Column("day", Date, nullable=False),
    Column("category", String, nullable=False),
    Column("customer", ForeignKey("customers.id")),
    Column("cents", Integer, nullable=False),
)


def seed():
    schema.create_all(engine)
    rng = Random(42)
    with engine.begin() as db:
        if db.scalar(select(func.count()).select_from(ledger)):
            return
        names = [
            a + " " + b
            for a in (
                "Birch",
                "Atlas",
                "Cedar",
                "Delta",
                "Evergreen",
                "Finch",
                "Grove",
                "Harbor",
                "Indigo",
                "Juniper",
                "Kite",
                "Lumen",
            )
            for b in ("Labs", "Systems", "Studio", "Group", "Works", "Digital")
        ]
        db.execute(
            customers.insert(), [dict(id=i, name=n) for i, n in enumerate(names, 1)]
        )
        rows = []
        for i in range(24):
            year, month = divmod(2024 * 12 + 11 + i, 12)

            def day():
                return date(year, month + 1, rng.randint(1, 28))

            for customer in range(1, 73):
                tier = ["Enterprise", "Growth", "Starter"][customer % 3]
                if i == 23 and tier == "Enterprise" and customer <= 24:
                    continue
                price = {"Enterprise": 3000, "Growth": 1400, "Starter": 500}[tier]
                amount = int(price * (76 + i * 2) * rng.uniform(0.91, 1.09))
                rows.append(
                    dict(day=day(), category=tier, customer=customer, cents=amount)
                )
            for category, cost in zip(
                ["Payroll", "Cloud", "Marketing", "Operations"],
                [42000, 14500, 13000, 7800],
            ):
                rows.append(
                    dict(
                        day=day(),
                        category=category,
                        customer=None,
                        cents=int(cost * (78 + i) * rng.uniform(0.91, 1.1)),
                    )
                )
        db.execute(ledger.insert(), rows)


@asynccontextmanager
async def lifespan(app):
    seed()
    yield
    engine.dispose()


app = FastAPI(title="VoiceOps", lifespan=lifespan)
from voice import router as voice_router
app.include_router(voice_router)


@app.get("/health")
def health():
    with engine.connect() as db:
        return {"ready": bool(db.scalar(select(func.count()).select_from(ledger)))}


@app.get("/overview")
def overview(months: int = Query(6, ge=1, le=12)):
    return snapshot(months)


def snapshot(months, end=None):
    totals = defaultdict(lambda: defaultdict(int))
    groups = defaultdict(lambda: defaultdict(int))
    counts = defaultdict(lambda: defaultdict(int))
    c = ledger.c
    with engine.connect() as db:
        if db.dialect.name == "postgresql":
            db.exec_driver_sql("SET TRANSACTION READ ONLY")
        for day, category, customer, cents in db.execute(
            select(c.day, c.category, c.customer, c.cents)
        ):
            key = day.isoformat()[:7]
            kind = "revenue" if customer is not None else "expenses"
            totals[key][kind] += cents
            groups[key][category] += cents
            counts[key][category] += 1
    dates = sorted(totals)
    if end:
        if end not in dates:
            raise ValueError("Unavailable month")
        dates = dates[: dates.index(end) + 1]
    if len(dates) < months * 2:
        raise ValueError("Insufficient comparison history")

    def period(keys):
        revenue, expenses = [
            sum(totals[k][field] for k in keys) for field in ("revenue", "expenses")
        ]
        return dict(revenue=revenue, expenses=expenses, profit=revenue - expenses)

    current, previous = dates[-months:], dates[-2 * months : -months]
    return dict(
        current=period(current),
        previous=period(previous),
        comparison=[previous[0], previous[-1]],
        series=[dict(month=k, **period([k])) for k in current],
        breakdown=[
            dict(
                name=n,
                invoices=sum(counts[k][n] for k in current),
                prior_invoices=sum(counts[k][n] for k in previous),
                current=sum(groups[k][n] for k in current),
                previous=sum(groups[k][n] for k in previous),
            )
            for n in sorted({n for g in groups.values() for n in g})
        ],
    )


@app.post("/ask")
def ask(question: Question):
    return StreamingResponse(
        stream(question, snapshot),
        media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )
