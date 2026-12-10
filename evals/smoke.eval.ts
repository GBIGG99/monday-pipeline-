import { defineEval } from "@grok/agent-sdk/evals";

export default defineEval({
  tags: ["smoke"],
  description:
    "Orchestrator writes a scout stage handoff via write_stage for a fixture run.",
  async test(t) {
    await t.send(
      'For runId "smoke-week", call write_stage with stage "scout" and a short markdown body that says "# Scout\\nFixture top 20.". Then call list_stages for that runId. Do not start the full Monday pipeline.',
    );
    t.succeeded();
    t.calledTool("write_stage");
    t.calledTool("list_stages");
  },
});
