import os
from collections import defaultdict
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from random import Random

from dotenv import load_dotenv
from fastapi import FastAPI, Query
from sqlalchemy import Column, Date, ForeignKey, Integer, MetaData, String, Table, create_engine, func, select

load_dotenv(Path(__file__).resolve().parents[1] / ".env.local")
engine = create_engine(os.getenv("DATABASE_URL", "sqlite:///voiceops.db"))
schema = MetaData()
customers = Table("customers", schema, Column("id", Integer, primary_key=True),
                  Column("name", String, nullable=False))
ledger = Table("ledger", schema, Column("id", Integer, primary_key=True),
               Column("day", Date, nullable=False), Column("category", String, nullable=False),
               Column("customer", ForeignKey("customers.id")), Column("cents", Integer, nullable=False))


def seed():
    schema.create_all(engine)
    rng = Random(42)
    with engine.begin() as db:
        if db.scalar(select(func.count()).select_from(ledger)):
            return
        names = [a + " " + b for a in ("Birch", "Atlas", "Cedar", "Delta", "Evergreen", "Finch",
                                         "Grove", "Harbor", "Indigo", "Juniper", "Kite", "Lumen")
                 for b in ("Labs", "Systems", "Studio", "Group", "Works", "Digital")]
        db.execute(customers.insert(), [dict(id=i, name=n) for i, n in enumerate(names, 1)])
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
                amount = int(price * (76 + i * 2) * rng.uniform(.91, 1.09))
                rows.append(dict(day=day(), category=tier, customer=customer, cents=amount))
            for category, cost in zip(["Payroll", "Cloud", "Marketing", "Operations"], [42000,14500,13000,7800]):
                rows.append(dict(day=day(), category=category, customer=None,
                                 cents=int(cost * (78 + i) * rng.uniform(.91, 1.1))))
        db.execute(ledger.insert(), rows)


@asynccontextmanager
async def lifespan(app):
    seed()
    yield
    engine.dispose()


app = FastAPI(title="VoiceOps", lifespan=lifespan)


@app.get("/health")
def health():
    with engine.connect() as db:
        return {"ready": bool(db.scalar(select(func.count()).select_from(ledger)))}


@app.get("/overview")
def overview(months: int = Query(6, ge=1, le=12)):
    totals = defaultdict(lambda: defaultdict(int))
    groups = defaultdict(lambda: defaultdict(int))
    c = ledger.c
    with engine.connect() as db:
        for day, category, customer, cents in db.execute(select(c.day, c.category, c.customer, c.cents)):
            key = day.isoformat()[:7]
            kind = "revenue" if customer is not None else "expenses"
            totals[key][kind] += cents
            groups[key][category] += cents
    dates = sorted(totals)
    def period(keys):
        revenue, expenses = [sum(totals[k][field] for k in keys) for field in ("revenue", "expenses")]
        return dict(revenue=revenue, expenses=expenses, profit=revenue-expenses)
    current, previous = dates[-months:], dates[-2*months:-months]
    return dict(current=period(current), previous=period(previous),
                series=[dict(month=k, **period([k])) for k in current],
                breakdown=[dict(name=n, current=sum(groups[k][n] for k in current),
                                previous=sum(groups[k][n] for k in previous))
                           for n in sorted({n for g in groups.values() for n in g})])

