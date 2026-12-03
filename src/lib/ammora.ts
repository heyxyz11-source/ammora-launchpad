"use client"

import { createPublicClient, createWalletClient, custom, http, defineChain, formatEther, parseEther, type Address, type Hex, decodeEventLog } from "viem"
import { 
  buildCreateAmmoraV4Launch,
  getAmmoraV4ConfigAtBlock,
  buildALCSegmentedV3ExactInput,
  buildALCSegmentedV3ExactOutput,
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

// Curve contract ABI for swap functions
const CURVE_ABI = [
  {
    type: "function",
    name: "buyExactIn",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "minAmountOut", type: "uint256" },
      { name: "baseForQuote", type: "bool" },
      { name: "allowPartialFill", type: "bool" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "sellExactIn",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "minAmountOut", type: "uint256" },
      { name: "baseForQuote", type: "bool" },
      { name: "recipient", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "", type: "uint256" }],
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

  const createWalletClientWithSigner = useCallback(() => {
    if (!walletClient) throw new Error("Wallet not connected")
    return createWalletClient({
      account: address!,
      chain: giwaSepolia,
      transport: custom(window.ethereum!),
    })
  }, [walletClient, address])

  // Launch a new token using Ammora V4 launch
  const launchToken = useCallback(async (params: LaunchTokenParams) => {
    setIsLoading(true)
    setError(null)
    setSuccess(null)

    try {
      const signerClient = createWalletClientWithSigner()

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
      const hash = await signerClient.writeContract({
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
  }, [address, createWalletClientWithSigner])

  // Swap on curve (buy/sell) using ALC segmented V3
  const swapOnCurve = useCallback(async (params: SwapParams) => {
    setIsLoading(true)
    setError(null)
    setSuccess(null)

    try {
      const signerClient = createWalletClientWithSigner()
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 1800) // 30 minutes

      if (params.isBuy) {
        // Build buy exact in calldata with slippage
        const minAmountOut = params.amountIn * (10000n - BigInt(params.slippageBps)) / 10000n
        
        const hash = await signerClient.writeContract({
          address: params.curveAddress as Address,
          abi: CURVE_ABI,
          functionName: "buyExactIn",
          args: [params.amountIn, minAmountOut, true, true, address!, deadline],
        })

        setSuccess(`Buy swap submitted! Tx: ${hash}`)
        return { hash }
      } else {
        // Build sell exact in calldata with slippage
        const minAmountOut = params.amountIn * (10000n - BigInt(params.slippageBps)) / 10000n
        
        const hash = await signerClient.writeContract({
          address: params.curveAddress as Address,
          abi: CURVE_ABI,
          functionName: "sellExactIn",
          args: [params.amountIn, minAmountOut, true, address!, deadline],
        })

        setSuccess(`Sell swap submitted! Tx: ${hash}`)
        return { hash }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Swap failed"
      setError(msg)
      throw err
    } finally {
      setIsLoading(false)
    }
  }, [address, createWalletClientWithSigner])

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
      setConfig(result)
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