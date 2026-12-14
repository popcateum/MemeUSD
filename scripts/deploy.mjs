import { deployWithFoundry } from "./deploy-foundry.mjs";
import { parseDeployFlags } from "./deploy-shared.mjs";
import { deployWithViem } from "./deploy-viem.mjs";

const flags = parseDeployFlags(process.argv.slice(2));

if (flags.engine === "foundry" || flags.engine === "forge") {
  await deployWithFoundry(process.argv.slice(2));
} else if (flags.engine === "viem") {
  await deployWithViem(process.argv.slice(2));
} else {
  console.error(`Unknown --engine "${flags.engine}". Expected "viem" or "foundry".`);
  process.exit(1);
}
