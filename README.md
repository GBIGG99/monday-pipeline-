# Monday.com sales pipeline report

Every weekday this reads your Monday.com deals board and writes a short report:

- how many deals and how much money are in each stage
- open pipeline value, won value, win rate
- **stale deals**: open deals nobody has touched in 14+ days, biggest first

The report appears on the run's page under **Actions** (the "Summary" box) and is
saved as a downloadable file for 30 days. Nothing is written back to Monday.com,
and no deal data is stored in this repository.

## Set up (about 5 minutes, all on github.com and monday.com)

1. **Get a Monday.com API token.** In Monday.com click your avatar, then
   **Developers**, then **My access tokens**, and copy the personal token.
2. **Save it as a secret.** In this repo go to
   **Settings → Secrets and variables → Actions → New repository secret**.
   Name: `MONDAY_API_TOKEN`. Paste the token as the value. Never paste it into a
   chat, an issue or a file.
3. **Tell it which board.** Same page, **Variables** tab, **New repository variable**:
   Name `BOARD_ID`, value = the number in your board's address
   (`monday.com/boards/1234567890`).
4. **Run it.** **Actions → Sales pipeline report → Run workflow**.

## Optional settings (repository variables)

| Variable | Default | Meaning |
|---|---|---|
| `STAGE_COLUMN_ID` | first Status column | Column holding the deal stage |
| `VALUE_COLUMN_ID` | first Numbers column | Column holding the deal amount |
| `STALE_DAYS` | `14` | Days without an update before a deal counts as stale |
| `CLOSED_STAGES` | `Won,Lost,Closed Won,Closed Lost,Done` | Stages that are finished (not "open") |
| `WON_STAGES` | `Won,Closed Won` | Closed stages that count as wins |
| `STAGE_ORDER` | alphabetical | e.g. `Lead,Qualified,Proposal,Negotiation` |
| `CURRENCY` | `$` | Symbol shown before amounts |

If a column can't be found, the run fails with a message listing your board's
column IDs.

## Change when it runs

Edit the `cron` line in `.github/workflows/pipeline-report.yml` (times are UTC).

## Develop

```
python -I -m unittest discover -s tests -v
```

Pure standard-library Python, no installs. The tests use a fake API response; the
live Monday.com call has only been exercised once you add the token and board.
