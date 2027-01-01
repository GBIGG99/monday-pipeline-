import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import {
  RUN_ID_PATTERN,
  STAGE_IDS,
  deploymentScope,
  stageFile,
  type StageId,
} from "../lib/stages.js";

export default defineTool({
  description: prompt`
    Read a prior Monday-pipeline stage handoff file for a runId.
    Call this before delegating to the next subagent so it gets real prior output.
  `,
  effect: "read",
  inputSchema: z.object({
    runId: z.string().regex(RUN_ID_PATTERN),
    stage: z.enum(STAGE_IDS),
  }),
  async execute({ runId, stage }, ctx) {
    const path = stageFile(stage as StageId);
    const markdown = await ctx.host.files.read(path, {
      scope: deploymentScope(runId),
      encoding: "utf8",
    });

    if (markdown === undefined) {
      return {
        ok: false as const,
        error: "missing_stage",
        runId,
        stage,
        path,
      };
    }

    return {
      ok: true as const,
      runId,
      stage,
      path,
      markdown,
    };
  },
});
