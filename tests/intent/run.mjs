import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const jiti = require("jiti")(process.cwd(), {
  alias: {
    "@": process.cwd(),
  },
});

await jiti.import(path.join(process.cwd(), "tests/intent/intent-engine.test.ts"));
