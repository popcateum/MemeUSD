import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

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

describe("MemeUSD (MUSD) Smart Contract", () => {
  let anvilProcess;
  let publicClient;
  let deployerWallet;
  let aliceWallet;
  let bobWallet;
  let contractAddress;

  const deployer = privateKeyToAccount(
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
  );
  const alice = privateKeyToAccount(
    "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d"
  );
  const bob = privateKeyToAccount(
    "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"
  );

  before(async () => {
    const port = await getFreePort();
    const rpcUrl = `http://127.0.0.1:${port}`;
    const anvilBin = path.join(rootDir, "node_modules", ".bin", "anvil");

    anvilProcess = spawn(anvilBin, ["--port", String(port), "--chain-id", "1213"], {
      stdio: "ignore",
    });

    await waitForRpc(rpcUrl);

    const chain = defineChain({
      id: 1213,
      name: "Popcateum Local",
      nativeCurrency: { name: "Popcat", symbol: "POP", decimals: 18 },
      rpcUrls: { default: { http: [rpcUrl] } },
    });

    publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
    deployerWallet = createWalletClient({ account: deployer, chain, transport: http(rpcUrl) });
    aliceWallet = createWalletClient({ account: alice, chain, transport: http(rpcUrl) });
    bobWallet = createWalletClient({ account: bob, chain, transport: http(rpcUrl) });

    const deployHash = await deployerWallet.deployContract({
      abi: artifact.abi,
      bytecode: artifact.bytecode,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
    contractAddress = receipt.contractAddress;
    assert.ok(contractAddress, "Contract should deploy with valid address");
  });

  after(() => {
    if (anvilProcess) {
      anvilProcess.kill("SIGTERM");
    }
  });

  it("exposes MemeUSD / MUSD / 18 decimals metadata with zero initial supply", async () => {
    const [name, symbol, decimals, totalSupply, totalBacking] = await Promise.all([
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "name",
      }),
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "symbol",
      }),
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "decimals",
      }),
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "totalSupply",
      }),
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "totalBacking",
      }),
    ]);

    assert.equal(name, "MemeUSD");
    assert.equal(symbol, "MUSD");
    assert.equal(decimals, 18);
    assert.equal(totalSupply, 0n);
    assert.equal(totalBacking, 0n);
  });

  it("allows anyone to mint 1 MUSD by depositing 1 native token (1:1 unlimited)", async () => {
    const oneToken = parseEther("1");
    const hash1 = await aliceWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "mint",
      value: oneToken,
    });
    await publicClient.waitForTransactionReceipt({ hash: hash1 });

    const aliceBalance = await publicClient.readContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "balanceOf",
      args: [alice.address],
    });
    assert.equal(aliceBalance, oneToken);

    // Bob deposits 2,500 native tokens without restriction
    const largeDeposit = parseEther("2500");
    const hash2 = await bobWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "mint",
      value: largeDeposit,
    });
    await publicClient.waitForTransactionReceipt({ hash: hash2 });

    const [bobBalance, totalSupply, totalBacking] = await Promise.all([
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "balanceOf",
        args: [bob.address],
      }),
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "totalSupply",
      }),
      publicClient.readContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "totalBacking",
      }),
    ]);

    assert.equal(bobBalance, largeDeposit);
    assert.equal(totalSupply, oneToken + largeDeposit);
    assert.equal(totalBacking, oneToken + largeDeposit);
  });

  it("mints 1:1 via direct native transfer (receive) and mintTo()", async () => {
    const halfToken = parseEther("0.5");
    const directTx = await aliceWallet.sendTransaction({
      to: contractAddress,
      value: halfToken,
    });
    await publicClient.waitForTransactionReceipt({ hash: directTx });

    const aliceBalance = await publicClient.readContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "balanceOf",
      args: [alice.address],
    });
    assert.equal(aliceBalance, parseEther("1.5"));

    const giftAmount = parseEther("3.25");
    const giftTx = await aliceWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "mintTo",
      args: [bob.address],
      value: giftAmount,
    });
    await publicClient.waitForTransactionReceipt({ hash: giftTx });

    const bobBalance = await publicClient.readContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "balanceOf",
      args: [bob.address],
    });
    assert.equal(bobBalance, parseEther("2503.25"));
  });

  it("reverts when minting or withdrawing 0 amount", async () => {
    await assert.rejects(
      aliceWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "mint",
        value: 0n,
      })
    );

    await assert.rejects(
      aliceWallet.writeContract({
        address: contractAddress,
        abi: artifact.abi,
        functionName: "withdraw",
        args: [0n],
      })
    );
  });

  it("allows burning MUSD to redeem native tokens 1:1", async () => {
    const redeemAmount = parseEther("1");
    const nativeBefore = await publicClient.getBalance({ address: alice.address });

    const tx = await aliceWallet.writeContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "withdraw",
      args: [redeemAmount],
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
    const gasCost = receipt.gasUsed * receipt.effectiveGasPrice;

    const nativeAfter = await publicClient.getBalance({ address: alice.address });
    const aliceMusdAfter = await publicClient.readContract({
      address: contractAddress,
      abi: artifact.abi,
      functionName: "balanceOf",
      args: [alice.address],
    });

    assert.equal(aliceMusdAfter, parseEther("0.5"));
    assert.equal(nativeAfter, nativeBefore + redeemAmount - gasCost);
  });
});
