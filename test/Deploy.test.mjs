import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  isAddress,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { deployWithViem } from "../scripts/deploy-viem.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const artifact = JSON.parse(
  fs.readFileSync(path.join(rootDir, "artifacts", "MemeUSD.json"), "utf8")
);

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForRpc(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Anvil RPC did not become ready within ${timeoutMs}ms`);
}

describe("viem & Foundry Deployment Scripts (London EVM / Popcateum chainId 1213)", () => {
  let anvilProcess;
  let rpcUrl;
  let tmpDir;
  let publicClient;
  let userWallet;
  const userAccount = privateKeyToAccount(
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
  );

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "memeusd-deploy-test-"));
    const port = await getFreePort();
    rpcUrl = `http://127.0.0.1:${port}`;
    const anvilBin = path.join(rootDir, "node_modules", ".bin", "anvil");

    // Run Anvil strictly on London hardfork (no PUSH0 / MCOPY) with Popcateum chainId 1213
    anvilProcess = spawn(
      anvilBin,
      ["--port", String(port), "--chain-id", "1213", "--hardfork", "london"],
      { stdio: "ignore" }
    );
    await waitForRpc(rpcUrl);

    const chain = defineChain({
      id: 1213,
      name: "Popcateum Local London",
      nativeCurrency: { name: "Popcat", symbol: "POP", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    });
    publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
    userWallet = createWalletClient({ account: userAccount, chain, transport: http(rpcUrl) });
  });

  after(() => {
    if (anvilProcess) anvilProcess.kill("SIGTERM");
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("deploys MemeUSD via viem (dry-run & broadcast) and mints 1:1 on London EVM", async () => {
    const outFile = path.join(tmpDir, "viem-1213.json");

    const sim = await deployWithViem([
      "--network",
      "local",
      "--rpc",
      rpcUrl,
      "--chain-id",
      "1213",
      "--dry-run",
      "--no-sync-web",
    ]);
    assert.equal(sim.dryRun, true);
    assert.equal(sim.engine, "viem");
    assert.ok(isAddress(sim.predictedAddress));

    const deployed = await deployWithViem([
      "--network",
      "local",
      "--rpc",
      rpcUrl,
      "--chain-id",
      "1213",
      "--output",
      outFile,
      "--no-sync-web",
    ]);

    assert.equal(deployed.engine, "viem");
    assert.equal(deployed.address, sim.predictedAddress);
    assert.equal(deployed.name, "MemeUSD");
    assert.equal(deployed.symbol, "MUSD");
    assert.equal(deployed.decimals, 18);
    assert.ok(fs.existsSync(outFile));

    const tx = await userWallet.writeContract({
      address: deployed.address,
      abi: artifact.abi,
      functionName: "mint",
      value: parseEther("1"),
    });
    await publicClient.waitForTransactionReceipt({ hash: tx });

    const bal = await publicClient.readContract({
      address: deployed.address,
      abi: artifact.abi,
      functionName: "balanceOf",
      args: [userAccount.address],
    });
    assert.equal(bal, parseEther("1"));
  });

  it("executes Foundry DeployMemeUSD.s.sol script cleanly on London EVM", () => {
    const forgeBin = path.join(rootDir, "node_modules", ".bin", "forge");
    const res = spawnSync(
      forgeBin,
      ["script", "script/DeployMemeUSD.s.sol:DeployMemeUSD", "--offline"],
      { cwd: rootDir, encoding: "utf8" }
    );
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /Script ran successfully/);
    assert.match(res.stdout, /contract MemeUSD 0x[0-9a-fA-F]{40}/);
  });
});
