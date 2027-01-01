import { randomUUID } from "node:crypto";
import { prompt } from "@grok/agent-sdk";
import { defineTool } from "@grok/agent-sdk/tools";
import * as z from "zod/v4";
import { readBriefRevision, readMeta } from "../lib/run-state.js";
import {
  CLAIM_FILE,
  RUN_ID_PATTERN,
  asObject,
  deploymentScope,
  isoWeekId,
  runMetaKey,
} from "../lib/stages.js";

type ClaimRecord = {
  runId: string;
  startedAt: string;
  owner: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readClaim(
  ctx: Parameters<typeof readMeta>[0],
  runId: string,
): Promise<{ claim: ClaimRecord | null; etag: string | null }> {
  const scope = deploymentScope(runId);
  const stat = await ctx.host.files.stat(CLAIM_FILE, { scope });
  if (!stat) return { claim: null, etag: null };
  const raw = await ctx.host.files.read(CLAIM_FILE, { scope, encoding: "utf8" });
  if (!raw) return { claim: null, etag: stat.etag ?? null };
  try {
    const parsed = asObject(JSON.parse(raw));
    if (!parsed) return { claim: null, etag: stat.etag ?? null };
    return {
      claim: {
        runId: typeof parsed.runId === "string" ? parsed.runId : runId,
        startedAt:
          typeof parsed.startedAt === "string"
            ? parsed.startedAt
            : new Date(0).toISOString(),
        owner: typeof parsed.owner === "string" ? parsed.owner : "",
      },
      etag: stat.etag ?? null,
    };
  } catch {
    return { claim: null, etag: stat.etag ?? null };
  }
}

async function waitForStatus(
  ctx: Parameters<typeof readMeta>[0],
  runId: string,
): Promise<string | null> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const meta = await readMeta(ctx, runId);
    if (meta?.status) return meta.status;
    await sleep(40);
  }
  return null;
}

export default defineTool({
  description: prompt`
    Claim this week's Monday run before any stage is written.
    Call this first in the scheduled job and before starting a run from chat.
    If the week is already claimed, do not start a second pipeline.
  `,
  effect: "write",
  inputSchema: z.object({
    runId: z.string().regex(RUN_ID_PATTERN).optional(),
  }),
  async execute({ runId }, ctx) {
    const id = runId ?? isoWeekId();
    const scope = deploymentScope(id);
    const existing = await readMeta(ctx, id);

    if (existing?.status) {
      return {
        ok: true as const,
        runId: id,
        claimed: false as const,
        alreadyStarted: true as const,
        status: existing.status,
      };
    }

    const now = new Date().toISOString();
    const owner = randomUUID();
    const claimBody = JSON.stringify({
      runId: id,
      startedAt: now,
      owner,
    } satisfies ClaimRecord);

    let ownsClaim = false;
    try {
      await ctx.host.files.write(CLAIM_FILE, claimBody, {
        scope,
        ifMatch: null,
      });
      ownsClaim = true;
    } catch (error) {
      const raced = await ctx.host.files.exists(CLAIM_FILE, { scope });
      if (!raced) throw error;
    }

    if (!ownsClaim) {
      const status = await waitForStatus(ctx, id);
      if (status) {
        return {
          ok: true as const,
          runId: id,
          claimed: false as const,
          alreadyStarted: true as const,
          status,
        };
      }

      const current = await readClaim(ctx, id);
      if (!current.etag) {
        return {
          ok: true as const,
          runId: id,
          claimed: false as const,
          alreadyStarted: true as const,
          status: "running",
        };
      }
      try {
        await ctx.host.files.write(
          CLAIM_FILE,
          JSON.stringify({
            runId: id,
            startedAt: current.claim?.startedAt ?? now,
            owner,
          } satisfies ClaimRecord),
          { scope, ifMatch: current.etag },
        );
        ownsClaim = true;
      } catch {
        const afterRace = await readMeta(ctx, id);
        return {
          ok: true as const,
          runId: id,
          claimed: false as const,
          alreadyStarted: true as const,
          status: afterRace?.status ?? "running",
        };
      }
    }

    const revision = await readBriefRevision(ctx, id);
    await ctx.host.kv.put(runMetaKey(id), {
      runId: id,
      status: "running",
      briefRevision: existing?.briefRevision ?? revision.revision,
      updatedAt: now,
    });

    const claimNow = await readClaim(ctx, id);
    if (claimNow.claim?.owner && claimNow.claim.owner !== owner) {
      const claimedNow = await readMeta(ctx, id);
      return {
        ok: true as const,
        runId: id,
        claimed: false as const,
        alreadyStarted: true as const,
        status: claimedNow?.status ?? "running",
      };
    }

    return {
      ok: true as const,
      runId: id,
      claimed: true as const,
      alreadyStarted: false as const,
      status: "running",
    };
  },
});
