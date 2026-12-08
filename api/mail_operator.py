"""Record a manual Gmail handoff. This command has no mailbox access."""

import argparse
import json

from main import engine
from workspace import deliver

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["claim", "receipt"])
    p.add_argument("call")
    p.add_argument(
        "evidence",
        help="Approved SHA-256 for claim, verified Gmail message ID for receipt",
    )
    a = p.parse_args()
    with engine.begin() as db:
        m = deliver(db, a.call, a.action, a.evidence)
    print(json.dumps(m))
