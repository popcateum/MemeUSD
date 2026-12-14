import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getAddress, isAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  ROOT_DIR,
  loadCompiledArtifact,
  parseDeployFlags,
  resolvePublicConnection,
  saveDeploymentRecords,
  verifyDeployedMemeUSD,
} from "./deploy-shared.mjs";

export async function deployWithFoundry(argv = process.argv.slice(2)) {
  const flags = parseDeployFlags(argv);

  if (flags.help) {
    console.log(`Usage: npm run deploy:foundry -- [options]

Options:
  --network <popcateum|local>   Target network (default: popcateum)
  --rpc <url>                   Override JSON-RPC URL
  --chain-id <id>               Expected chain ID check
  --private-key <0x...>         Deployer private key (or set PRIVATE_KEY / MEMEUSD_DEPLOYER_KEY)
  --account <keystore_name>     Foundry cast wallet keystore account name
  --sender <0x...>              Deployer address (for --account or unlocked local Anvil)
  --browser                     Sign & broadcast using a browser wallet (forge --browser)
  --browser-port <port>         Port for Foundry browser wallet server (default: 9545)
  --browser-disable-open        Do not automatically open the system browser
  --dry-run                     Simulate with forge script without --broadcast
  --output <path>               Custom output path for deployment manifest JSON
  --no-sync-web                 Do not overwrite src/contracts/deployments.json`);
    return null;
  }

  const forgeBin = path.join(ROOT_DIR, "node_modules", ".bin", "forge");
  assert(
    fs.existsSync(forgeBin),
    "Missing node_modules/.bin/forge. Run `npm install` first."
  );

  const { chain, chainId, publicClient } = await resolvePublicConnection(flags);

  const forgeArgs = [
    "script",
    "script/DeployMemeUSD.s.sol:DeployMemeUSD",
    "--rpc-url",
    flags.rpcUrl,
  ];

  if (flags.offline) {
    forgeArgs.push("--offline");
  }

  let deployerAddress = flags.sender && isAddress(flags.sender) ? getAddress(flags.sender) : "";

  if (!flags.dryRun) {
    forgeArgs.push("--broadcast", "--slow");
  }

  if (flags.browser) {
    forgeArgs.push("--browser");
    if (flags.browserPort) {
      forgeArgs.push("--browser-port", flags.browserPort);
    }
    if (flags.browserDisableOpen) {
      forgeArgs.push("--browser-disable-open");
    }
    if (deployerAddress) {
      forgeArgs.push("--sender", deployerAddress);
    }
  } else if (flags.accountName) {
    forgeArgs.push("--account", flags.accountName);
    if (deployerAddress) {
      forgeArgs.push("--sender", deployerAddress);
    }
  } else if (flags.privateKey) {
    assert(
      /^0x[0-9a-fA-F]{64}$/.test(flags.privateKey),
      "Invalid private key format (expected 32-byte hex string)"
    );
    deployerAddress = privateKeyToAccount(flags.privateKey).address;
    forgeArgs.push("--private-key", flags.privateKey);
  } else if (flags.isLocal) {
    if (!flags.dryRun) {
      forgeArgs.push("--unlocked");
    }
    if (deployerAddress) {
      forgeArgs.push("--sender", deployerAddress);
    }
  } else if (!flags.dryRun) {
    throw new Error(
      "Missing Foundry signer. Pass --browser, set PRIVATE_KEY=0x..., pass --private-key 0x..., or pass --account <KEYSTORE_NAME>."
    );
  }

  console.log(`[foundry] Target  : ${chain.name} (chainId=${chainId})`);
  console.log(`[foundry] RPC     : ${flags.rpcUrl}`);
  if (flags.browser) {
    const port = flags.browserPort || "9545";
    console.log(
      `[foundry] Signer  : Browser Wallet (http://127.0.0.1:${port})`
    );
  } else if (deployerAddress) {
    console.log(`[foundry] Sender  : ${deployerAddress}`);
  }
  console.log(`[foundry] Mode    : ${flags.dryRun ? "Dry-Run Simulation" : "Live Broadcast"}`);

  const result = spawnSync(forgeBin, forgeArgs, {
    cwd: ROOT_DIR,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }
  assert.equal(
    result.status,
    0,
    `forge script exited with non-zero status (${result.status})`
  );

  const runJsonPath = path.join(
    ROOT_DIR,
    "broadcast",
    "DeployMemeUSD.s.sol",
    String(chainId),
    flags.dryRun ? "dry-run" : "",
    "run-latest.json"
  );

  assert(
    fs.existsSync(runJsonPath),
    `Foundry broadcast artifact not found at ${runJsonPath}`
  );

  const runData = JSON.parse(fs.readFileSync(runJsonPath, "utf8"));
  const createTx = (runData.transactions || []).find(
    (tx) =>
      tx.transactionType === "CREATE" &&
      (tx.contractName === "MemeUSD" || !tx.contractName)
  );
  assert(createTx && createTx.contractAddress, "Could not locate MemeUSD CREATE tx in Foundry output");

  const contractAddress = getAddress(createTx.contractAddress);
  const txHash = createTx.hash;
  const actualSender =
    createTx.transaction?.from && isAddress(createTx.transaction.from)
      ? getAddress(createTx.transaction.from)
      : deployerAddress;

  if (flags.dryRun) {
    console.log(`[foundry] Dry-run simulated MemeUSD address: ${contractAddress}`);
    return {
      dryRun: true,
      engine: "foundry",
      chainId,
      deployer: actualSender || null,
      predictedAddress: contractAddress,
    };
  }

  assert(txHash, "Missing transaction hash in Foundry broadcast log");
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 180_000,
  });
  assert.equal(receipt.status, "success", "Foundry deployment transaction reverted");

  const artifact = loadCompiledArtifact();
  const verified = await verifyDeployedMemeUSD(
    publicClient,
    contractAddress,
    artifact.abi
  );

  const { manifest, targetFile } = saveDeploymentRecords({
    engine: "foundry",
    chainId,
    chainName: chain.name,
    rpcUrl: flags.rpcUrl,
    deployer: actualSender,
    txHash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed,
    verified,
    outputPath: flags.output,
    noSyncWeb: flags.noSyncWeb,
  });

  console.log(`[foundry] Deployed: ${verified.name} (${verified.symbol}) at ${verified.address}`);
  console.log(`[foundry] Saved   : ${targetFile}`);
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  deployWithFoundry().catch((err) => {
    console.error("[foundry] Deployment failed:", err.message || err);
    process.exit(1);
  });
}
