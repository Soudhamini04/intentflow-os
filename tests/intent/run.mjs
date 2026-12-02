import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const jiti = require("jiti")(process.cwd(), {
  alias: {
    "@": process.cwd(),
    "server-only": path.join(
      process.cwd(),
      "tests/intent/server-only-stub.cjs"
    ),
  },
});

await jiti.import(
  path.join(process.cwd(), "tests/intent/intent-engine.test.ts")
);
await jiti.import(
  path.join(process.cwd(), "tests/intent/security-regression.test.ts")
);
