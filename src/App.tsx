import { useCallback, useEffect, useMemo, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  formatEther,
  getAddress,
  http,
  isAddress,
  parseEther,
  type Address,
} from "viem";
import { MEME_USD_ABI } from "./contracts/MemeUSD";
import deployments from "./contracts/deployments.json";
import {
  POPCATEUM_ADD_CHAIN_PARAMS,
  buildViemChain,
  getChainMeta,
  localhost,
  popcateum,
} from "./lib/chains";

type Mode = "mint" | "redeem";

const DEPLOYED_ADDRESSES = deployments as Record<string, string>;

export const POPCATEUM_MEMEUSD_ADDRESS = getAddress(
  (import.meta.env.VITE_MEMEUSD_ADDRESS ?? "").trim() ||
    DEPLOYED_ADDRESSES["1213"] ||
    "0x97014FbD16068717BBa0C653768b36D108e9a5aF"
);

function resolveTargetChainAndContract(walletChainId: number | null): {
  targetChainId: number;
  contractAddress: Address;
} {
  if (
    walletChainId === 31337 &&
    DEPLOYED_ADDRESSES["31337"] &&
    isAddress(DEPLOYED_ADDRESSES["31337"])
  ) {
    return {
      targetChainId: 31337,
      contractAddress: getAddress(DEPLOYED_ADDRESSES["31337"]),
    };
  }
  return {
    targetChainId: 1213,
    contractAddress: POPCATEUM_MEMEUSD_ADDRESS,
  };
}

function shortenAddress(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function assetUrl(filename: string): string {
  return `${import.meta.env.BASE_URL}${filename}`;
}

function formatDisplayAmount(wei: bigint, maxDecimals = 4): string {
  const raw = formatEther(wei);
  const [whole, frac = ""] = raw.split(".");
  const groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmedFrac = frac.slice(0, maxDecimals).replace(/0+$/, "");
  return trimmedFrac ? `${groupedWhole}.${trimmedFrac}` : groupedWhole;
}

export function App() {
  const [account, setAccount] = useState<Address | null>(null);
  const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>("mint");
  const [amountInput, setAmountInput] = useState<string>("1");
  const [copied, setCopied] = useState<boolean>(false);

  const [nativeBalance, setNativeBalance] = useState<bigint>(0n);
  const [musdBalance, setMusdBalance] = useState<bigint>(0n);
  const [totalSupply, setTotalSupply] = useState<bigint>(0n);
  const [totalBacking, setTotalBacking] = useState<bigint>(0n);
  const [onchainReady, setOnchainReady] = useState<boolean>(false);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [status, setStatus] = useState<{
    kind: "success" | "error";
    message: string;
    txHash?: string;
  } | null>(null);

  const { targetChainId, contractAddress } = useMemo(
    () => resolveTargetChainAndContract(walletChainId),
    [walletChainId]
  );

  const targetMeta = useMemo(() => getChainMeta(targetChainId), [targetChainId]);
  const walletChainMeta = useMemo(
    () => getChainMeta(walletChainId ?? targetChainId),
    [walletChainId, targetChainId]
  );
  const isWrongNetwork = Boolean(account && walletChainId !== targetChainId);

  // Dedicated read client pointed directly at the target network RPC (Popcateum Mainnet by default)
  // so balances & total supply load reliably even before wallet connection or while on another network.
  const readClient = useMemo(() => {
    if (targetChainId === 31337) {
      return createPublicClient({
        chain: localhost,
        transport: http("http://127.0.0.1:8545"),
      });
    }
    return createPublicClient({
      chain: popcateum,
      transport: http("https://dataseed.popcateum.org"),
    });
  }, [targetChainId]);

  useEffect(() => {
    const eth = window.ethereum;
    if (!eth) return;

    const syncInitial = async () => {
      try {
        const [rawChainId, accounts] = await Promise.all([
          eth.request({ method: "eth_chainId" }) as Promise<string>,
          eth.request({ method: "eth_accounts" }) as Promise<string[]>,
        ]);
        const parsedChain = Number.parseInt(rawChainId, 16);
        if (Number.isFinite(parsedChain)) {
          setWalletChainId(parsedChain);
        }
        if (accounts?.[0] && isAddress(accounts[0])) {
          setAccount(getAddress(accounts[0]));
        }
      } catch {
        // Wallet locked or unavailable
      }
    };

    const onAccountsChanged = (accs: unknown) => {
      const list = Array.isArray(accs) ? (accs as string[]) : [];
      setAccount(list[0] && isAddress(list[0]) ? getAddress(list[0]) : null);
    };

    const onChainChanged = (hexId: unknown) => {
      const parsed =
        typeof hexId === "string" ? Number.parseInt(hexId, 16) : Number(hexId);
      if (Number.isFinite(parsed)) {
        setWalletChainId(parsed);
        setStatus(null);
      }
    };

    void syncInitial();
    eth.on?.("accountsChanged", onAccountsChanged);
    eth.on?.("chainChanged", onChainChanged);

    return () => {
      eth.removeListener?.("accountsChanged", onAccountsChanged);
      eth.removeListener?.("chainChanged", onChainChanged);
    };
  }, []);

  const refreshOnchainData = useCallback(async () => {
    try {
      const [supply, backing, userNative, userMusd] = await Promise.all([
        readClient.readContract({
          address: contractAddress,
          abi: MEME_USD_ABI,
          functionName: "totalSupply",
        }),
        readClient.readContract({
          address: contractAddress,
          abi: MEME_USD_ABI,
          functionName: "totalBacking",
        }),
        account
          ? readClient.getBalance({ address: account })
          : Promise.resolve(0n),
        account
          ? readClient.readContract({
              address: contractAddress,
              abi: MEME_USD_ABI,
              functionName: "balanceOf",
              args: [account],
            })
          : Promise.resolve(0n),
      ]);

      setTotalSupply(supply);
      setTotalBacking(backing);
      setNativeBalance(userNative);
      setMusdBalance(userMusd);
      setOnchainReady(true);
    } catch {
      setOnchainReady(false);
    }
  }, [account, contractAddress, readClient]);

  useEffect(() => {
    void refreshOnchainData();
    const timer = window.setInterval(() => {
      void refreshOnchainData();
    }, 6000);
    return () => window.clearInterval(timer);
  }, [refreshOnchainData]);

  const connectWallet = async () => {
    if (!window.ethereum) {
      setStatus({
        kind: "error",
        message:
          "브라우저에서 EVM 지갑(MetaMask, PopcatMask, Rabby 등)을 찾을 수 없습니다. 지갑 확장 프로그램을 설치해 주세요.",
      });
      return;
    }

    try {
      setBusyLabel("지갑 연결 중...");
      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as string[];
      const rawChainId = (await window.ethereum.request({
        method: "eth_chainId",
      })) as string;
      const parsedChain = Number.parseInt(rawChainId, 16);

      if (Number.isFinite(parsedChain)) {
        setWalletChainId(parsedChain);
      }
      if (accounts?.[0] && isAddress(accounts[0])) {
        setAccount(getAddress(accounts[0]));
      }
      setStatus(null);
    } catch (err) {
      setStatus({
        kind: "error",
        message: err instanceof Error ? err.message : "지갑 연결이 취소되었습니다.",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const switchToPopcateum = async (): Promise<boolean> => {
    if (!window.ethereum) return false;
    try {
      setBusyLabel("Popcateum 네트워크 전환 중...");
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: POPCATEUM_ADD_CHAIN_PARAMS.chainId }],
      });
      setWalletChainId(1213);
      return true;
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        try {
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [POPCATEUM_ADD_CHAIN_PARAMS],
          });
          setWalletChainId(1213);
          return true;
        } catch (addErr) {
          setStatus({
            kind: "error",
            message:
              addErr instanceof Error
                ? addErr.message
                : "Popcateum 네트워크 추가에 실패했습니다.",
          });
          return false;
        }
      }
      setStatus({
        kind: "error",
        message:
          err instanceof Error ? err.message : "네트워크 전환에 실패했습니다.",
      });
      return false;
    } finally {
      setBusyLabel(null);
    }
  };

  const parsedAmount = useMemo(() => {
    const clean = amountInput.trim();
    if (!clean) return null;
    try {
      const val = parseEther(clean);
      return val > 0n ? val : null;
    } catch {
      return null;
    }
  }, [amountInput]);

  const handleSubmit = async () => {
    if (!account || !window.ethereum) {
      await connectWallet();
      return;
    }

    if (walletChainId !== targetChainId) {
      await switchToPopcateum();
      return;
    }

    if (!parsedAmount) {
      setStatus({
        kind: "error",
        message: "0보다 큰 수량을 입력해 주세요.",
      });
      return;
    }

    if (mode === "mint" && parsedAmount > nativeBalance) {
      setStatus({
        kind: "error",
        message: `보유한 ${targetMeta.symbol} 잔액이 부족합니다.`,
      });
      return;
    }

    if (mode === "redeem" && parsedAmount > musdBalance) {
      setStatus({
        kind: "error",
        message: "보유한 MUSD 잔액이 부족합니다.",
      });
      return;
    }

    try {
      setBusyLabel(
        mode === "mint"
          ? `${amountInput} MUSD 발행(Mint) 서명 대기 중...`
          : `${amountInput} MUSD 상환(Redeem) 서명 대기 중...`
      );
      setStatus(null);

      const walletClient = createWalletClient({
        account,
        chain: buildViemChain(targetChainId),
        transport: custom(window.ethereum),
      });

      const txHash =
        mode === "mint"
          ? await walletClient.writeContract({
              address: contractAddress,
              abi: MEME_USD_ABI,
              functionName: "mint",
              value: parsedAmount,
            })
          : await walletClient.writeContract({
              address: contractAddress,
              abi: MEME_USD_ABI,
              functionName: "withdraw",
              args: [parsedAmount],
            });

      setBusyLabel("트랜잭션 블록 확인 중...");
      await readClient.waitForTransactionReceipt({ hash: txHash });
      await refreshOnchainData();

      setStatus({
        kind: "success",
        message:
          mode === "mint"
            ? `${formatDisplayAmount(parsedAmount)} ${targetMeta.symbol} 예치 완료 → ${formatDisplayAmount(parsedAmount)} MUSD가 발행되었습니다!`
            : `${formatDisplayAmount(parsedAmount)} MUSD 소각 완료 → ${formatDisplayAmount(parsedAmount)} ${targetMeta.symbol}가 지갑으로 반환되었습니다!`,
        txHash,
      });
    } catch (err) {
      setStatus({
        kind: "error",
        message:
          err instanceof Error ? err.message : "트랜잭션 실행 중 오류가 발생했습니다.",
      });
    } finally {
      setBusyLabel(null);
    }
  };

  const addTokenToWallet = async () => {
    if (!window.ethereum) return;
    try {
      if (walletChainId !== targetChainId) {
        const switched = await switchToPopcateum();
        if (!switched) return;
      }
      await window.ethereum.request({
        method: "wallet_watchAsset",
        params: {
          type: "ERC20",
          options: {
            address: contractAddress,
            symbol: "MUSD",
            decimals: 18,
            image: new URL(assetUrl("musd-seal.png"), window.location.href).href,
          },
        },
      });
    } catch {
      // user dismissed
    }
  };

  const copyContractAddress = async () => {
    try {
      await navigator.clipboard.writeText(contractAddress);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const applyMaxAmount = () => {
    if (mode === "mint") {
      const gasBuffer = parseEther("0.005");
      const usable = nativeBalance > gasBuffer ? nativeBalance - gasBuffer : 0n;
      setAmountInput(usable > 0n ? formatEther(usable) : "0");
    } else {
      setAmountInput(musdBalance > 0n ? formatEther(musdBalance) : "0");
    }
  };

  const inputSymbol = mode === "mint" ? targetMeta.symbol : "MUSD";
  const outputSymbol = mode === "mint" ? "MUSD" : targetMeta.symbol;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img
            src={assetUrl("memeusd-icon.png")}
            alt="MemeUSD Popcat"
            className="brand-avatar"
          />
          <div>
            <div className="brand-title">MemeUSD</div>
            <div className="brand-sub">1 : 1 Native-Backed Popcat Dollar · MUSD</div>
          </div>
        </div>

        <div className="topbar-actions">
          <div className="network-pill">
            <span className={`dot ${isWrongNetwork ? "warn" : ""}`} />
            <span>
              {account ? walletChainMeta.name : `${targetMeta.name} (1213)`}
            </span>
          </div>

          {isWrongNetwork && (
            <button
              type="button"
              className="network-pill switchable"
              onClick={() => void switchToPopcateum()}
              disabled={Boolean(busyLabel)}
            >
              Popcateum 전환
            </button>
          )}

          <button
            type="button"
            className={`wallet-btn ${account ? "connected mono" : ""}`}
            onClick={() => void connectWallet()}
            disabled={Boolean(busyLabel)}
          >
            {account ? shortenAddress(account) : "지갑 연결"}
          </button>
        </div>
      </header>

      <main className="main-grid">
        {/* Left Column: Cartoon Popcat $1 Banknote & Live Reserve Stats */}
        <section className="showcase-col">
          <div className="headline-group">
            <h1>
              1 {targetMeta.symbol} 예치하면,
              <br />
              <span className="headline-accent">1 MemeUSD</span> 즉시 발행.
            </h1>
            <p>
              누구나 제한 없이 네이티브 토큰(<strong>{targetMeta.symbol}</strong>)을 1:1
              비율로 예치해 <strong>MemeUSD (MUSD)</strong>를 발행하고, 언제든 MUSD를
              소각해 예치된 네이티브 토큰을 그대로 돌려받을 수 있는 OpenZeppelin 기반
              ERC-20 토큰입니다.
            </p>
          </div>

          <div className="bill-stage">
            <img
              src={assetUrl("memeusd-bill.png")}
              alt="MemeUSD 1 Dollar Popcat Cartoon Bill"
              className="bill-image"
            />
          </div>

          <div className="spec-chips">
            <span className="spec-chip">
              Name <strong>MemeUSD</strong>
            </span>
            <span className="spec-chip">
              Ticker <strong>MUSD</strong>
            </span>
            <span className="spec-chip">
              Decimals <strong>18</strong>
            </span>
            <span className="spec-chip">
              Max Supply <strong>무제한 (Unlimited)</strong>
            </span>
            <span className="spec-chip">
              Ratio <strong>1 {targetMeta.symbol} = 1 MUSD</strong>
            </span>
          </div>

          <div className="stats-grid">
            <div className="stat-card">
              <div className="stat-label">내 MUSD 잔액</div>
              <div className="stat-value mono">
                {account ? formatDisplayAmount(musdBalance) : "—"}
                <span className="stat-unit">MUSD</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">내 {targetMeta.symbol} 잔액</div>
              <div className="stat-value mono">
                {account ? formatDisplayAmount(nativeBalance) : "—"}
                <span className="stat-unit">{targetMeta.symbol}</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">총 발행량 (Total Supply)</div>
              <div className="stat-value mono">
                {onchainReady ? formatDisplayAmount(totalSupply) : "—"}
                <span className="stat-unit">MUSD</span>
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">컨트랙트 예치 준비금 (1:1 Reserve)</div>
              <div className="stat-value mono">
                {onchainReady ? formatDisplayAmount(totalBacking) : "—"}
                <span className="stat-unit">{targetMeta.symbol}</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right Column: Mint & Redeem Banknote Terminal */}
        <section className="mint-card">
          <div className="mint-card-inner">
            <div className="mode-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === "mint"}
                className={`mode-tab ${mode === "mint" ? "active" : ""}`}
                onClick={() => {
                  setMode("mint");
                  setStatus(null);
                }}
              >
                발행하기 (Mint MUSD)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "redeem"}
                className={`mode-tab ${mode === "redeem" ? "active" : ""}`}
                onClick={() => {
                  setMode("redeem");
                  setStatus(null);
                }}
              >
                상환하기 (Burn → {targetMeta.symbol})
              </button>
            </div>

            {isWrongNetwork && (
              <div className="deploy-callout">
                <p>
                  현재 지갑이 <strong>{walletChainMeta.name}</strong> 네트워크에 연결되어
                  있습니다. MemeUSD 발행 및 상환을 위해{" "}
                  <strong>Popcateum (Chain ID: 1213)</strong> 네트워크로 전환해 주세요.
                </p>
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => void switchToPopcateum()}
                  disabled={Boolean(busyLabel)}
                >
                  Popcateum 네트워크로 1-Click 전환
                </button>
              </div>
            )}

            <div className="field-box">
              <div className="field-header">
                <span>
                  {mode === "mint"
                    ? `예치할 ${targetMeta.symbol} 수량`
                    : "소각할 MUSD 수량"}
                </span>
                <span className="mono">
                  잔액:{" "}
                  {account
                    ? formatDisplayAmount(
                        mode === "mint" ? nativeBalance : musdBalance
                      )
                    : "0"}{" "}
                  {inputSymbol}
                </span>
              </div>

              <div className="field-row">
                <input
                  type="text"
                  inputMode="decimal"
                  className="amount-input mono"
                  placeholder="0.0"
                  value={amountInput}
                  onChange={(e) => {
                    const next = e.target.value.replace(/[^0-9.]/g, "");
                    if ((next.match(/\./g) ?? []).length <= 1) {
                      setAmountInput(next);
                    }
                  }}
                />
                <span className="token-badge">
                  {inputSymbol === "MUSD" && (
                    <img src={assetUrl("musd-seal.png")} alt="MUSD" />
                  )}
                  {inputSymbol}
                </span>
              </div>

              <div className="preset-row">
                {["1", "10", "100", "1000"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="preset-btn mono"
                    onClick={() => setAmountInput(preset)}
                  >
                    {preset}
                  </button>
                ))}
                <button
                  type="button"
                  className="preset-btn"
                  onClick={applyMaxAmount}
                  disabled={!account}
                >
                  MAX
                </button>
              </div>
            </div>

            <div className="rate-divider">
              <span className="rate-pill mono">
                고정 비율 · 1 {targetMeta.symbol} = 1 MUSD
              </span>
            </div>

            <div className="receive-box">
              <div className="field-header">
                <span>
                  {mode === "mint"
                    ? "발행 받을 MemeUSD"
                    : `돌려받을 ${targetMeta.symbol}`}
                </span>
                <span>수수료 0% (가스비 별도)</span>
              </div>
              <div className="field-row" style={{ justifyContent: "space-between" }}>
                <span className="receive-value mono">
                  {parsedAmount ? formatDisplayAmount(parsedAmount, 6) : "0"}
                </span>
                <span className="token-badge">
                  {outputSymbol === "MUSD" && (
                    <img src={assetUrl("musd-seal.png")} alt="MUSD" />
                  )}
                  {outputSymbol}
                </span>
              </div>
            </div>

            {!account ? (
              <button
                type="button"
                className="primary-btn"
                onClick={() => void connectWallet()}
                disabled={Boolean(busyLabel)}
              >
                지갑 연결하고 시작하기
              </button>
            ) : isWrongNetwork ? (
              <button
                type="button"
                className="primary-btn"
                onClick={() => void switchToPopcateum()}
                disabled={Boolean(busyLabel)}
              >
                {busyLabel || "Popcateum 네트워크로 전환하기"}
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn"
                onClick={() => void handleSubmit()}
                disabled={Boolean(busyLabel) || !parsedAmount}
              >
                {busyLabel
                  ? busyLabel
                  : mode === "mint"
                    ? `${parsedAmount ? formatDisplayAmount(parsedAmount) : "0"} MUSD 발행하기 (Mint)`
                    : `${parsedAmount ? formatDisplayAmount(parsedAmount) : "0"} ${targetMeta.symbol} 상환받기 (Redeem)`}
              </button>
            )}

            {status && (
              <div className={`status-banner ${status.kind}`}>
                <div>{status.message}</div>
                {status.txHash && targetMeta.explorerUrl && (
                  <div style={{ marginTop: 4 }}>
                    <a
                      href={`${targetMeta.explorerUrl}/tx/${status.txHash}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      PopcatScan에서 트랜잭션 보기 ↗
                    </a>
                  </div>
                )}
              </div>
            )}

            <div className="contract-panel">
              <div className="contract-header">
                <span>
                  MUSD 컨트랙트:{" "}
                  <strong className="mono" title={contractAddress}>
                    {shortenAddress(contractAddress)}
                  </strong>
                </span>
                <div className="contract-actions">
                  <button
                    type="button"
                    className="link-btn"
                    onClick={() => void copyContractAddress()}
                  >
                    {copied ? "복사됨!" : "주소 복사"}
                  </button>
                  {account && (
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => void addTokenToWallet()}
                    >
                      + 지갑에 MUSD 추가
                    </button>
                  )}
                  {targetMeta.explorerUrl && (
                    <a
                      className="link-btn"
                      href={`${targetMeta.explorerUrl}/address/${contractAddress}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      PopcatScan ↗
                    </a>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}
