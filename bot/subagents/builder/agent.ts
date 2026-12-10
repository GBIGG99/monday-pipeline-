import { defineAgent } from "@grok/agent-sdk";

export default defineAgent({
  description:
    "Builder: ship from SPEC.md only after seat-10 GO; never copy anyone's code.",
});
