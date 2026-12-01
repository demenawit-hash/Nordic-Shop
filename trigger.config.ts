import { defineConfig } from "@trigger.dev/sdk";

export default defineConfig({
  // Set TRIGGER_PROJECT_REF in your environment (from the Trigger.dev dashboard).
  project: process.env.TRIGGER_PROJECT_REF ?? "proj_replace_me",
  runtime: "node",
  dirs: ["./trigger"],
  maxDuration: 900,
  build: {
    // Native image library must be installed, not bundled.
    external: ["sharp", "heic-convert", "@electric-sql/pglite"],
  },
});
