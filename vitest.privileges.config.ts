import { defineConfig } from "vitest/config";

// The privilege check against the dev database (tests/privileges.test.ts).
// Not part of `npm test`: it needs the network and signs up a test guest.
export default defineConfig({
  test: { include: ["tests/privileges.test.ts"], testTimeout: 20_000, fileParallelism: false },
});
