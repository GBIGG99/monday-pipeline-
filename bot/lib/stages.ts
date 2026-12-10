/** Canonical Monday pipeline stages and durable file names. */

export const STAGE_IDS = [
  "scout",
  "pain-miner",
  "competitor-mapper",
  "behavior-reverser",
  "strategy-lead",
  "ceo",
  "spec-writer",
  "builder",
  "video-director",
] as const;

export type StageId = (typeof STAGE_IDS)[number];

export const STAGE_FILES: Record<StageId, string> = {
  scout: "01-scout-top20.md",
  "pain-miner": "02-pain-rank.md",
  "competitor-mapper": "03-gap-map.md",
  "behavior-reverser": "04-rea.md",
  "strategy-lead": "05-zero-to-one.md",
  ceo: "06-go-hold-kill.md",
  "spec-writer": "07-SPEC.md",
  builder: "08-build.md",
  "video-director": "09-launch-scripts.md",
};

/** Stages that may run before the human approve gate. */
export const PRE_APPROVAL_STAGES: StageId[] = [
  "scout",
  "pain-miner",
  "competitor-mapper",
  "behavior-reverser",
  "strategy-lead",
  "ceo",
  "spec-writer",
];

/** Stages blocked until approve_winner records GO. */
export const POST_APPROVAL_STAGES: StageId[] = ["builder", "video-director"];

export type ApprovalDecision = "GO" | "HOLD" | "KILL";

export function stageFile(stage: StageId): string {
  return STAGE_FILES[stage];
}

export function approvalKey(runId: string): string {
  return `monday-pipeline:run:${runId}:approval`;
}

export function runMetaKey(runId: string): string {
  return `monday-pipeline:run:${runId}:meta`;
}

export function partitionForRunId(runId: string): string {
  // host.files partitions cannot contain `/`. Lossy slugify would collide
  // (e.g. "run/a" and "run-a"), so always use reversible base64url.
  return Buffer.from(runId, "utf8").toString("base64url") || "default";
}

export function deploymentScope(runId: string) {
  return { kind: "deployment" as const, partition: partitionForRunId(runId) };
}
