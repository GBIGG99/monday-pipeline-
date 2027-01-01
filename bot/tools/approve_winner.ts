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
  approvalKey,
  deploymentScope,
  runMetaKey,
} from "../lib/stages.js";

/**
 * Seat 10 hard gate. The host parks this call until a human Approves or Denies
 * it in the playground (or channel approval UI). execute only runs after Approve.
 */
export default defineTool({
  description: prompt`
    Seat 10 gate. Record GO, HOLD, or KILL for a Monday run after Spec Writer finishes.
    This tool requires human approval before it executes.
    The first decision for the current brief wins. A later chat cannot replace it.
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
    const meta = await readMeta(ctx, runId);
    const briefRevision = currentRevision(meta);
    const existing = await readApproval(ctx, runId);
    if (approvalMatchesRevision(existing, briefRevision)) {
      return {
        ok: false as const,
        error: "already_decided",
        runId,
        decision: existing.decision,
        briefRevision,
        message:
          "Seat 10 already decided this brief. The earlier GO, HOLD, or KILL stays in place.",
      };
    }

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
      briefRevision,
      approvedBy,
    };

    const scope = deploymentScope(runId);
    try {
      await ctx.host.files.write(APPROVAL_FILE, JSON.stringify(record), {
        scope,
        ifMatch: null,
      });
    } catch {
      const winner = await readApproval(ctx, runId);
      return {
        ok: false as const,
        error: "already_decided",
        runId,
        decision: winner?.decision ?? null,
        briefRevision,
        message:
          "Seat 10 already decided this brief. The earlier GO, HOLD, or KILL stays in place.",
      };
    }

    await ctx.host.kv.put(approvalKey(runId), record);
    await ctx.host.kv.put(runMetaKey(runId), {
      runId,
      status: decision,
      lastDecision: decision,
      briefRevision,
      updatedAt: approvedAt,
    });

    return {
      ok: true as const,
      runId,
      decision,
      recorded: true as const,
      briefRevision,
      approvedAt,
      next:
        decision === "GO"
          ? "Delegate to builder, then video-director."
          : "Stop the run. Do not call builder or video-director.",
    };
  },
});
