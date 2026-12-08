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
        import workspace

        workspace.limits.clear()
        monkeypatch.delenv("GROQ_API_KEY", raising=False)
        assert client.post("/demo").status_code == 200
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


def test_isolation_and_permissions(client):
    import json

    original = events(client, "revenue")[-1]["id"]
    assert client.get("/reports/" + original).content.startswith(b"%PDF")
    owner = {"name": "owner", "password": "a-test-passphrase"}
    assert client.post("/register", json=owner).status_code == 200
    assert client.get("/history").json() == []
    assert client.get("/reports/" + original).status_code == 404
    assert client.delete("/history/" + original).status_code == 404
    assert (
        client.post("/ask", json={"question": "profit", "parent": original}).status_code
        == 404
    )
    viewer = dict(owner, name="reader")
    assert client.post("/members", json=dict(viewer, role="viewer")).status_code == 200
    assert client.post("/logout").status_code == 200
    assert client.get("/overview").status_code == 401
    assert client.post("/login", json=viewer).status_code == 200
    assert client.get("/overview").status_code == 200
    assert client.post("/ask", json={"question": "profit"}).status_code == 403
    assert client.post("/transcribe", content=b"x").status_code == 403
    assert client.post("/members", json=dict(viewer, role="admin")).status_code == 403


def test_memory_and_deletion(client):
    import json

    first = events(client, "last month revenue")[-1]
    reply = client.post(
        "/ask", json={"question": "And the previous period?", "parent": first["id"]}
    )
    result = json.loads(reply.text.splitlines()[-1])
    assert result["period"] == "2026-10 vs 2026-09"
    assert "Revenue" in result["answer"]
    assert len(client.get("/history").json()) == 2
    assert client.delete("/history/" + first["id"]).status_code == 200
    assert client.get("/reports/" + first["id"]).status_code == 404
    client.post("/preferences", json={"remember": False})
    assert events(client, "profit")[-1]["id"] is None
    assert len(client.get("/history").json()) == 1


def test_approval_is_bound_and_single_use(client, monkeypatch):
    import reports

    client.post("/register", json={"name": "sender", "password": "test-passphrase"})
    calls = []
    monkeypatch.setattr(reports, "configured", lambda org: True)
    monkeypatch.setattr(
        reports, "deliver", lambda envelope, pdf: calls.append((envelope, pdf))
    )
    turn = events(client, "profit")[-1]["id"]
    envelope = dict(
        recipient="finance@example.com", subject="Review", body="See attachment."
    )
    d = client.post("/reports/" + turn + "/draft", json=envelope).json()
    path = "/drafts/" + d["id"]
    attachment = client.get(path + "/attachment").content
    assert attachment.startswith(b"%PDF") and calls == []
    assert (
        client.post(
            path + "/decision", json=dict(decision="approve", fingerprint="wrong")
        ).status_code
        == 409
    )
    decision = dict(decision="approve", fingerprint=d["fingerprint"])
    assert client.post(path + "/decision", json=decision).json()["status"] == "sent"
    assert client.post(path + "/decision", json=decision).status_code == 409
    assert calls == [(envelope, attachment)]
    assert any(e["action"] == "Email sent" for e in client.get("/activity").json())


def test_demo_cannot_deliver_and_invalid_audio(client):
    assert client.post("/transcribe", content=b"bad").status_code == 422
    turn = events(client, "profit")[-1]["id"]
    d = client.post(
        "/reports/" + turn + "/draft",
        json=dict(recipient="test@example.com", subject="Report", body="Review"),
    ).json()
    path = "/drafts/" + d["id"] + "/decision"
    assert (
        client.post(
            path, json=dict(decision="approve", fingerprint=d["fingerprint"])
        ).status_code
        == 403
    )
    assert (
        client.post(
            path, json=dict(decision="reject", fingerprint=d["fingerprint"])
        ).json()["status"]
        == "rejected"
    )


def test_financial_evaluations(client):
    for question, expected in [
        ("last month revenue", "$26,365.49"),
        ("last month profit", "$39,534.17"),
        ("last month expenses", "$75,328.96"),
        ("last month margin", "34.4%"),
    ]:
        assert expected in events(client, question)[-1]["answer"]


def test_retry_is_bounded(monkeypatch):
    import agents, httpx

    monkeypatch.setenv("GROQ_API_KEY", "test")
    calls = []

    def post(*args, **kwargs):
        calls.append(1)
        return httpx.Response(503, request=httpx.Request("POST", "https://example.org"))

    monkeypatch.setattr(agents.httpx, "post", post)
    with pytest.raises(agents.Unavailable):
        agents.complete([])
    assert len(calls) == 2


def test_limits_and_origin(client):
    import workspace

    assert (
        client.post("/logout", headers={"Origin": "https://example.org"}).status_code
        == 403
    )
    workspace.limit("test", 1)
    with pytest.raises(workspace.HTTPException) as error:
        workspace.limit("test", 1)
    assert error.value.status_code == 429


def test_model_cannot_reset_relative_followup(client, monkeypatch):
    import agents, json

    first = events(client, "last month revenue")[-1]

    def model(*a, **kwargs):
        if "tools" not in kwargs:
            return {"content": '{"ids":[]}'}
        wrong = dict(topics=["revenue"], months=6, end="2026-11", unsupported=False)
        return {
            "tool_calls": [
                {"function": {"name": "compare_ledger", "arguments": json.dumps(wrong)}}
            ]
        }

    monkeypatch.setattr(agents, "complete", model)
    for unit, expected in [
        ("month", "2026-10 vs 2026-09"),
        ("quarter", "2026-07 to 2026-09 vs 2026-04 to 2026-06"),
    ]:
        response = client.post(
            "/ask",
            json=dict(
                question="What about the previous " + unit + "?", parent=first["id"]
            ),
        )
        assert json.loads(response.text.splitlines()[-1])["period"] == expected


@pytest.mark.parametrize(
    "question",
    [
        "Explain what these reports are about. I don't know. I am a new person.",
        "Can you walk me through this dashboard?",
        "What do these numbers mean?",
    ],
)
def test_dashboard_guide_uses_ledger_without_provider(client, monkeypatch, question):
    import agents

    monkeypatch.setattr(
        agents, "complete", lambda *a, **k: pytest.fail("Guide should work offline")
    )
    result = events(client, question)[-1]
    totals = client.get("/overview?months=6").json()["current"]
    assert result["guide"] and not result["warning"] and not result["unsupported"]
    assert "June 2026 through November 2026" in result["answer"]
    assert "Net profit is revenue minus expenses" in result["answer"]
    for value in totals.values():
        assert agents.usd(value) in result["answer"]
    assert client.get("/reports/" + result["id"]).content.startswith(b"%PDF")


def test_tool_rejection_is_not_an_outage(client, monkeypatch):
    import agents, httpx

    monkeypatch.setenv("GROQ_API_KEY", "test")
    monkeypatch.setattr(
        agents.httpx,
        "post",
        lambda *a, **k: httpx.Response(
            400, json={"error": {"code": "tool_use_failed"}}
        ),
    )
    result = events(client, "Compare revenue and expenses")[-1]
    assert "could not interpret" in result["warning"]
    assert "unavailable" not in result["warning"]
    assert result["facts"]
