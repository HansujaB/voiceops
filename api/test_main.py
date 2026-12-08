import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
import main


@pytest.fixture
def client(tmp_path, monkeypatch):
    url = os.getenv("TEST_DATABASE_URL", f"sqlite:///{tmp_path}/test.db")
    monkeypatch.setattr(main, "engine", create_engine(url))
    with TestClient(main.app) as client:
        yield client


def test_seed_and_validation(client):
    assert client.get("/health").json()["ready"]
    before = client.get("/overview").json()
    main.seed()
    assert before == client.get("/overview").json()
    for months in [0, 13, "abc"]:
        assert client.get(f"/overview?months={months}").status_code == 422


@pytest.mark.parametrize("months", [1, 3, 6, 12])
def test_totals(client, months):
    data = client.get(f"/overview?months={months}").json()
    assert len(data["series"]) == months
    for field, value in data["current"].items():
        assert value == sum(m[field] for m in data["series"])
    for period in ["current", "previous"]:
        t = data[period]
        assert t["profit"] == t["revenue"] - t["expenses"]
        assert sum(row[period] for row in data["breakdown"]) == t["revenue"] + t["expenses"]
    if months == 1:
        assert data["current"]["revenue"] < data["previous"]["revenue"]

