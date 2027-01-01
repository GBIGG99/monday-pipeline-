import { prompt } from "@grok/agent-sdk";
import { defineTool, type ToolContext } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  approvalMatchesRevision,
  currentRevision,
  readApproval,
  readMeta,
} from "../lib/run-state.js";
import {
  BRIEF_FILE,
  CURRENT_RUN_KEY,
  STAGE_FILES,
  STAGE_IDS,
  deploymentScope,
  isoWeekId,
} from "../lib/stages.js";

async function resolveRunId(
  requested: string | undefined,
  ctx: ToolContext,
): Promise<string> {
  if (requested) return requested;
  const stored = await ctx.host.kv.get(CURRENT_RUN_KEY);
  if (typeof stored === "string" && stored.length > 0) return stored;
  return isoWeekId();
}

export default defineTool({
  description: prompt`
    Read the saved Monday brief, stage presence, and seat-10 approval.
    Call this at the start of every playground chat before doing other work.
    With no runId, this uses the run the Monday job claimed, then the current ISO week.
    Scheduled Monday runs are not visible in the human's session list, so this
    is how seat 10 sees results and the approval request.
  `,
  effect: "read",
  inputSchema: z.object({
    runId: z
      .string()
      .min(1)
      .optional()
      .describe("Defaults to the claimed run, then the current ISO week"),
  }),
  async execute({ runId }, ctx) {
    const id = await resolveRunId(runId, ctx);
    const scope = deploymentScope(id);
    const brief = await ctx.host.files.read(BRIEF_FILE, {
      scope,
      encoding: "utf8",
    });

    const stages = [];
    for (const stage of STAGE_IDS) {
      const path = STAGE_FILES[stage];
      const present = await ctx.host.files.exists(path, { scope });
      stages.push({ stage, path, present });
    }

    const meta = await readMeta(ctx, id);
    const approval = await readApproval(ctx, id);
    const briefRevision = currentRevision(meta);
    const decided = approvalMatchesRevision(approval, briefRevision);
    const specReady =
      stages.find((s) => s.stage === "spec-writer")?.present === true;
    const awaitingApproval = specReady && !decided;
    const inProgress = meta?.status === "running" && !specReady;
    const status = decided
      ? approval.decision
      : (meta?.status ?? (awaitingApproval ? "awaiting_approval" : null));

    return {
      ok: true as const,
      runId: id,
      status,
      briefRevision,
      inProgress,
      awaitingApproval,
      brief: brief ?? null,
      stages,
      approval: decided
        ? {
            decision: approval.decision,
            winnerSummary: approval.winnerSummary ?? "",
            rationale: approval.rationale ?? "",
            approvedAt: approval.approvedAt ?? null,
            briefRevision: approval.briefRevision ?? 1,
          }
        : null,
      seat10: awaitingApproval
        ? "Show the brief. Ask the human for GO, HOLD, or KILL. Then call approve_winner. Do not run builder or video-director until GO."
        : null,
      next: inProgress
        ? "A Monday run is already in progress. Do not start a second pipeline."
        : null,
    };
  },
});
