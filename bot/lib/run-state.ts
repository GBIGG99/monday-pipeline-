import type { ToolContext } from "@grok/agent-sdk/tools";
import {
  APPROVAL_FILE,
  type ApprovalDecision,
  type ApprovalRecord,
  type RunMeta,
  approvalKey,
  asObject,
  deploymentScope,
  runMetaKey,
} from "./stages.js";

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
