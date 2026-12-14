# MemeUSD (MUSD)

![MemeUSD Popcat $1 Bill](public/memeusd-bill.png)

**MemeUSD (`MUSD`)** is a permissionless, 1:1 native-token-backed ERC-20 meme dollar built on OpenZeppelin (`ERC20`, `ERC20Permit`, `ReentrancyGuard`), paired with a React + `viem` minting and redemption web application.

## Token Specification

| Property | Value |
| --- | --- |
| **Name** | `MemeUSD` |
| **Symbol (Ticker)** | `MUSD` |
| **Decimals** | `18` |
| **Max Supply** | Unlimited |
| **Access** | Permissionless (anyone can mint and redeem at any time) |
| **Mint Rule** | Deposit `1` native token → Mint `1 MUSD` (`mint()`, `deposit()`, `mintTo()`, or direct native transfer via `receive()`) |
| **Redeem Rule** | Burn `1 MUSD` → Withdraw `1` native token (`withdraw()`, `withdrawTo()`) |
| **Target Network** | Popcateum Mainnet (`Chain ID: 1213`, Native Token: `POP`, RPC: `https://dataseed.popcateum.org`) |
| **Contract Address** | `0x97014FbD16068717BBa0C653768b36D108e9a5aF` ([View on PopcatScan](https://popcatscan.popcateum.org/address/0x97014FbD16068717BBa0C653768b36D108e9a5aF)) |
| **Web App** | [https://musd.popcateum.org](https://musd.popcateum.org) |

## Project Structure

- `contracts/MemeUSD.sol` — OpenZeppelin-based 1:1 native-collateralized ERC-20 smart contract
- `script/DeployMemeUSD.s.sol` — Foundry Solidity deployment script
- `scripts/` — `solc` compiler (`compile.mjs`), `viem` deployer (`deploy-viem.mjs`), and Foundry deployer (`deploy-foundry.mjs`)
- `test/` — Foundry unit tests (`MemeUSD.t.sol`) and local Anvil integration tests (`MemeUSD.test.mjs`, `Deploy.test.mjs`)
- `deployments/` — Per-chain deployment manifests (`deployments/1213.json`)
- `src/` — React + TypeScript + Vite web application for wallet connection, 1:1 minting, and redemption
- `public/` — Custom Popcat $1 banknote artwork (`memeusd-bill.png`), avatar icon (`memeusd-icon.png`), and transparent gold MUSD seal (`musd-seal.png`)

## Getting Started

```bash
# Install dependencies
npm install

# Compile MemeUSD.sol (generates artifacts/MemeUSD.json & src/contracts/MemeUSD.ts)
npm run compile

# Run all smart contract & deployment tests (Foundry + local Anvil)
npm test

# Start the web development server
npm run dev

# Build the production web bundle
npm run build
```

## GitHub Pages Deployment (`musd.popcateum.org`)

Automatic deployment to GitHub Pages with custom domain `musd.popcateum.org` (`public/CNAME`) is configured via `.github/workflows/deploy-pages.yml`:

1. Configure a DNS `CNAME` record for `musd.popcateum.org` pointing to `popcateum.github.io`.
2. In the GitHub repository, navigate to **Settings → Pages → Build and deployment**, set **Source** to **GitHub Actions**, and set **Custom domain** to `musd.popcateum.org` (enable **Enforce HTTPS**).
3. Pushing to the `main` branch (or clicking **Run workflow** in the **Actions** tab) builds `./dist` (including `CNAME`) and publishes the web app to `https://musd.popcateum.org`.

## Contract Deployment

Both deployment engines compile with `evm_version = "london"` for full Popcateum Mainnet compatibility and automatically update `deployments/<chainId>.json` as well as `src/contracts/deployments.json` for the web frontend.

### Option A: Deploy with Foundry (`forge script`)

```bash
# 1) Sign & broadcast via Browser Wallet (MetaMask / PopcatMask, opens http://127.0.0.1:9545)
npm run deploy:foundry:browser

# 2) Deploy to Popcateum Mainnet with a private key
PRIVATE_KEY=0xYOUR_PRIVATE_KEY npm run deploy:foundry:popcateum

# 3) Deploy to Popcateum Mainnet using an encrypted Foundry keystore account
npm run deploy:foundry:popcateum -- --account my-deployer --sender 0xYOUR_ADDRESS

# 4) Deploy to a local Anvil node (unlocked or browser wallet)
npm run deploy:foundry:local
npm run deploy:foundry:browser:local

# 5) Dry-run simulation without broadcasting
npm run deploy:foundry -- --network popcateum --dry-run

# 6) Direct forge CLI invocation with --browser
npx forge script script/DeployMemeUSD.s.sol:DeployMemeUSD \
  --rpc-url https://dataseed.popcateum.org \
  --browser \
  --broadcast
```

### Option B: Deploy with `viem`

```bash
# 1) Deploy to Popcateum Mainnet (Chain ID: 1213)
PRIVATE_KEY=0xYOUR_PRIVATE_KEY npm run deploy:viem:popcateum

# 2) Deploy to a local Anvil node (http://127.0.0.1:8545)
npm run deploy:viem:local

# 3) Dry-run gas estimation & predicted CREATE address without broadcasting
PRIVATE_KEY=0xYOUR_PRIVATE_KEY npm run deploy:viem -- --network popcateum --dry-run

# 4) Deploy to a custom EVM RPC
PRIVATE_KEY=0xYOUR_PRIVATE_KEY npm run deploy:viem -- --rpc https://your-rpc.example --chain-id 11155111
```
