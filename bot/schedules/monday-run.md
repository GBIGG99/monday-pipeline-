---
cron: "0 15 * * 1"
timing: exact
---

Start this week's Monday Product Factory run.

1. Create runId as the current ISO week (YYYY-Www). Do not use any other id.
2. Call start_run for that runId. If it returns alreadyStarted and status is running, stop. Another run is already active. Do not start or resume a second pipeline.
3. If start_run returned alreadyStarted and status is not running, call list_stages and resume from the first missing stage.
4. Run the pipeline in order: scout → pain-miner → competitor-mapper → behavior-reverser → strategy-lead → ceo → spec-writer.
5. After Spec Writer, call save_brief with a one-screen brief: winner, CEO stamp, SPEC summary, and that seat 10 must approve.
6. Do NOT call approve_winner in this scheduled task. This session cannot show an Approve button to the human, and a follow-up here returns 409.
7. Do NOT run builder or video-director.
8. End with the same brief. The human will open their own playground chat; that chat reads the brief with latest_brief and asks them to approve.
