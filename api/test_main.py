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
        assert (
            sum(row[period] for row in data["breakdown"])
            == t["revenue"] + t["expenses"]
        )
    if months == 1:
        assert data["current"]["revenue"] < data["previous"]["revenue"]


def events(client, question):
    import json

    response = client.post("/ask", json={"question": question, "months": 6})
    assert response.status_code == 200
    return [json.loads(line) for line in response.text.splitlines()]


def test_live_contract(client, monkeypatch):
    import agents, json

    calls = []

    def model(messages, **options):
        calls.append(messages)
        if len(calls) == 1:
            plan = dict(
                topics=["revenue", "expenses", "profit"],
                months=1,
                end="2026-11",
                unsupported=False,
            )
            return {
                "tool_calls": [
                    {
                        "function": {
                            "name": "compare_ledger",
                            "arguments": json.dumps(plan),
                        }
                    }
                ]
            }
        return {"content": '{"ids":[1]}'}

    monkeypatch.setattr(agents, "complete", model)
    items = events(
        client, "Compare last month's revenue with expenses and profit and email me."
    )
    assert [x["step"] for x in items[:-1]] == [
        "Orchestrator",
        "Database",
        "Analytics",
        "Reporting",
    ]
    result = items[-1]
    assert result["unsupported"] and not result["warning"]
    assert "$27,992.71" in result["answer"]
    assert "24 to 16" in result["answer"]
    assert "Profit fell" in result["answer"]
    assert result["period"] == "2026-11 vs 2026-10"
    assert "Enterprise invoice count went from 24 to 16." in result["facts"]
    assert len(calls) == 2 and "$26,365.49" in calls[1][1]["content"]


def test_no_key(client, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    result = events(client, "profit margin")[-1]
    assert "Local summary" in result["warning"] and "Profit margin" in result["answer"]
    assert "error" in events(client, "delete the ledger")[-1]
    assert client.post("/ask", json={"question": "  "}).status_code == 422


def test_rate_limit(client, monkeypatch):
    import agents, httpx

    monkeypatch.setenv("GROQ_API_KEY", "test-only")
    monkeypatch.setattr(agents.httpx, "post", lambda *a, **k: httpx.Response(429))
    result = events(client, "revenue")[-1]
    assert "rate limit" in result["warning"] and result["facts"]


def test_invalid_tool(client, monkeypatch):
    import agents

    monkeypatch.setattr(
        agents,
        "complete",
        lambda *a, **k: {
            "tool_calls": [{"function": {"name": "delete", "arguments": "{}"}}]
        },
    )
    result = events(client, "delete revenue")[-1]
    assert "invalid plan" in result["warning"]
    assert client.get("/health").json()["ready"]


def test_missing_history(client, monkeypatch):
    import agents

    monkeypatch.setattr(
        agents,
        "route",
        lambda q: dict(
            plan=agents.Plan(
                topics=["profit"], months=1, end="2024-12", unsupported=False
            ),
            warning="",
        ),
    )
    assert "history" in events(client, "December 2024 profit")[-1]["error"]


def test_report_rejects_invented_cause(monkeypatch):
    import agents

    monkeypatch.setattr(
        agents,
        "complete",
        lambda *a, **k: {"content": "Revenue fell because profit dropped."},
    )
    result = agents.report(
        dict(
            facts=["Revenue fell."],
            highlights=["Revenue fell."],
            warning="",
            period="November",
        ),
        agents.Question(question="Why?"),
    )
    assert "because profit" not in result["answer"]
    assert "cannot establish" in result["answer"]
    assert result["warning"]
