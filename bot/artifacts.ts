import { defineArtifacts } from "@grok/agent-sdk/artifacts";
import * as z from "zod/v4";

export default defineArtifacts({
  agentTool: true,
  kinds: {
    "pipeline-run": {
      description: "One Monday pipeline run summary (status and winner).",
      schema: z.object({
        runId: z.string(),
        status: z.enum([
          "running",
          "awaiting_approval",
          "GO",
          "HOLD",
          "KILL",
          "shipped",
        ]),
        winnerTitle: z.string().optional(),
        notes: z.string().optional(),
      }),
    },
    "stage-handoff": {
      description: "Pointer to a completed stage file for a run.",
      schema: z.object({
        runId: z.string(),
        stage: z.string(),
        path: z.string(),
      }),
    },
  },
});
