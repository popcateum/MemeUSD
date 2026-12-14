import assert from "node:assert/strict";
import {
  createWalletClient,
  formatEther,
  getAddress,
  getContractAddress,
  http,
  isAddress,
  walletActions,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  loadCompiledArtifact,
  parseDeployFlags,
  resolvePublicConnection,
  saveDeploymentRecords,
  verifyDeployedMemeUSD,
} from "./deploy-shared.mjs";

export async function deployWithViem(argv = process.argv.slice(2)) {
  const flags = parseDeployFlags(argv);

  if (flags.help) {
    console.log(`Usage: npm run deploy:viem -- [options]

Options:
  --network <popcateum|local>   Target network (default: popcateum)
  --rpc <url>                   Override JSON-RPC URL
  --chain-id <id>               Expected chain ID check
  --private-key <0x...>         Deployer private key (or set PRIVATE_KEY / MEMEUSD_DEPLOYER_KEY)
  --sender <0x...>              Unlocked RPC sender address (for local Anvil nodes)
  --dry-run                     Estimate gas & predicted contract address without broadcasting
  --output <path>               Custom output path for deployment manifest JSON
  --no-sync-web                 Do not overwrite src/contracts/deployments.json`);
    return null;
  }

  const artifact = loadCompiledArtifact();
  const { chain, chainId, publicClient } = await resolvePublicConnection(flags);

  let account;
  let deployerAddress;

  if (flags.privateKey) {
    assert(
      /^0x[0-9a-fA-F]{64}$/.test(flags.privateKey),
      "Invalid private key format (expected 32-byte hex string)"
    );
    account = privateKeyToAccount(flags.privateKey);
    deployerAddress = account.address;
  } else if (flags.isLocal) {
    if (flags.sender && isAddress(flags.sender)) {
      deployerAddress = getAddress(flags.sender);
    } else {
      const unlocked = await publicClient.extend(walletActions).getAddresses();
      assert(unlocked.length > 0, "No unlocked accounts available on local RPC");
      deployerAddress = getAddress(unlocked[0]);
    }
    account = deployerAddress;
  } else {
    throw new Error(
      "Missing deployer private key. Set PRIVATE_KEY=0x... (or MEMEUSD_DEPLOYER_KEY) or pass --private-key 0x..."
    );
  }

  const [balance, nonce, estimatedGas] = await Promise.all([
    publicClient.getBalance({ address: deployerAddress }),
    publicClient.getTransactionCount({ address: deployerAddress, blockTag: "pending" }),
    publicClient.estimateGas({
      account: deployerAddress,
      data: artifact.bytecode,
    }),
  ]);

  const predictedAddress = getContractAddress({
    from: deployerAddress,
    nonce: BigInt(nonce),
  });

  console.log(`[viem] Target     : ${chain.name} (chainId=${chainId})`);
  console.log(`[viem] RPC        : ${flags.rpcUrl}`);
  console.log(`[viem] Deployer   : ${deployerAddress} (balance: ${formatEther(balance)} ${chain.nativeCurrency.symbol})`);
  console.log(`[viem] Nonce      : ${nonce}`);
  console.log(`[viem] Est. Gas   : ${estimatedGas}`);
  console.log(`[viem] Predicted  : ${predictedAddress}`);

  if (flags.dryRun) {
    console.log("[viem] Dry-run complete. No transaction broadcast.");
    return {
      dryRun: true,
      engine: "viem",
      chainId,
      deployer: deployerAddress,
      predictedAddress,
      estimatedGas: estimatedGas.toString(),
    };
  }

  const walletClient = createWalletClient({
    account,
    chain,
    transport: http(flags.rpcUrl, { retryCount: 0 }),
  });

  const txHash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: artifact.bytecode,
    gas: (estimatedGas * 120n) / 100n,
  });

  console.log(`[viem] Tx Hash    : ${txHash}`);
  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    timeout: 180_000,
  });

  assert.equal(receipt.status, "success", "Deployment transaction reverted");
  assert(receipt.contractAddress, "Missing contractAddress in receipt");
  assert.equal(
    getAddress(receipt.contractAddress),
    getAddress(predictedAddress),
    "Deployed address differed from CREATE prediction"
  );

  const verified = await verifyDeployedMemeUSD(
    publicClient,
    receipt.contractAddress,
    artifact.abi
  );

  const { manifest, targetFile } = saveDeploymentRecords({
    engine: "viem",
    chainId,
    chainName: chain.name,
    rpcUrl: flags.rpcUrl,
    deployer: deployerAddress,
    txHash,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed,
    verified,
    outputPath: flags.output,
    noSyncWeb: flags.noSyncWeb,
  });

  console.log(`[viem] Deployed   : ${verified.name} (${verified.symbol}) at ${verified.address}`);
  console.log(`[viem] Saved      : ${targetFile}`);
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  deployWithViem().catch((err) => {
    console.error("[viem] Deployment failed:", err.message || err);
    process.exit(1);
  });
}
