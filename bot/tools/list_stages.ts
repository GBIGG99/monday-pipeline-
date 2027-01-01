import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  STAGE_FILES,
  STAGE_IDS,
  RUN_ID_PATTERN,
  approvalKey,
  deploymentScope,
  type ApprovalDecision,
} from "../lib/stages.js";

export default defineTool({
  description: prompt`
    List which Monday-pipeline stage files exist for a runId and the seat-10 approval status.
  `,
  effect: "read",
  inputSchema: z.object({
    runId: z.string().regex(RUN_ID_PATTERN),
  }),
  async execute({ runId }, ctx) {
    const scope = deploymentScope(runId);
    const entries = await ctx.host.files.list("", { scope });
    const present = new Set(entries.map((e) => e.path));

    const stages = STAGE_IDS.map((id) => ({
      stage: id,
      path: STAGE_FILES[id],
      present: present.has(STAGE_FILES[id]),
    }));

    const raw = await ctx.host.kv.get(approvalKey(runId));
    const approval =
      raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as {
            decision?: ApprovalDecision;
            rationale?: string;
            approvedAt?: string;
          })
        : null;

    return {
      ok: true as const,
      runId,
      stages,
      approval: approval?.decision
        ? {
            decision: approval.decision,
            rationale: approval.rationale ?? "",
            approvedAt: approval.approvedAt ?? null,
          }
        : null,
    };
  },
});
