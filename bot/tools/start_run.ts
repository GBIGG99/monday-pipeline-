import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { readMeta } from "../lib/run-state.js";
import {
  CLAIM_FILE,
  CURRENT_RUN_KEY,
  deploymentScope,
  isoWeekId,
  runMetaKey,
} from "../lib/stages.js";

export default defineTool({
  description: prompt`
    Claim this week's Monday run before any stage is written.
    Call this first in the scheduled job and before starting a run from chat.
    If the week is already claimed, do not start a second pipeline.
  `,
  effect: "write",
  inputSchema: z.object({
    runId: z.string().min(1).optional(),
  }),
  async execute({ runId }, ctx) {
    const id = runId ?? isoWeekId();
    const scope = deploymentScope(id);
    const existing = await readMeta(ctx, id);
    const claimedAlready = await ctx.host.files.exists(CLAIM_FILE, { scope });
    if (claimedAlready || existing?.status) {
      await ctx.host.kv.put(CURRENT_RUN_KEY, id);
      return {
        ok: true as const,
        runId: id,
        claimed: false as const,
        alreadyStarted: true as const,
        status: existing?.status ?? "running",
      };
    }

    const claim = JSON.stringify({
      runId: id,
      startedAt: new Date().toISOString(),
    });
    try {
      await ctx.host.files.write(CLAIM_FILE, claim, { scope, ifMatch: null });
    } catch {
      await ctx.host.kv.put(CURRENT_RUN_KEY, id);
      const meta = await readMeta(ctx, id);
      return {
        ok: true as const,
        runId: id,
        claimed: false as const,
        alreadyStarted: true as const,
        status: meta?.status ?? "running",
      };
    }

    const now = new Date().toISOString();
    await ctx.host.kv.put(runMetaKey(id), {
      runId: id,
      status: "running",
      briefRevision: existing?.briefRevision ?? 0,
      updatedAt: now,
    });
    await ctx.host.kv.put(CURRENT_RUN_KEY, id);
    return {
      ok: true as const,
      runId: id,
      claimed: true as const,
      alreadyStarted: false as const,
      status: "running",
    };
  },
});
