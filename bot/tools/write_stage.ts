import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  approvalMatchesRevision,
  bumpBriefRevision,
  readApproval,
  readBriefRevision,
  readMeta,
} from "../lib/run-state.js";
import {
  APPROVAL_FILE,
  BRIEF_FILE,
  POST_APPROVAL_STAGES,
  STAGE_IDS,
  RUN_ID_PATTERN,
  approvalKey,
  deploymentScope,
  runMetaKey,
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
    runId: z.string().regex(RUN_ID_PATTERN).describe("ISO week id, e.g. 2026-W50"),
    stage: z.enum(STAGE_IDS),
    markdown: z.string().min(1).describe("Full markdown body for this stage"),
  }),
  async execute({ runId, stage, markdown }, ctx) {
    const scope = deploymentScope(runId);
    if ((POST_APPROVAL_STAGES as readonly string[]).includes(stage)) {
      const approval = await readApproval(ctx, runId);
      const revision = (await readBriefRevision(ctx, runId)).revision;
      const decision = approvalMatchesRevision(approval, revision)
        ? approval.decision
        : null;
      if (decision !== "GO") {
        return {
          ok: false as const,
          error: "seat_10_blocked",
          message:
            "Builder and Video Director cannot write until approve_winner records GO for the current brief.",
          decision,
        };
      }
    }

    if (stage === "spec-writer") {
      const previous = await ctx.host.files.read(stageFile("spec-writer"), {
        scope,
        encoding: "utf8",
      });
      if (previous !== undefined && previous !== markdown) {
        const briefRevision = await bumpBriefRevision(ctx, runId);
        await ctx.host.kv.delete(approvalKey(runId));
        await ctx.host.files.remove(APPROVAL_FILE, { scope });
        await ctx.host.files.remove(BRIEF_FILE, { scope });
        const meta = await readMeta(ctx, runId);
        await ctx.host.kv.put(runMetaKey(runId), {
          runId,
          status: "awaiting_approval",
          briefRevision,
          lastDecision: meta?.lastDecision ?? null,
          updatedAt: new Date().toISOString(),
        });
      }
    }

    const path = stageFile(stage as StageId);
    await ctx.host.files.write(path, markdown, { scope });

    return {
      ok: true as const,
      runId,
      stage,
      path,
      bytes: markdown.length,
    };
  },
});
