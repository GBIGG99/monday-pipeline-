import type { ToolContext } from "@grok/agent-sdk/tools";
import {
  APPROVAL_FILE,
  BRIEF_FILE,
  REVISION_FILE,
  type ApprovalDecision,
  type ApprovalRecord,
  type RunMeta,
  approvalKey,
  asObject,
  deploymentScope,
  runMetaKey,
} from "./stages.js";

export type BriefRevisionState = {
  revision: number;
  etag: string | null;
};

export async function readMeta(
  ctx: ToolContext,
  runId: string,
): Promise<RunMeta | null> {
  const raw = asObject(await ctx.host.kv.get(runMetaKey(runId)));
  if (!raw) return null;
  return raw as RunMeta;
}

export async function readApproval(
  ctx: ToolContext,
  runId: string,
): Promise<ApprovalRecord | null> {
  const fromFile = await ctx.host.files.read(APPROVAL_FILE, {
    scope: deploymentScope(runId),
    encoding: "utf8",
  });
  if (fromFile) {
    try {
      const parsed = asObject(JSON.parse(fromFile));
      if (parsed?.decision) return parsed as ApprovalRecord;
    } catch {
      // Fall through to the kv copy.
    }
  }
  const raw = asObject(await ctx.host.kv.get(approvalKey(runId)));
  return raw ? (raw as ApprovalRecord) : null;
}

export function currentRevision(meta: RunMeta | null): number {
  return typeof meta?.briefRevision === "number" && meta.briefRevision > 0
    ? meta.briefRevision
    : 1;
}

export function approvalMatchesRevision(
  approval: ApprovalRecord | null,
  revision: number,
): approval is ApprovalRecord & { decision: ApprovalDecision } {
  if (!approval?.decision) return false;
  const approvedRevision =
    typeof approval.briefRevision === "number" ? approval.briefRevision : 1;
  return approvedRevision === revision;
}

export async function readBriefRevision(
  ctx: ToolContext,
  runId: string,
): Promise<BriefRevisionState> {
  const scope = deploymentScope(runId);
  const stat = await ctx.host.files.stat(REVISION_FILE, { scope });
  if (stat) {
    const raw = await ctx.host.files.read(REVISION_FILE, {
      scope,
      encoding: "utf8",
    });
    if (raw) {
      try {
        const parsed = asObject(JSON.parse(raw));
        if (typeof parsed?.briefRevision === "number" && parsed.briefRevision > 0) {
          return { revision: parsed.briefRevision, etag: stat.etag ?? null };
        }
      } catch {
        // Fall through to meta.
      }
    }
  }
  const meta = await readMeta(ctx, runId);
  return { revision: currentRevision(meta), etag: stat?.etag ?? null };
}

export async function writeBriefRevision(
  ctx: ToolContext,
  runId: string,
  revision: number,
  etag: string | null,
): Promise<boolean> {
  try {
    await ctx.host.files.write(
      REVISION_FILE,
      JSON.stringify({ briefRevision: revision }),
      {
        scope: deploymentScope(runId),
        ifMatch: etag,
      },
    );
    return true;
  } catch {
    return false;
  }
}

/** Advance the brief revision with a conditional file write. */
export async function bumpBriefRevision(
  ctx: ToolContext,
  runId: string,
): Promise<number> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const current = await readBriefRevision(ctx, runId);
    const next = current.revision + 1;
    if (await writeBriefRevision(ctx, runId, next, current.etag)) {
      return next;
    }
  }
  throw new Error(`Could not bump the brief revision for ${runId}.`);
}

export async function briefStillCurrent(
  ctx: ToolContext,
  runId: string,
  brief: string,
  revision: number,
): Promise<boolean> {
  const latestBrief = await ctx.host.files.read(BRIEF_FILE, {
    scope: deploymentScope(runId),
    encoding: "utf8",
  });
  const latest = await readBriefRevision(ctx, runId);
  return latestBrief === brief && latest.revision === revision;
}
