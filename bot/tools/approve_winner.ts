import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { approvalKey, runMetaKey } from "../lib/stages.js";

/**
 * Seat 10 hard gate. The host parks this call until a human Approves or Denies
 * it in the playground (or channel approval UI). execute only runs after Approve.
 */
export default defineTool({
  description: prompt`
    Seat 10 gate. Record GO, HOLD, or KILL for a Monday run after Spec Writer finishes.
    This tool requires human approval before it executes.
    Builder and Video Director must not run unless decision is GO.
  `,
  needsApproval: true,
  effect: "write",
  dryRunResult: ({ runId, decision }) => ({
    ok: true as const,
    dryRun: true as const,
    runId,
    decision,
    recorded: false as const,
  }),
  inputSchema: z.object({
    runId: z.string().min(1),
    decision: z.enum(["GO", "HOLD", "KILL"]),
    winnerSummary: z
      .string()
      .min(1)
      .describe("One-paragraph summary of the idea under review"),
    rationale: z.string().min(1).describe("Why GO, HOLD, or KILL"),
  }),
  async execute({ runId, decision, winnerSummary, rationale }, ctx) {
    const approvedAt = new Date().toISOString();
    const approvedBy = ctx.approvedBy
      ? {
          authenticator: ctx.approvedBy.authenticator,
          principalId: ctx.approvedBy.principalId,
          principalType: ctx.approvedBy.principalType,
          label: ctx.approvedBy.label ?? null,
        }
      : null;
    const record = {
      decision,
      winnerSummary,
      rationale,
      approvedAt,
      approvedBy,
    };

    await ctx.host.kv.put(approvalKey(runId), record);
    await ctx.host.kv.put(runMetaKey(runId), {
      runId,
      lastDecision: decision,
      updatedAt: approvedAt,
    });

    return {
      ok: true as const,
      runId,
      decision,
      recorded: true as const,
      approvedAt,
      next:
        decision === "GO"
          ? "Delegate to builder, then video-director."
          : "Stop the run. Do not call builder or video-director.",
    };
  },
});
