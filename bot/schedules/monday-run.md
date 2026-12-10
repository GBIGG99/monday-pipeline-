---
cron: "0 15 * * 1"
---

Start this week's Monday Product Factory run.

1. Create runId as the current ISO week (YYYY-Www).
2. Call list_stages for that runId. If stages already exist, resume from the first missing stage.
3. Run the pipeline in order: scout → pain-miner → competitor-mapper → behavior-reverser → strategy-lead → ceo → spec-writer.
4. Call approve_winner for the CEO's top GO idea (or HOLD/KILL if none). Wait for human seat-10 approval.
5. Only after GO: builder, then video-director.
6. Tag a pipeline-run artifact with the final status.
7. Reply with a one-screen brief: winner, CEO stamp, approval, and paths written.
