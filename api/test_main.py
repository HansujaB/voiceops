import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
import main, agents, travel, workspace


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(
        main, "engine", create_engine("sqlite:///" + str(tmp_path / "test.db"))
    )
    with TestClient(main.app) as c:
        c.post("/demo")
        yield c


def ask(c, id, q):
    with c.websocket_connect(
        "/listen/" + id, headers={"origin": "http://localhost:3000"}
    ) as ws:
        ws.send_json(dict(type="ask", text=q))
        while True:
            m = ws.receive_json()
            assert m["type"] != "error", m
            if m["type"] == "result":
                return m["call"]


def test_recovery_and_approval(client):
    c = client
    id = c.post("/calls", json={}).json()["id"]
    url = "/calls/" + id + "/action"

    def act(kind, v, code=""):
        return c.post(url, json=dict(kind=kind, version=v, code=code))

    assert act("failure", 0).is_success
    a = ask(c, id, "Find options under 5000")
    assert a["turns"][0]["retry"]
    b = ask(c, id, "Overnight trains before 9 tomorrow")
    assert [x["code"] for x in b["turns"][-1]["offers"]] == ["T41"]
    assert not b["state"]["booking"]
    assert act("book", 3, "F21").status_code == 409
    m = act("book", 3, "T41").json()["mail"]
    assert act("book", 3, "T41").status_code == 409
    assert act("approve", 4, "bad").status_code == 409
    assert act("approve", 4, m["fingerprint"]).is_success
    with main.engine.begin() as db:
        workspace.deliver(db, id, "claim", m["fingerprint"])
        with pytest.raises(ValueError):
            workspace.deliver(db, id, "claim", m["fingerprint"])
        workspace.deliver(db, id, "receipt", "test-id")
    assert c.get("/calls/" + id).json()["mail"]["status"] == "verified"


def test_topic_change(client, monkeypatch):
    async def stale(*args):
        return agents.Plan(intent="search", mode="train")

    monkeypatch.setattr(agents, "model", stale)
    id = client.post("/calls", json={}).json()["id"]
    ask(client, id, "Find trains")
    r = ask(client, id, "What about my refund?")
    assert r["turns"][-1]["citation"]["id"] == "C01"
    assert not r["state"]["refund"]
    assert client.post(
        "/calls/" + id + "/action", json=dict(version=2, kind="refund")
    ).json()["state"]["refund"]


def test_isolation(client):
    id = client.post("/calls", json={}).json()["id"]
    client.post("/demo")
    assert client.get("/calls/" + id).status_code == 404
    assert client.get("/calls").json() == []


def test_connection(client):
    id = client.post("/calls", json={"scenario": "connection"}).json()["id"]
    r = ask(client, id, "refund")
    assert "eligible" not in r["turns"][-1]
    assert "brief" in ask(client, id, "human handoff")["turns"][-1]


@pytest.mark.parametrize("scenario", travel.SCENARIOS)
def test_limits(scenario):
    s = travel.initial(scenario)
    for a in travel.options(s):
        assert a["arrive"] > a["depart"]
    s.update(budget=1)
    assert not travel.options(s)
    assert travel.retrieve("सामान", s)["id"] == "B05"


def test_playback_does_not_expire_review(client):
    id = client.post("/calls", json={}).json()["id"]
    row = ask(client, id, "human handoff")
    tid = row["turns"][0]["id"]
    path = "/calls/" + id
    for ms in (760, 999):
        assert client.post(f"{path}/playback/{tid}?ms={ms}").is_success
    result = client.post(
        path + "/action", json=dict(kind="queue", version=row["version"])
    ).json()
    assert result["state"]["escalated"]
    assert result["turns"][0]["audio_ms"] == 760
