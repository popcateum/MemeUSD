import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  createPublicClient,
  defineChain,
  getAddress,
  http,
  isAddress,
  keccak256,
} from "viem";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "..");

export const ANVIL_DEFAULT_PRIVATE_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";

export const POPCATEUM_CHAIN = defineChain({
  id: 1213,
  name: "Popcateum",
  nativeCurrency: { name: "Popcat", symbol: "POP", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://dataseed.popcateum.org"] },
  },
  blockExplorers: {
    default: { name: "PopcatScan", url: "https://popcatscan.popcateum.org" },
  },
});

export const LOCAL_CHAIN = defineChain({
  id: 31337,
  name: "Localhost (Anvil)",
  nativeCurrency: { name: "Local Native", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["http://127.0.0.1:8545"] },
  },
});

export function parseDeployFlags(argv = process.argv.slice(2)) {
  const { values } = parseArgs({
    args: argv,
    options: {
      engine: { type: "string" },
      network: { type: "string" },
      rpc: { type: "string" },
      "chain-id": { type: "string" },
      "private-key": { type: "string" },
      account: { type: "string" },
      sender: { type: "string" },
      browser: { type: "boolean", default: false },
      "browser-port": { type: "string" },
      "browser-disable-open": { type: "boolean", default: false },
      output: { type: "string" },
      "dry-run": { type: "boolean", default: false },
      offline: { type: "boolean", default: false },
      "no-sync-web": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
    strict: false,
  });

  const network = String(
    values.network || process.env.NETWORK || "popcateum"
  ).toLowerCase();

  const isLocal = network === "local" || network === "localhost" || network === "anvil";

  const defaultChain = isLocal ? LOCAL_CHAIN : POPCATEUM_CHAIN;
  const rpcUrl = String(
    values.rpc || process.env.RPC_URL || defaultChain.rpcUrls.default.http[0]
  );

  const explicitChainId = values["chain-id"]
    ? Number(values["chain-id"])
    : process.env.CHAIN_ID
      ? Number(process.env.CHAIN_ID)
      : null;

  const rawKey =
    (typeof values["private-key"] === "string" && values["private-key"]) ||
    process.env.MEMEUSD_DEPLOYER_KEY ||
    process.env.PRIVATE_KEY ||
    "";

  const browser = Boolean(values.browser);

  const normalizedKey = rawKey
    ? rawKey.startsWith("0x")
      ? rawKey
      : `0x${rawKey}`
    : isLocal && !values.account && !values.sender && !browser
      ? ANVIL_DEFAULT_PRIVATE_KEY
      : "";

  return {
    engine: typeof values.engine === "string" ? values.engine.toLowerCase() : "viem",
    network,
    isLocal,
    rpcUrl,
    explicitChainId,
    privateKey: normalizedKey,
    accountName: typeof values.account === "string" ? values.account : "",
    sender: typeof values.sender === "string" ? values.sender : "",
    browser,
    browserPort:
      typeof values["browser-port"] === "string" ? values["browser-port"] : "",
    browserDisableOpen: Boolean(values["browser-disable-open"]),
    output: typeof values.output === "string" ? values.output : "",
    dryRun: Boolean(values["dry-run"]),
    offline: Boolean(values.offline),
    noSyncWeb: Boolean(values["no-sync-web"]),
    help: Boolean(values.help),
  };
}

export async function resolvePublicConnection(flags) {
  const probeClient = createPublicClient({
    transport: http(flags.rpcUrl),
  });
  const remoteChainId = await probeClient.getChainId();

  if (flags.explicitChainId !== null) {
    assert.equal(
      remoteChainId,
      flags.explicitChainId,
      `RPC chainId (${remoteChainId}) does not match expected --chain-id (${flags.explicitChainId})`
    );
  } else if (!flags.isLocal && flags.network === "popcateum" && !process.env.RPC_URL) {
    assert.equal(
      remoteChainId,
      1213,
      `Popcateum RPC returned unexpected chainId ${remoteChainId} (expected 1213)`
    );
  }

  const chain =
    remoteChainId === 1213
      ? defineChain({
          ...POPCATEUM_CHAIN,
          rpcUrls: { default: { http: [flags.rpcUrl] } },
        })
      : defineChain({
          id: remoteChainId,
          name: flags.isLocal ? `Localhost (${remoteChainId})` : `EVM Chain ${remoteChainId}`,
          nativeCurrency: {
            name: remoteChainId === 1213 ? "Popcat" : "Native",
            symbol: remoteChainId === 1213 ? "POP" : "ETH",
            decimals: 18,
          },
          rpcUrls: { default: { http: [flags.rpcUrl] } },
        });

  const publicClient = createPublicClient({
    chain,
    transport: http(flags.rpcUrl),
    pollingInterval: flags.isLocal ? 100 : 1500,
    cacheTime: 0,
  });

  return { chain, chainId: remoteChainId, publicClient };
}

export function loadCompiledArtifact() {
  const artifactPath = path.join(ROOT_DIR, "artifacts", "MemeUSD.json");
  if (!fs.existsSync(artifactPath)) {
    throw new Error(
      "Missing artifacts/MemeUSD.json. Run `npm run compile` before deploying."
    );
  }
  return JSON.parse(fs.readFileSync(artifactPath, "utf8"));
}

export async function verifyDeployedMemeUSD(publicClient, address, abi) {
  assert(address && isAddress(address), `Invalid deployed address: ${address}`);
  const checksumAddress = getAddress(address);

  const code = await publicClient.getCode({ address: checksumAddress });
  assert(code && code !== "0x", `No bytecode found at ${checksumAddress}`);

  const [name, symbol, decimals, totalSupply] = await Promise.all([
    publicClient.readContract({
      address: checksumAddress,
      abi,
      functionName: "name",
    }),
    publicClient.readContract({
      address: checksumAddress,
      abi,
      functionName: "symbol",
    }),
    publicClient.readContract({
      address: checksumAddress,
      abi,
      functionName: "decimals",
    }),
    publicClient.readContract({
      address: checksumAddress,
      abi,
      functionName: "totalSupply",
    }),
  ]);

  assert.equal(name, "MemeUSD", `Unexpected name(): ${name}`);
  assert.equal(symbol, "MUSD", `Unexpected symbol(): ${symbol}`);
  assert.equal(decimals, 18, `Unexpected decimals(): ${decimals}`);

  return {
    address: checksumAddress,
    name,
    symbol,
    decimals,
    totalSupply: totalSupply.toString(),
    codeHash: keccak256(code),
  };
}

export function saveDeploymentRecords({
  engine,
  chainId,
  chainName,
  rpcUrl,
  deployer,
  txHash,
  blockNumber,
  gasUsed,
  verified,
  outputPath,
  noSyncWeb,
}) {
  const manifest = {
    contractName: "MemeUSD",
    name: verified.name,
    symbol: verified.symbol,
    decimals: verified.decimals,
    address: verified.address,
    codeHash: verified.codeHash,
    chainId,
    network: chainName,
    rpcUrl,
    engine,
    deployer: deployer ? getAddress(deployer) : null,
    txHash: txHash ?? null,
    blockNumber: blockNumber !== undefined ? Number(blockNumber) : null,
    gasUsed: gasUsed !== undefined ? String(gasUsed) : null,
    deployedAt: new Date().toISOString(),
  };

  const targetFile =
    outputPath || path.join(ROOT_DIR, "deployments", `${chainId}.json`);
  fs.mkdirSync(path.dirname(targetFile), { recursive: true });
  fs.writeFileSync(targetFile, `${JSON.stringify(manifest, null, 2)}\n`);

  if (!noSyncWeb) {
    const webDeploymentsPath = path.join(
      ROOT_DIR,
      "src",
      "contracts",
      "deployments.json"
    );
    const current = fs.existsSync(webDeploymentsPath)
      ? JSON.parse(fs.readFileSync(webDeploymentsPath, "utf8"))
      : {};
    current[String(chainId)] = verified.address;
    fs.mkdirSync(path.dirname(webDeploymentsPath), { recursive: true });
    fs.writeFileSync(webDeploymentsPath, `${JSON.stringify(current, null, 2)}\n`);
  }

  return { manifest, targetFile };
}
