import { defineChain, type Chain } from "viem";

export const popcateum = defineChain({
  id: 1213,
  name: "Popcateum",
  nativeCurrency: {
    name: "Popcat",
    symbol: "POP",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://dataseed.popcateum.org"],
    },
  },
  blockExplorers: {
    default: {
      name: "PopcatScan",
      url: "https://popcatscan.popcateum.org",
    },
  },
});

export const localhost = defineChain({
  id: 31337,
  name: "Localhost (Anvil / Hardhat)",
  nativeCurrency: {
    name: "Local Native",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["http://127.0.0.1:8545"],
    },
  },
});

const KNOWN_CHAINS: Record<
  number,
  { name: string; symbol: string; explorerUrl?: string }
> = {
  1213: {
    name: "Popcateum",
    symbol: "POP",
    explorerUrl: "https://popcatscan.popcateum.org",
  },
  31337: {
    name: "Localhost 31337",
    symbol: "ETH",
  },
  1: {
    name: "Ethereum",
    symbol: "ETH",
    explorerUrl: "https://etherscan.io",
  },
  11155111: {
    name: "Sepolia",
    symbol: "ETH",
    explorerUrl: "https://sepolia.etherscan.io",
  },
  8453: {
    name: "Base",
    symbol: "ETH",
    explorerUrl: "https://basescan.org",
  },
  42161: {
    name: "Arbitrum One",
    symbol: "ETH",
    explorerUrl: "https://arbiscan.io",
  },
  137: {
    name: "Polygon",
    symbol: "POL",
    explorerUrl: "https://polygonscan.com",
  },
  56: {
    name: "BNB Smart Chain",
    symbol: "BNB",
    explorerUrl: "https://bscscan.com",
  },
};

export function getChainMeta(chainId: number | null): {
  name: string;
  symbol: string;
  explorerUrl?: string;
} {
  if (!chainId) {
    return KNOWN_CHAINS[1213];
  }
  return (
    KNOWN_CHAINS[chainId] ?? {
      name: `EVM Chain #${chainId}`,
      symbol: "NATIVE",
    }
  );
}

export function buildViemChain(chainId: number): Chain {
  if (chainId === 1213) return popcateum;
  if (chainId === 31337) return localhost;
  const meta = getChainMeta(chainId);
  return defineChain({
    id: chainId,
    name: meta.name,
    nativeCurrency: {
      name: meta.symbol,
      symbol: meta.symbol,
      decimals: 18,
    },
    rpcUrls: {
      default: { http: [""] },
    },
    ...(meta.explorerUrl
      ? {
          blockExplorers: {
            default: { name: "Explorer", url: meta.explorerUrl },
          },
        }
      : {}),
  });
}

export const POPCATEUM_ADD_CHAIN_PARAMS = {
  chainId: "0x4bd", // 1213
  chainName: "Popcateum",
  nativeCurrency: {
    name: "Popcat",
    symbol: "POP",
    decimals: 18,
  },
  rpcUrls: ["https://dataseed.popcateum.org"],
  blockExplorers: ["https://popcatscan.popcateum.org"],
};
