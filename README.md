# monday-pipeline

Nine Grok bots pass files every Monday. **You are seat 10** — nothing ships
until you Approve `approve_winner`.

| # | Bot | Stage file |
| --- | --- | --- |
| 1 | Scout | `01-scout-top20.md` |
| 2 | Pain Miner | `02-pain-rank.md` |
| 3 | Competitor Mapper | `03-gap-map.md` |
| 4 | Behavior Reverser | `04-rea.md` |
| 5 | Strategy Lead | `05-zero-to-one.md` |
| 6 | CEO | `06-go-hold-kill.md` |
| 7 | Spec Writer | `07-SPEC.md` |
| — | **You** | Approve / Deny `approve_winner` |
| 8 | Builder | `08-build.md` (GO only) |
| 9 | Video Director | `09-launch-scripts.md` (GO only) |

Schedule: `bot/schedules/monday-run.md` — Mondays `15:00` UTC (8:00 AM America/Denver in standard time). Schedules do not auto-fire under `--dev`.

The Monday job saves a brief and stops before approval. It does not pop an Approve button in your chat, because that scheduled session is not yours. Open the playground, send `status`, and the agent reads the brief with `latest_brief`. Then approve GO, HOLD, or KILL.

```bash
npx --yes "@grok/agent-sdk@0.8.10" validate --dir .
npx --yes "@grok/agent-sdk@0.8.10" info --dir . --json
npx tsc --noEmit -p .
```
