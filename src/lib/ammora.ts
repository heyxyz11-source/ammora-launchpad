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

// Contract addresses from Ammora SDK (giwaSepoliaAutoRouteAddresses & giwaSepoliaAtomicLaunchDeployment)
export const AMMORA_ADDRESSES = {
  // From giwaSepoliaAutoRouteAddresses
  registry: "0xCCa3e38eAa4F00e43599646a75CcA164B97cC4eB" as Address,
  launchFactory: "0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA" as Address,
  // From giwaSepoliaAtomicLaunchDeployment.contracts
  configRegistry: "0x6d043014972b87406C4757a5f2d655A24e0b0aF9" as Address,
  graduationAdapter: "0xF1A0f23036Aae88EEcecd1D9205Dd78c388fe263" as Address,
  feePolicy: "0x17B44C14F640fD429740FA3220f47a567c62725C" as Address,
  tokenImplementation: "0xdc578698C39E874eE5df1e12FD68F9ad38A4b4CA" as Address,
  curveImplementation: "0x014133029714f185D976549Dd4Ea2d6Aca9EC031" as Address,
}

// Default Config ID for GIWA
export const DEFAULT_CONFIG_ID = 6n

// Pool creation fee (in wei) - typical value for testnet
export const POOL_CREATION_FEE = parseEther("0.001") // 0.001 ETH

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