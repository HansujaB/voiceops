import os
from contextlib import asynccontextmanager
from pathlib import Path

import workspace
from dotenv import load_dotenv
from fastapi import FastAPI
from sqlalchemy import create_engine, text

load_dotenv(Path(__file__).resolve().parents[1] / ".env.local")
engine = create_engine(os.getenv("DATABASE_URL", "sqlite:///travel.db"))


@asynccontextmanager
async def lifespan(app):
    workspace.meta.create_all(engine)
    yield
    engine.dispose()


app = FastAPI(title="VoiceOps Travel", lifespan=lifespan)
workspace.install(app, lambda: engine)


@app.get("/health")
def health():
    with engine.connect() as db:
        return {"ready": db.scalar(text("SELECT 1")) == 1}
