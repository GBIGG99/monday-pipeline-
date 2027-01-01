import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  approvalMatchesRevision,
  currentRevision,
  readApproval,
  readMeta,
} from "../lib/run-state.js";
import {
  APPROVAL_FILE,
  BRIEF_FILE,
  CURRENT_RUN_KEY,
  approvalKey,
  deploymentScope,
  runMetaKey,
} from "../lib/stages.js";

export default defineTool({
  description: prompt`
    Save the one-screen Monday brief for a runId.
    Call this after Spec Writer, before asking seat 10 to approve.
    A changed brief clears the previous seat-10 decision so the new brief needs approval again.
    Saving the same brief again does not reset GO, HOLD, or KILL.
  `,
  effect: "idempotent",
  inputSchema: z.object({
    runId: z.string().min(1),
    markdown: z.string().min(1),
  }),
  async execute({ runId, markdown }, ctx) {
    const scope = deploymentScope(runId);
    const previous = await ctx.host.files.read(BRIEF_FILE, {
      scope,
      encoding: "utf8",
    });
    const meta = await readMeta(ctx, runId);
    const approval = await readApproval(ctx, runId);
    const changed = previous !== markdown;
    const briefRevision = !changed
      ? currentRevision(meta)
      : previous === undefined
        ? 1
        : currentRevision(meta) + 1;

    await ctx.host.files.write(BRIEF_FILE, markdown, { scope });
    await ctx.host.kv.put(CURRENT_RUN_KEY, runId);

    if (changed && approval?.decision) {
      await ctx.host.kv.delete(approvalKey(runId));
      await ctx.host.files.remove(APPROVAL_FILE, { scope });
    }

    const decided =
      !changed && approvalMatchesRevision(approval, briefRevision)
        ? approval.decision
        : null;
    const status = decided ?? "awaiting_approval";
    await ctx.host.kv.put(runMetaKey(runId), {
      runId,
      status,
      briefRevision,
      lastDecision: decided ?? meta?.lastDecision ?? null,
      updatedAt: new Date().toISOString(),
    });

    return {
      ok: true as const,
      runId,
      path: BRIEF_FILE,
      status,
      briefRevision,
      approvalCleared: Boolean(changed && approval?.decision),
      bytes: markdown.length,
    };
  },
});
