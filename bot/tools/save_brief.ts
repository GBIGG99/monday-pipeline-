import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  approvalMatchesRevision,
  bumpBriefRevision,
  readApproval,
  readBriefRevision,
  readMeta,
  writeBriefRevision,
} from "../lib/run-state.js";
import {
  APPROVAL_FILE,
  BRIEF_FILE,
  RUN_ID_PATTERN,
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
    runId: z.string().regex(RUN_ID_PATTERN),
    markdown: z.string().min(1),
  }),
  async execute({ runId, markdown }, ctx) {
    const scope = deploymentScope(runId);
    const previous = await ctx.host.files.read(BRIEF_FILE, {
      scope,
      encoding: "utf8",
    });
    const meta = await readMeta(ctx, runId);
    const current = await readBriefRevision(ctx, runId);
    const changed = previous !== markdown;
    let briefRevision = current.revision;
    if (changed && previous !== undefined) {
      briefRevision = await bumpBriefRevision(ctx, runId);
    } else if (current.etag === null) {
      await writeBriefRevision(ctx, runId, briefRevision, null);
      briefRevision = (await readBriefRevision(ctx, runId)).revision;
    }

    if (changed) {
      await ctx.host.kv.delete(approvalKey(runId));
      await ctx.host.files.remove(APPROVAL_FILE, { scope });
      await ctx.host.kv.put(runMetaKey(runId), {
        runId,
        status: "awaiting_approval",
        briefRevision,
        lastDecision: meta?.lastDecision ?? null,
        updatedAt: new Date().toISOString(),
      });
    }

    await ctx.host.files.write(BRIEF_FILE, markdown, { scope });

    const latestApproval = changed ? null : await readApproval(ctx, runId);
    const decided =
      !changed && approvalMatchesRevision(latestApproval, briefRevision)
        ? latestApproval.decision
        : null;
    const status = decided ?? "awaiting_approval";
    if (!changed) {
      await ctx.host.kv.put(runMetaKey(runId), {
        runId,
        status,
        briefRevision,
        lastDecision: decided ?? meta?.lastDecision ?? null,
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      ok: true as const,
      runId,
      path: BRIEF_FILE,
      status,
      briefRevision,
      approvalCleared: changed,
      bytes: markdown.length,
    };
  },
});
