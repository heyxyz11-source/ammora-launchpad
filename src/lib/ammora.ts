"use client"

import { createPublicClient, http, defineChain, formatEther, parseEther, type Address, type Hex, decodeEventLog } from "viem"
import { bigIntToString } from "@/lib/bigint-safe"
import { 
  buildCreateAmmoraV4Launch,
  getAmmoraV4ConfigAtBlock,
  type AmmoraV4RegisteredLaunch,
} from "@ammora-protocol/sdk"
import { useAccount, useWalletClient } from "wagmi"
import { useState, useCallback } from "react"

// GIWA Sepolia Testnet (Chain ID: 91342)
export const giwaSepolia = defineChain({
  id: 91342,
  name: "GIWA Sepolia",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://sepolia-rpc.giwa.io"] },
    public: { http: ["https://sepolia-rpc.giwa.io"] },
  },
  blockExplorers: {
    default: { name: "GIWA Explorer", url: "https://sepolia-explorer.giwa.io" },
  },
  testnet: true,
})

// Contract addresses from Ammora SDK (giwaSepoliaPermissionless deployment)
export const AMMORA_ADDRESSES = {
  registry: "0xd7e454ff6232158162b9a2fc498dda2c8d76abf9" as Address,
  launchFactory: "0x1a30507113c5f3bc1b0d740b69548b499ebf83cf" as Address,
  configRegistry: "0xd7e454ff6232158162b9a2fc498dda2c8d76abf9" as Address,
  graduationAdapter: "0xf7880b7430a7a3b41329f9b716c766fd3ff6fee3" as Address,
  feePolicy: "0xffab5d41c63fa83aa01b33059c325a7137adf9a0" as Address,
  tokenImplementation: "0x076b0e8338454f4d8b5a7ce03522c8aa6757cd86" as Address,
  curveImplementation: "0x1476aa81d21a475274436806b4cea8fe476e1363" as Address,
}

// Default Config ID for GIWA (ID 6 verified as enabled on correct registry)
export const DEFAULT_CONFIG_ID = 6n

// Pool creation fee (in wei) - contract returns 0 for this curve on GIWA Sepolia
export const POOL_CREATION_FEE = 0n

// ALC Segmented bonding curve ABI — V4 (the curve type deployed by
// ALCSegmentedFactoryV4 at launch). Verified on-chain against the GIWA
// Sepolia curve implementation: swap entry point is swapExactInput,
// nonpayable, settling in the ERC-20 quote token (WETH on GIWA Sepolia):
//   baseForQuote = false -> spend quote (WETH) for base  (BUY)
//   baseForQuote = true  -> spend base for quote (WETH)  (SELL)
const SEGMENTED_CURVE_V4_ABI = [
  {
    type: "function",
    name: "swapExactInput",
    inputs: [
      { name: "includedAmountIn", type: "uint256" },
      { name: "minimumAmountOut", type: "uint256" },
      { name: "baseForQuote", type: "bool" },
      { name: "allowPartialFill", type: "bool" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [
      {
        name: "result",
        type: "tuple",
        components: [
          { name: "amountIn", type: "uint256" },
          { name: "amountOut", type: "uint256" },
          { name: "amountLeft", type: "uint256" },
          { name: "nextSqrtPrice", type: "uint128" },
        ],
      },
    ],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "baseToken",
    inputs: [],
    outputs: [{ type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "quoteToken",
    inputs: [],
    outputs: [{ type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "status",
    inputs: [],
    outputs: [{ type: "uint8" }],
    stateMutability: "view",
  },
];

// Minimal ERC-20 surface (approve/allowance) — same shape on WETH and the
// launch base token.
const ERC20_ABI = [
  {
    type: "function",
    name: "approve",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "allowance",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
    stateMutability: "view",
  },
];

// WETH9-style wrapped-native ABI. GIWA Sepolia WETH address comes from the
// SDK giwaSepoliaPermissionless deployment (wrappedNative).
export const GIWA_WETH = "0x4200000000000000000000000000000000000006" as Address
const WETH_ABI = [
  ...ERC20_ABI,
  {
    type: "function",
    name: "deposit",
    inputs: [],
    outputs: [],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "withdraw",
    inputs: [{ name: "wad", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
];

// createLaunchWithTokenConfig ABI (on ALCSegmentedFactoryV4)
const CREATE_LAUNCH_ABI = [
  {
    type: "function",
    name: "createLaunchWithTokenConfig",
    inputs: [
      { name: "name", type: "string" },
      { name: "symbol", type: "string" },
      { name: "metadataURI", type: "string" },
      { name: "creatorMetadataURI_", type: "string" },
      { name: "configId", type: "uint256" },
      { name: "tokenDecimals", type: "uint8" },
    ],
    outputs: [{ name: "token", type: "address" }, { name: "curve", type: "address" }],
    stateMutability: "payable",
  },
];

// LaunchCreated event ABI (for parsing receipt logs)
const LAUNCH_CREATED_EVENT_ABI = [
  {
    type: "event",
    name: "LaunchCreated",
    inputs: [
      { indexed: true, name: "token", type: "address" },
      { indexed: true, name: "curve", type: "address" },
      { indexed: true, name: "creator", type: "address" },
      { indexed: false, name: "configId", type: "uint256" },
      { indexed: false, name: "configHash", type: "bytes32" },
      { indexed: false, name: "protocolVersion", type: "uint16" },
      { indexed: false, name: "metadataURI", type: "string" },
    ],
  },
];

// Public client for reads
export const publicClient = createPublicClient({
  chain: giwaSepolia,
  transport: http("https://sepolia-rpc.giwa.io"),
})

export interface LaunchTokenParams {
  name: string
  symbol: string
  metadataURI: string
  creatorMetadataURI?: string
  tokenDecimals?: number
  configId?: bigint
}

export interface SwapParams {
  curveAddress: string
  isBuy: boolean
  amountIn: bigint
  slippageBps: number
}

export function useAmmora() {
  const { address } = useAccount()
  const { data: walletClient } = useWalletClient()
  const [isLoading, setIsLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)

  // Launch a new token using Ammora V4 launch
  const launchToken = useCallback(async (params: LaunchTokenParams) => {
    setIsLoading(true)
    setError(null)
    setSuccess(null)

    if (!walletClient)
      throw new Error(
        address
          ? "Wallet is connected but not on GIWA Sepolia (91342) — use the 'switch to GIWA Sepolia' button in the Wallet Connection section, then retry."
          : "Wallet not connected",
      )

    try {
      const configId = params.configId || DEFAULT_CONFIG_ID

      // Build the launch parameters (Omit<AmmoraV4RegisteredLaunch, "callback" | "callbackData">)
      const launchParams = {
        name: params.name,
        symbol: params.symbol,
        metadataURI: params.metadataURI,
        creatorMetadataURI: params.creatorMetadataURI || "",
        tokenDecimals: params.tokenDecimals || 9,
      } as Omit<AmmoraV4RegisteredLaunch, "callback" | "callbackData">

      // Use buildCreateAmmoraV4Launch to get the pool creation fee (value)
      const plan = buildCreateAmmoraV4Launch(launchParams, configId, POOL_CREATION_FEE)

      // Send transaction to createLaunchWithTokenConfig on ALCSegmentedFactoryV4
      const hash = await walletClient.writeContract({
        address: AMMORA_ADDRESSES.launchFactory,
        abi: CREATE_LAUNCH_ABI,
        functionName: "createLaunchWithTokenConfig",
        args: [
          params.name,
          params.symbol,
          params.metadataURI,
          params.creatorMetadataURI || "",
          configId,
          BigInt(params.tokenDecimals || 9),
        ],
        value: plan.value,
      } as any)

      // Wait for receipt and parse LaunchCreated event for curve address
      const receipt = await publicClient.waitForTransactionReceipt({ hash })

      let tokenAddress: Address | null = null
      let curveAddress: Address | null = null

      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({
            abi: LAUNCH_CREATED_EVENT_ABI,
            data: log.data as Hex,
            topics: log.topics as Hex[],
          })
          if (decoded.eventName === "LaunchCreated") {
            tokenAddress = decoded.args.token as Address
            curveAddress = decoded.args.curve as Address
            break
          }
        } catch {
          // Not a LaunchCreated event, skip
        }
      }

      setSuccess(`Token launch submitted! Tx: ${hash}`)
      return { hash, plan, tokenAddress, curveAddress }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Launch failed"
      setError(msg)
      throw err
    } finally {
      setIsLoading(false)
    }
  }, [address, walletClient])

  // Swap on the ALC segmented V4 bonding curve. Flow (verified on-chain,
  // GIWA Sepolia, Dec 2026):
  //   BUY  = [approve WETH if needed] -> WETH.deposit() with explicit
  //          msg.value = amountIn (native ETH is never sent as 0) ->
  //          quote via simulated swapExactInput(minOut=0) -> swap with the
  //          quoted minOut (baseForQuote=false).
  //   SELL = [approve base token if needed] -> quote -> swapExactInput(
  //          baseIn, minOut, baseForQuote=true, ...); proceeds arrive as WETH.
  // Quoting is mandatory: the curve settles each side in its own decimal
  // scale (base 9 dec vs WETH 18 dec) and at its own price, so a minOut
  // derived from the input amount reverts (e.g. 9e14 vs ~5e5 actual output).
  const quoteSwap = useCallback(
    async (opts: { curve: Address; amountIn: bigint; baseForQuote: boolean; deadline: bigint }) => {
      const sim = await publicClient.simulateContract({
        address: opts.curve,
        abi: SEGMENTED_CURVE_V4_ABI,
        functionName: "swapExactInput",
        args: [opts.amountIn, 0n, opts.baseForQuote, !opts.baseForQuote, address!, opts.deadline],
        account: address!,
      })
      const result = sim.result as unknown
      const amountOut = Array.isArray(result)
        ? BigInt((result as [bigint, bigint, bigint, bigint])[1])
        : BigInt((result as { amountOut: bigint }).amountOut)
      if (amountOut <= 0n) throw new Error("Curve quote returned 0 — increase the amount.")
      return amountOut
    },
    [publicClient, address],
  )

  const swapOnCurve = useCallback(async (params: SwapParams) => {
    setIsLoading(true)
    setError(null)
    setSuccess(null)

    const hashes: Hex[] = []
    try {
      if (!walletClient)
        throw new Error(
          address
            ? "Wallet is connected but not on GIWA Sepolia (91342) — use the 'switch to GIWA Sepolia' button in the Wallet Connection section, then retry."
            : "Wallet not connected",
        )
      if (!address) throw new Error("Wallet address missing")

      // Slippage tolerance in bps, clamped to a sane 1..10000 range so the
      // BigInt math below can never go negative or overflow the scale.
      const slippageBps = BigInt(Math.min(Math.max(Math.round(params.slippageBps), 1), 10000))
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800) // 30 minutes

      if (params.isBuy) {
        // 1) Ensure the curve may pull the WETH we deposit next.
        const allowance = await publicClient.readContract({
          address: GIWA_WETH,
          abi: WETH_ABI,
          functionName: "allowance",
          args: [address, params.curveAddress as Address],
        })
        if (allowance < params.amountIn) {
          const h = await walletClient.writeContract({
            address: GIWA_WETH,
            abi: WETH_ABI,
            functionName: "approve",
            args: [params.curveAddress as Address, params.amountIn],
          })
          hashes.push(h)
          await publicClient.waitForTransactionReceipt({ hash: h })
        }

        // 2) Wrap native ETH -> WETH. This call carries the ETH value
        //    explicitly (msg.value = amountIn), so a buy is never sent
        //    with 0 ETH.
        const wrapHash = await walletClient.writeContract({
          address: GIWA_WETH,
          abi: WETH_ABI,
          functionName: "deposit",
          value: params.amountIn,
        })
        hashes.push(wrapHash)
        await publicClient.waitForTransactionReceipt({ hash: wrapHash })

        // 3) Quote the curve now that the WETH is in the balance, then
        //    spend WETH (quote) for the launch token (base) with a
        //    slippage-protected minimum output in base-token units.
        const quotedOut = await quoteSwap({
          curve: params.curveAddress as Address,
          amountIn: params.amountIn,
          baseForQuote: false,
          deadline,
        })
        const minOut = (quotedOut * (10000n - slippageBps)) / 10000n
        const hash = await walletClient.writeContract({
          address: params.curveAddress as Address,
          abi: SEGMENTED_CURVE_V4_ABI,
          functionName: "swapExactInput",
          args: [params.amountIn, minOut, false, true, address, deadline],
        })
        hashes.push(hash)

        setSuccess(`Buy swap submitted! MinOut: ${minOut} | Wrap: ${wrapHash} | Swap: ${hash}`)
        return { hashes }
      } else {
        // 1) Ensure the curve may pull the base tokens being sold.
        const baseToken = await publicClient.readContract({
          address: params.curveAddress as Address,
          abi: SEGMENTED_CURVE_V4_ABI,
          functionName: "baseToken",
        })
        const allowance = await publicClient.readContract({
          address: baseToken,
          abi: WETH_ABI,
          functionName: "allowance",
          args: [address, params.curveAddress as Address],
        })
        if (allowance < params.amountIn) {
          const h = await walletClient.writeContract({
            address: baseToken,
            abi: WETH_ABI,
            functionName: "approve",
            args: [params.curveAddress as Address, params.amountIn],
          })
          hashes.push(h)
          await publicClient.waitForTransactionReceipt({ hash: h })
        }

        // 2) Quote, then sell base for WETH (quote). Proceeds arrive as WETH.
        const quotedOut = await quoteSwap({
          curve: params.curveAddress as Address,
          amountIn: params.amountIn,
          baseForQuote: true,
          deadline,
        })
        const minOut = (quotedOut * (10000n - slippageBps)) / 10000n
        const hash = await walletClient.writeContract({
          address: params.curveAddress as Address,
          abi: SEGMENTED_CURVE_V4_ABI,
          functionName: "swapExactInput",
          args: [params.amountIn, minOut, true, false, address, deadline],
        })
        hashes.push(hash)

        setSuccess(
          `Sell swap submitted (min out ≈ ${(Number(minOut) / 1e18).toFixed(6)} WETH). Swap: ${hash} | Proceeds: WETH ${GIWA_WETH}`,
        )
        return { hashes }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Swap failed"
      setError(msg)
      throw err
    } finally {
      setIsLoading(false)
    }
  }, [address, walletClient, publicClient, quoteSwap])

  // Get config info
  const getConfig = useCallback(async (configId?: bigint) => {
    try {
      return await getAmmoraV4ConfigAtBlock(
        publicClient,
        AMMORA_ADDRESSES.registry,
        configId || DEFAULT_CONFIG_ID,
        BigInt((await publicClient.getBlockNumber()) - 1n),
      )
    } catch (err) {
      console.error("Get config failed:", err)
      return null
    }
  }, [])

  return {
    isLoading,
    error,
    success,
    clearMessages: () => { setError(null); setSuccess(null) },
    launchToken,
    swapOnCurve,
    getConfig,
    address,
    publicClient,
  }
}

export function useAmmoraRead() {
  const [config, setConfig] = useState<any>(null)
  const [loading, setLoading] = useState(false)

  const fetchConfig = useCallback(async (configId: bigint = DEFAULT_CONFIG_ID) => {
    setLoading(true)
    try {
      const result = await getAmmoraV4ConfigAtBlock(
        publicClient,
        AMMORA_ADDRESSES.registry,
        configId,
        BigInt((await publicClient.getBlockNumber()) - 1n),
      )
      // Normalize any bigint to a string so React state stays JSON-safe.
      setConfig(bigIntToString(result))
      return result
    } catch (err) {
      console.error("Fetch config failed:", err)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  return { config, loading, fetchConfig }
}