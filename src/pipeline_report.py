#!/usr/bin/env python3
"""Monday.com sales pipeline report.

Reads a deals board through the Monday.com GraphQL API and writes a Markdown
report: deals and money per stage, plus deals that have gone stale.

Standard library only, so it runs on a plain GitHub Actions runner.

Settings come from environment variables (see README.md):
  MONDAY_API_TOKEN   required, keep it in a GitHub Actions secret
  BOARD_ID           required, the number in your board's URL
  STAGE_COLUMN_ID    optional, defaults to the first Status column
  VALUE_COLUMN_ID    optional, defaults to the first Numbers column
  STALE_DAYS         optional, default 14
  CLOSED_STAGES      optional, comma list, default "Won,Lost,Closed Won,Closed Lost,Done"
  WON_STAGES         optional, comma list, default "Won,Closed Won"
  STAGE_ORDER        optional, comma list to force the order of stages in the report
  CURRENCY           optional symbol, default "$"
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone

API_URL = "https://api.monday.com/v2"
API_VERSION = "2024-10"
PAGE_SIZE = 200

FIRST_PAGE = """
query ($ids: [ID!], $limit: Int!) {
  boards(ids: $ids) {
    name
    columns { id title type }
    items_page(limit: $limit) {
      cursor
      items { id name updated_at column_values { id type text } }
    }
  }
}
"""

NEXT_PAGE = """
query ($cursor: String!, $limit: Int!) {
  next_items_page(cursor: $cursor, limit: $limit) {
    cursor
    items { id name updated_at column_values { id type text } }
  }
}
"""


class ConfigError(Exception):
    pass


@dataclass
class Deal:
    id: str
    name: str
    stage: str
    value: float
    updated_at: datetime | None


@dataclass
class Config:
    token: str
    board_id: str
    stage_column_id: str = ""
    value_column_id: str = ""
    stale_days: int = 14
    closed_stages: list[str] = field(default_factory=lambda: ["Won", "Lost", "Closed Won", "Closed Lost", "Done"])
    won_stages: list[str] = field(default_factory=lambda: ["Won", "Closed Won"])
    stage_order: list[str] = field(default_factory=list)
    currency: str = "$"


def _split(text: str) -> list[str]:
    return [p.strip() for p in text.split(",") if p.strip()]


def config_from_env(env=os.environ) -> Config:
    token = env.get("MONDAY_API_TOKEN", "").strip()
    board = env.get("BOARD_ID", "").strip()
    if not token:
        raise ConfigError("MONDAY_API_TOKEN is not set. Add it as a repository secret (see README.md).")
    if not board.isdigit():
        raise ConfigError("BOARD_ID must be the number from your board's URL, e.g. 1234567890.")
    cfg = Config(token=token, board_id=board)
    cfg.stage_column_id = env.get("STAGE_COLUMN_ID", "").strip()
    cfg.value_column_id = env.get("VALUE_COLUMN_ID", "").strip()
    try:
        cfg.stale_days = int(env.get("STALE_DAYS", "14") or "14")
    except ValueError:
        raise ConfigError("STALE_DAYS must be a whole number.")
    if env.get("CLOSED_STAGES", "").strip():
        cfg.closed_stages = _split(env["CLOSED_STAGES"])
    if env.get("WON_STAGES", "").strip():
        cfg.won_stages = _split(env["WON_STAGES"])
    cfg.stage_order = _split(env.get("STAGE_ORDER", ""))
    cfg.currency = env.get("CURRENCY", "$") or "$"
    return cfg


# ---------------------------------------------------------------- API

def graphql(token: str, query: str, variables: dict, opener=urllib.request.urlopen) -> dict:
    body = json.dumps({"query": query, "variables": variables}).encode()
    req = urllib.request.Request(
        API_URL,
        data=body,
        headers={
            "Authorization": token,
            "Content-Type": "application/json",
            "API-Version": API_VERSION,
        },
    )
    try:
        with opener(req, timeout=60) as resp:
            payload = json.loads(resp.read().decode())
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Monday.com returned HTTP {e.code}. Check the token and board access.") from None
    except urllib.error.URLError as e:
        raise RuntimeError(f"Could not reach Monday.com: {e.reason}") from None
    if payload.get("errors"):
        msgs = "; ".join(str(e.get("message", e)) for e in payload["errors"])
        raise RuntimeError(f"Monday.com API error: {msgs}")
    if payload.get("error_message"):
        raise RuntimeError(f"Monday.com API error: {payload['error_message']}")
    return payload["data"]


def fetch_board(cfg: Config, call=graphql) -> dict:
    """Return {"name", "columns", "items"} with every item, following pagination."""
    data = call(cfg.token, FIRST_PAGE, {"ids": [cfg.board_id], "limit": PAGE_SIZE})
    boards = data.get("boards") or []
    if not boards:
        raise RuntimeError(f"Board {cfg.board_id} was not found, or this token cannot see it.")
    board = boards[0]
    page = board["items_page"]
    items = list(page["items"])
    cursor = page.get("cursor")
    while cursor:
        nxt = call(cfg.token, NEXT_PAGE, {"cursor": cursor, "limit": PAGE_SIZE})["next_items_page"]
        items.extend(nxt["items"])
        cursor = nxt.get("cursor")
    return {"name": board["name"], "columns": board["columns"], "items": items}


# ---------------------------------------------------------------- parsing

def pick_columns(columns: list[dict], cfg: Config) -> tuple[dict, dict]:
    by_id = {c["id"]: c for c in columns}

    def choose(wanted: str, kind: str, label: str) -> dict:
        if wanted:
            if wanted not in by_id:
                have = ", ".join(f"{c['id']} ({c['title']})" for c in columns)
                raise ConfigError(f"{label} '{wanted}' not found on the board. Columns: {have}")
            return by_id[wanted]
        for c in columns:
            if c["type"] == kind:
                return c
        raise ConfigError(f"No {kind} column found for {label}. Set it explicitly.")

    return (
        choose(cfg.stage_column_id, "status", "STAGE_COLUMN_ID"),
        choose(cfg.value_column_id, "numbers", "VALUE_COLUMN_ID"),
    )


_NUM = re.compile(r"-?\d[\d,]*\.?\d*|-?\.\d+")


def parse_money(text: str | None) -> float:
    """'$12,500' -> 12500.0; blanks and junk -> 0.0."""
    if not text:
        return 0.0
    m = _NUM.search(text.replace(" ", ""))
    if not m:
        return 0.0
    try:
        return float(m.group().replace(",", ""))
    except ValueError:
        return 0.0


def parse_time(text: str | None) -> datetime | None:
    if not text:
        return None
    try:
        return datetime.fromisoformat(text.replace("Z", "+00:00")).astimezone(timezone.utc)
    except ValueError:
        return None


def build_deals(items: list[dict], stage_col: dict, value_col: dict) -> list[Deal]:
    deals = []
    for it in items:
        cv = {c["id"]: c for c in it.get("column_values", [])}
        stage = (cv.get(stage_col["id"], {}).get("text") or "").strip() or "(no stage)"
        value = parse_money(cv.get(value_col["id"], {}).get("text"))
        deals.append(Deal(it["id"], it["name"], stage, value, parse_time(it.get("updated_at"))))
    return deals


# ---------------------------------------------------------------- analysis

def _ci(names: list[str]) -> set[str]:
    return {n.lower() for n in names}


def analyse(deals: list[Deal], cfg: Config, now: datetime) -> dict:
    closed, won = _ci(cfg.closed_stages), _ci(cfg.won_stages)
    stages: dict[str, dict] = {}
    for d in deals:
        s = stages.setdefault(d.stage, {"stage": d.stage, "count": 0, "value": 0.0})
        s["count"] += 1
        s["value"] += d.value

    order = {n.lower(): i for i, n in enumerate(cfg.stage_order)}

    def sort_key(s):
        n = s["stage"].lower()
        if n in order:
            return (0, order[n], n)
        if n in closed:
            return (2, 0, n)
        return (1, 0, n)

    stage_rows = sorted(stages.values(), key=sort_key)

    open_deals = [d for d in deals if d.stage.lower() not in closed]
    won_deals = [d for d in deals if d.stage.lower() in won]
    lost_or_other_closed = [d for d in deals if d.stage.lower() in closed and d.stage.lower() not in won]

    stale = []
    for d in open_deals:
        if d.updated_at is None:
            continue
        age = (now - d.updated_at).days
        if age >= cfg.stale_days:
            stale.append((age, d))
    stale.sort(key=lambda t: (-t[1].value, -t[0]))

    won_n, lost_n = len(won_deals), len(lost_or_other_closed)
    win_rate = won_n / (won_n + lost_n) if (won_n + lost_n) else None

    return {
        "stages": stage_rows,
        "open_count": len(open_deals),
        "open_value": sum(d.value for d in open_deals),
        "won_count": won_n,
        "won_value": sum(d.value for d in won_deals),
        "win_rate": win_rate,
        "stale": stale,
        "stale_value": sum(d.value for _, d in stale),
        "total": len(deals),
    }


# ---------------------------------------------------------------- output

def money(v: float, cur: str) -> str:
    return f"{cur}{v:,.0f}"


def render(board_name: str, result: dict, cfg: Config, now: datetime) -> str:
    cur = cfg.currency
    out = [f"# Sales pipeline: {board_name}", "", f"_Generated {now:%Y-%m-%d %H:%M} UTC_", ""]
    out += [
        "## Summary",
        "",
        f"- **Open deals:** {result['open_count']} worth **{money(result['open_value'], cur)}**",
        f"- **Won:** {result['won_count']} worth {money(result['won_value'], cur)}",
    ]
    if result["win_rate"] is not None:
        out.append(f"- **Win rate** (won / won + lost): {result['win_rate']:.0%}")
    out.append(
        f"- **Stale open deals** (no update in {cfg.stale_days}+ days): "
        f"{len(result['stale'])} worth {money(result['stale_value'], cur)}"
    )
    out += ["", "## By stage", "", "| Stage | Deals | Value |", "|---|---:|---:|"]
    for s in result["stages"]:
        out.append(f"| {s['stage']} | {s['count']} | {money(s['value'], cur)} |")
    out += ["", f"## Stale deals ({cfg.stale_days}+ days without an update)", ""]
    if result["stale"]:
        out += ["| Deal | Stage | Value | Days idle |", "|---|---|---:|---:|"]
        for age, d in result["stale"]:
            name = d.name.replace("|", "\\|")
            out.append(f"| {name} | {d.stage} | {money(d.value, cur)} | {age} |")
    else:
        out.append("None. Every open deal has been touched recently.")
    out.append("")
    return "\n".join(out)


def main(argv=None) -> int:
    try:
        cfg = config_from_env()
        board = fetch_board(cfg)
        stage_col, value_col = pick_columns(board["columns"], cfg)
    except (ConfigError, RuntimeError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 1
    now = datetime.now(timezone.utc)
    deals = build_deals(board["items"], stage_col, value_col)
    report = render(board["name"], analyse(deals, cfg, now), cfg, now)
    print(report)
    out_dir = os.environ.get("REPORT_DIR", "reports")
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, "latest.md"), "w") as f:
        f.write(report)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as f:
            f.write(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
