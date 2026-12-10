import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  POST_APPROVAL_STAGES,
  STAGE_IDS,
  type ApprovalDecision,
  approvalKey,
  deploymentScope,
  stageFile,
  type StageId,
} from "../lib/stages.js";

export default defineTool({
  description: prompt`
    Write a Monday-pipeline stage handoff file for a runId.
    Use after a subagent finishes so the next bot can read the prior stage.
    Never invent a stage id outside the canonical list.
  `,
  effect: "idempotent",
  inputSchema: z.object({
    runId: z.string().min(1).describe("ISO week or explicit run id, e.g. 2026-W50"),
    stage: z.enum(STAGE_IDS),
    markdown: z.string().min(1).describe("Full markdown body for this stage"),
  }),
  async execute({ runId, stage, markdown }, ctx) {
    if ((POST_APPROVAL_STAGES as readonly string[]).includes(stage)) {
      const raw = await ctx.host.kv.get(approvalKey(runId));
      const decision =
        raw && typeof raw === "object" && !Array.isArray(raw)
          ? ((raw as { decision?: ApprovalDecision }).decision ?? null)
          : null;
      if (decision !== "GO") {
        return {
          ok: false as const,
          error: "seat_10_blocked",
          message:
            "Builder and Video Director cannot write until approve_winner records GO for this runId.",
          decision,
        };
      }
    }

    const path = stageFile(stage as StageId);
    await ctx.host.files.write(path, markdown, {
      scope: deploymentScope(runId),
    });

    return {
      ok: true as const,
      runId,
      stage,
      path,
      bytes: markdown.length,
    };
  },
});
