"use client"

import { useAccount, useConnect, useDisconnect, useBalance, useChainId, useSwitchChain } from "wagmi"
import { useAmmora, useAmmoraRead } from "@/lib/ammora"
import { safeJsonStringify } from "@/lib/bigint-safe"
import { useState, useEffect } from "react"
import Link from "next/link"
import { parseEther, formatEther } from "viem"

export default function Home() {
  const { address, isConnected, isConnecting } = useAccount()
  const { connect, connectors } = useConnect()
  const { disconnect } = useDisconnect()
  const chainId = useChainId()
  const { switchChain, isPending: isSwitchingChain } = useSwitchChain()
  const [chainNotice, setChainNotice] = useState<string | null>(null)
  const { data: balance } = useBalance({ address })
  const {
    isLoading,
    error,
    success,
    clearMessages,
    launchToken,
    swapOnCurve,
    getConfig,
    publicClient,
  } = useAmmora()
  const { config: ammoraConfig, loading: configLoading, fetchConfig } = useAmmoraRead()

  // Only render wallet/window-dependent UI after the client has mounted, so
  // the server HTML and the first client render stay identical (no React
  // hydration error #418).
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  const [launchForm, setLaunchForm] = useState({
    name: "My Token",
    symbol: "MTK",
    metadataURI: "ipfs://QmMetadata...",
    creatorMetadataURI: "",
    tokenDecimals: 9,
    configId: 6,
  })

  const [swapForm, setSwapForm] = useState({
    curveAddress: "",
    isBuy: true,
    amountIn: "0.001",
    slippageBps: 100,
  })

  useEffect(() => {
    fetchConfig()
  }, [fetchConfig])

  // Connect, then force the wallet onto GIWA Sepolia (91342). wagmi only
  // builds a wallet client for chains present in the config — connecting
  // while the wallet (e.g. Rabby) sits on another chain leaves
  // useWalletClient() empty, so every launch/swap fails with
  // "Wallet not connected" even though the UI shows connected.
  const handleConnect = async (connector: any) => {
    setChainNotice(null)
    try {
      await connect({ connector })
    } catch (err) {
      console.error("Connect failed:", err)
    }
    // The closure's chainId is stale right after connect resolves, so
    // ask the connector for the chain the wallet actually landed on.
    let actual: number | undefined
    try {
      actual = await (connector as any).getChainId?.()
    } catch {
      // ignore — fall back to attempting the switch
    }
    if (actual !== 91342) {
      try {
        await switchChain({ chainId: 91342 })
      } catch (err) {
        console.error("Chain switch failed:", err)
        setChainNotice(
          "Wallet connected but not on GIWA Sepolia. Add the chain in your wallet (chainId 91342, RPC https://sepolia-rpc.giwa.io, symbol ETH) or use the switch button, then retry.",
        )
      }
    }
  }

  const handleLaunch = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const result = await launchToken({
        name: launchForm.name,
        symbol: launchForm.symbol,
        metadataURI: launchForm.metadataURI,
        creatorMetadataURI: launchForm.creatorMetadataURI || undefined,
        tokenDecimals: launchForm.tokenDecimals,
        configId: BigInt(launchForm.configId),
      })

      // Auto-fill swap form with launched curve address
      if (result.curveAddress) {
        setSwapForm({...swapForm, curveAddress: result.curveAddress})
      }
    } catch (err) {
      console.error("Launch failed:", err)
    }
  }

  const handleSwap = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const amountIn = BigInt(Math.floor(parseFloat(swapForm.amountIn) * 1e18))
      await swapOnCurve({
        curveAddress: swapForm.curveAddress,
        isBuy: swapForm.isBuy,
        amountIn,
        slippageBps: swapForm.slippageBps,
      })
    } catch (err) {
      console.error("Swap failed:", err)
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-gray-900 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto">
        <header className="mb-12 text-center">
          <h1 className="text-4xl font-bold text-gray-900 dark:text-white mb-4">
            Ammora Launchpad Builder
          </h1>
          <p className="text-xl text-gray-600 dark:text-gray-300">
            Launch tokens and swap on GIWA Sepolia using Ammora SDK
          </p>
        </header>

        {/* Wallet Connection */}
        <section className="mb-8 p-6 bg-white dark:bg-gray-800 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Wallet Connection</h2>
          <div className="flex flex-wrap gap-4 items-center">
            {!mounted ? (
              <span className="text-gray-600 dark:text-gray-400">Waiting for wallet&hellip;</span>
            ) : isConnected ? (
              <>
                <span className="text-green-600 dark:text-green-400 font-mono text-sm">
                  Connected: {address?.slice(0, 6)}...{address?.slice(-4)}
                </span>
                {chainId === 91342 ? (
                  <span className="text-gray-600 dark:text-gray-400 text-sm">
                    Chain: GIWA Sepolia
                  </span>
                ) : (
                  <button
                    onClick={() =>
                      switchChain({ chainId: 91342 }).catch((e) => {
                        console.error("Chain switch failed:", e)
                        setChainNotice(
                          "Chain switch failed — make sure GIWA Sepolia (91342, RPC https://sepolia-rpc.giwa.io) is added to your wallet.",
                        )
                      })
                    }
                    disabled={isSwitchingChain}
                    className="px-3 py-1 bg-yellow-600 text-white rounded hover:bg-yellow-700 transition text-sm disabled:opacity-50"
                  >
                    {isSwitchingChain ? "Switching…" : `Wrong chain (${chainId}) — switch to GIWA Sepolia`}
                  </button>
                )}
                {balance && (
                  <span className="text-gray-600 dark:text-gray-400 text-sm">
                    Balance: {parseFloat(formatEther(balance.value)).toFixed(4)} ETH
                  </span>
                )}
                <button
                  onClick={() => disconnect()}
                  className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 transition"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <>
                <span className="text-gray-600 dark:text-gray-400">Not connected</span>
                {connectors.map((connector) => (
                  <button
                    key={connector.id}
                    onClick={() => handleConnect(connector)}
                    disabled={isConnecting}
                    className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 transition disabled:opacity-50"
                  >
                    {isConnecting ? "Connecting..." : `Connect ${connector.name}`}
                  </button>
                ))}
              </>
            )}
          </div>
        </section>

        {chainNotice && (
          <div className="mb-6 p-4 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-500/40 text-yellow-700 dark:text-yellow-300 text-sm flex justify-between items-center">
            <span>{chainNotice}</span>
            <button
              onClick={() => setChainNotice(null)}
              className="ml-3 hover:underline text-xs shrink-0"
            >
              dismiss
            </button>
          </div>
        )}

        {/* Messages */}
        {(error || success) && (
          <div className="mb-6 p-4 rounded-lg" style={{ 
            backgroundColor: error ? "rgba(239, 68, 68, 0.1)" : "rgba(34, 197, 94, 0.1)",
            borderColor: error ? "rgba(239, 68, 68, 0.3)" : "rgba(34, 197, 94, 0.3)",
            borderWidth: "1px",
            borderStyle: "solid",
          }}>
            <div className="flex justify-between items-center">
              <span style={{ color: error ? "#ef4444" : "#22c55e" }}>
                {error || success}
              </span>
              <button onClick={clearMessages} className="text-gray-500 hover:text-gray-700">×</button>
            </div>
          </div>
        )}

        {/* Ammora Config */}
        <section className="mb-8 p-6 bg-white dark:bg-gray-800 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Ammora V4 Config (ID: 6)</h2>
          <button
            onClick={() => fetchConfig(6n)}
            disabled={configLoading}
            className="px-4 py-2 bg-gray-200 dark:bg-gray-700 rounded hover:bg-gray-300 dark:hover:bg-gray-600 transition"
          >
            {configLoading ? "Loading..." : "Refresh Config"}
          </button>
          {ammoraConfig && (
            <pre className="mt-4 p-4 bg-gray-100 dark:bg-gray-900 rounded text-sm overflow-x-auto">
              {safeJsonStringify(ammoraConfig, 2)}
            </pre>
          )}
        </section>

        {/* Launch Token */}
        <section className="mb-8 p-6 bg-white dark:bg-gray-800 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Launch New Token</h2>
          <form onSubmit={handleLaunch} className="space-y-4 max-w-md">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Token Name
              </label>
              <input
                type="text"
                value={launchForm.name}
                onChange={(e) => setLaunchForm({...launchForm, name: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="My Token"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Symbol
              </label>
              <input
                type="text"
                value={launchForm.symbol}
                onChange={(e) => setLaunchForm({...launchForm, symbol: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="MTK"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Metadata URI (IPFS)
              </label>
              <input
                type="text"
                value={launchForm.metadataURI}
                onChange={(e) => setLaunchForm({...launchForm, metadataURI: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="ipfs://QmMetadata..."
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Creator Metadata URI (IPFS, optional)
              </label>
              <input
                type="text"
                value={launchForm.creatorMetadataURI}
                onChange={(e) => setLaunchForm({...launchForm, creatorMetadataURI: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="ipfs://QmCreator..."
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Token Decimals (max 9)
              </label>
              <input
                type="number"
                min="0"
                max="9"
                value={launchForm.tokenDecimals}
                onChange={(e) => {
                  const val = parseInt(e.target.value);
                  setLaunchForm({...launchForm, tokenDecimals: isNaN(val) || val > 9 ? 9 : val})
                }}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="9"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Config ID
              </label>
              <input
                type="number"
                value={launchForm.configId}
                onChange={(e) => setLaunchForm({...launchForm, configId: parseInt(e.target.value)})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || !isConnected}
              className="w-full px-4 py-2 bg-purple-600 text-white rounded hover:bg-purple-700 transition disabled:opacity-50"
            >
              {isLoading ? "Launching..." : "Launch Token"}
            </button>
          </form>
        </section>

        {/* Swap on Curve */}
        <section className="mb-8 p-6 bg-white dark:bg-gray-800 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Swap on Curve (ALC Segmented V4)</h2>
          <form onSubmit={handleSwap} className="space-y-4 max-w-md">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Curve Address
              </label>
              <input
                type="text"
                value={swapForm.curveAddress}
                onChange={(e) => setSwapForm({...swapForm, curveAddress: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="0x..."
              />
            </div>
            <div className="flex gap-4">
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={swapForm.isBuy}
                  onChange={() => setSwapForm({...swapForm, isBuy: true})}
                  className="text-purple-600"
                />
                Buy
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={!swapForm.isBuy}
                  onChange={() => setSwapForm({...swapForm, isBuy: false})}
                  className="text-purple-600"
                />
                Sell
              </label>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Amount In (ETH for Buy / tokens for Sell)
              </label>
              <input
                type="number"
                step="0.0001"
                value={swapForm.amountIn}
                onChange={(e) => setSwapForm({...swapForm, amountIn: e.target.value})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="0.001"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                Slippage (bps)
              </label>
              <input
                type="number"
                value={swapForm.slippageBps}
                onChange={(e) => setSwapForm({...swapForm, slippageBps: parseInt(e.target.value)})}
                className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                placeholder="100"
              />
            </div>
            <button
              type="submit"
              disabled={isLoading || !isConnected || !swapForm.curveAddress}
              className="w-full px-4 py-2 bg-green-600 text-white rounded hover:bg-green-700 transition disabled:opacity-50"
            >
              {isLoading ? "Swapping..." : swapForm.isBuy ? "Buy Tokens" : "Sell Tokens"}
            </button>
          </form>
        </section>

        {/* Documentation Links */}
        <section className="p-6 bg-white dark:bg-gray-800 rounded-lg shadow">
          <h2 className="text-xl font-semibold mb-4">Resources</h2>
          <div className="space-y-2">
            <Link 
              href="https://docs.ammora.org/#launchpad-builder" 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline"
            >
              Ammora Launchpad Builder Docs
            </Link>
            <Link 
              href="https://github.com/ammora-protocol" 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline"
            >
              Ammora Protocol GitHub
            </Link>
            <Link 
              href="https://sepolia-explorer.giwa.io" 
              target="_blank" 
              rel="noopener noreferrer"
              className="text-blue-600 hover:underline"
            >
              GIWA Sepolia Explorer
            </Link>
          </div>
        </section>
      </div>
    </main>
  )
}