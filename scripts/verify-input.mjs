import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outArtifactPath = path.join(rootDir, "out", "MemeUSD.sol", "MemeUSD.json");

if (!fs.existsSync(outArtifactPath)) {
  const forgeBin = path.join(rootDir, "node_modules", ".bin", "forge");
  const res = spawnSync(forgeBin, ["build", "--offline"], {
    cwd: rootDir,
    stdio: "inherit",
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const outJson = JSON.parse(fs.readFileSync(outArtifactPath, "utf8"));
const meta = JSON.parse(outJson.rawMetadata);

const sources = {};
for (const srcPath of Object.keys(meta.sources)) {
  sources[srcPath] = {
    content: fs.readFileSync(path.join(rootDir, srcPath), "utf8"),
  };
}

const standardInput = {
  language: "Solidity",
  sources,
  settings: {
    remappings: meta.settings.remappings,
    optimizer: meta.settings.optimizer,
    evmVersion: meta.settings.evmVersion,
    ...(meta.settings.metadata ? { metadata: meta.settings.metadata } : {}),
    ...(meta.settings.libraries && Object.keys(meta.settings.libraries).length > 0
      ? { libraries: meta.settings.libraries }
      : {}),
    outputSelection: {
      "*": {
        "*": [
          "abi",
          "metadata",
          "evm.bytecode.object",
          "evm.deployedBytecode.object",
          "evm.deployedBytecode.immutableReferences",
        ],
      },
    },
  },
};

const targetPath = path.join(rootDir, "verification", "MemeUSD.standard-input.json");
fs.mkdirSync(path.dirname(targetPath), { recursive: true });
fs.writeFileSync(targetPath, `${JSON.stringify(standardInput, null, 2)}\n`);

console.log(`Generated PopcatScan Standard JSON Input: ${targetPath}`);
console.log(`  Compiler Version : v${meta.compiler.version.split("+")[0]}`);
console.log(`  Contract Target  : contracts/MemeUSD.sol:MemeUSD`);
