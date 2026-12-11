import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
import pipeline_report as pr  # noqa: E402

NOW = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)
COLUMNS = [
    {"id": "name", "title": "Name", "type": "name"},
    {"id": "status", "title": "Stage", "type": "status"},
    {"id": "numbers", "title": "Value", "type": "numbers"},
]


def item(i, name, stage, value, updated):
    return {
        "id": str(i), "name": name, "updated_at": updated,
        "column_values": [
            {"id": "status", "type": "status", "text": stage},
            {"id": "numbers", "type": "numbers", "text": value},
        ],
    }


ITEMS = [
    item(1, "Acme", "Lead", "1000", "2026-12-10T09:00:00Z"),
    item(2, "Globex", "Proposal", "$25,000", "2026-11-01T09:00:00Z"),
    item(3, "Initech", "Proposal", "5000", "2026-12-09T09:00:00Z"),
    item(4, "Hooli", "Won", "12000", "2026-10-01T09:00:00Z"),
    item(5, "Umbrella", "Lost", "9000", "2026-10-02T09:00:00Z"),
    item(6, "Pipe|Dream", "Lead", "", "2026-11-20T09:00:00Z"),
    item(7, "Blank", "", "300", None),
]


def cfg(**kw):
    c = pr.Config(token="t", board_id="1")
    for k, v in kw.items():
        setattr(c, k, v)
    return c


class Tests(unittest.TestCase):
    def test_money(self):
        self.assertEqual(pr.parse_money("$25,000"), 25000)
        self.assertEqual(pr.parse_money("1,250.50"), 1250.5)
        self.assertEqual(pr.parse_money(""), 0)
        self.assertEqual(pr.parse_money(None), 0)
        self.assertEqual(pr.parse_money("n/a"), 0)

    def test_pick_columns_auto_and_explicit(self):
        s, v = pr.pick_columns(COLUMNS, cfg())
        self.assertEqual((s["id"], v["id"]), ("status", "numbers"))
        with self.assertRaises(pr.ConfigError):
            pr.pick_columns(COLUMNS, cfg(stage_column_id="nope"))

    def test_analyse(self):
        s, v = pr.pick_columns(COLUMNS, cfg())
        deals = pr.build_deals(ITEMS, s, v)
        r = pr.analyse(deals, cfg(), NOW)
        self.assertEqual(r["total"], 7)
        self.assertEqual(r["won_count"], 1)
        self.assertEqual(r["won_value"], 12000)
        self.assertAlmostEqual(r["win_rate"], 0.5)
        # open = Lead x2, Proposal x2, (no stage) x1
        self.assertEqual(r["open_count"], 5)
        self.assertEqual(r["open_value"], 1000 + 25000 + 5000 + 0 + 300)
        # stale (>=14 days): Globex (40d) and Pipe|Dream (21d); no-timestamp deal is skipped
        names = [d.name for _, d in r["stale"]]
        self.assertEqual(names, ["Globex", "Pipe|Dream"])
        self.assertEqual(r["stale_value"], 25000)
        # closed stages sort last
        self.assertEqual([x["stage"] for x in r["stages"]][-2:], ["Lost", "Won"])

    def test_stage_order(self):
        s, v = pr.pick_columns(COLUMNS, cfg())
        deals = pr.build_deals(ITEMS, s, v)
        r = pr.analyse(deals, cfg(stage_order=["Lead", "Proposal"]), NOW)
        self.assertEqual([x["stage"] for x in r["stages"]][:2], ["Lead", "Proposal"])

    def test_render_escapes_pipes_and_has_sections(self):
        s, v = pr.pick_columns(COLUMNS, cfg())
        c = cfg()
        md = pr.render("Deals", pr.analyse(pr.build_deals(ITEMS, s, v), c, NOW), c, NOW)
        self.assertIn("Pipe\\|Dream", md)
        self.assertIn("**Open deals:** 5", md)
        self.assertIn("$25,000", md)
        self.assertIn("## By stage", md)

    def test_render_no_stale(self):
        c = cfg(stale_days=999)
        s, v = pr.pick_columns(COLUMNS, c)
        md = pr.render("D", pr.analyse(pr.build_deals(ITEMS, s, v), c, NOW), c, NOW)
        self.assertIn("None. Every open deal", md)

    def test_pagination(self):
        calls = []

        def fake(token, query, variables):
            calls.append(variables)
            if "ids" in variables:
                return {"boards": [{"name": "B", "columns": COLUMNS,
                                    "items_page": {"cursor": "c1", "items": ITEMS[:3]}}]}
            if variables["cursor"] == "c1":
                return {"next_items_page": {"cursor": "c2", "items": ITEMS[3:5]}}
            return {"next_items_page": {"cursor": None, "items": ITEMS[5:]}}

        b = pr.fetch_board(cfg(), call=fake)
        self.assertEqual(len(b["items"]), 7)
        self.assertEqual(len(calls), 3)

    def test_board_not_found(self):
        with self.assertRaises(RuntimeError):
            pr.fetch_board(cfg(), call=lambda *a: {"boards": []})

    def test_config_errors(self):
        with self.assertRaises(pr.ConfigError):
            pr.config_from_env({})
        with self.assertRaises(pr.ConfigError):
            pr.config_from_env({"MONDAY_API_TOKEN": "x", "BOARD_ID": "abc"})
        c = pr.config_from_env({"MONDAY_API_TOKEN": "x", "BOARD_ID": "42", "STALE_DAYS": "7",
                                "CLOSED_STAGES": "Done, Dead"})
        self.assertEqual((c.board_id, c.stale_days, c.closed_stages), ("42", 7, ["Done", "Dead"]))


if __name__ == "__main__":
    unittest.main()
