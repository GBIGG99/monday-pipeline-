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
  RUN_ID_PATTERN,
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
    runId: z.string().regex(RUN_ID_PATTERN),
    decision: z.enum(["GO", "HOLD", "KILL"]),
    winnerSummary: z
      .string()
      .min(1)
      .describe("One-paragraph summary of the idea under review"),
    rationale: z.string().min(1).describe("Why GO, HOLD, or KILL"),
  }),
  async execute({ runId, decision, winnerSummary, rationale }, ctx) {
    const scope = deploymentScope(runId);
    const brief = await ctx.host.files.read(BRIEF_FILE, {
      scope,
      encoding: "utf8",
    });
    if (!brief) {
      return {
        ok: false as const,
        error: "brief_missing",
        runId,
        message:
          "No current brief is saved for this run. Do not approve an older brief.",
      };
    }

    const meta = await readMeta(ctx, runId);
    const briefRevision = currentRevision(meta);
    const briefAtStart = brief;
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

    if (existing?.decision && !approvalMatchesRevision(existing, briefRevision)) {
      await ctx.host.files.remove(APPROVAL_FILE, { scope });
      await ctx.host.kv.delete(approvalKey(runId));
    }

    try {
      await ctx.host.files.write(APPROVAL_FILE, JSON.stringify(record), {
        scope,
        ifMatch: null,
      });
    } catch (error) {
      const winner = await readApproval(ctx, runId);
      if (approvalMatchesRevision(winner, briefRevision)) {
        return {
          ok: false as const,
          error: "already_decided",
          runId,
          decision: winner.decision,
          briefRevision,
          message:
            "Seat 10 already decided this brief. The earlier GO, HOLD, or KILL stays in place.",
        };
      }
      if (!(await ctx.host.files.exists(APPROVAL_FILE, { scope }))) {
        throw error;
      }
      await ctx.host.files.remove(APPROVAL_FILE, { scope });
      await ctx.host.files.write(APPROVAL_FILE, JSON.stringify(record), {
        scope,
        ifMatch: null,
      });
    }

    const metaAfter = await readMeta(ctx, runId);
    const briefAfter = await ctx.host.files.read(BRIEF_FILE, {
      scope,
      encoding: "utf8",
    });
    if (
      currentRevision(metaAfter) !== briefRevision ||
      briefAfter !== briefAtStart
    ) {
      await ctx.host.files.remove(APPROVAL_FILE, { scope });
      await ctx.host.kv.delete(approvalKey(runId));
      return {
        ok: false as const,
        error: "brief_changed",
        runId,
        message:
          "The brief changed while this decision was being recorded. Ask seat 10 to approve the current brief.",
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
