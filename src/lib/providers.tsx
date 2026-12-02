"use client"

import { WagmiConfig, createConfig, http } from "wagmi"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { metaMask, injected } from "wagmi/connectors"
import { giwaSepolia } from "@/lib/ammora"
import { ReactNode } from "react"

const queryClient = new QueryClient()

const connectors = [
  metaMask(),
  injected(),
]

const config = createConfig({
  chains: [giwaSepolia],
  connectors,
  transports: {
    [giwaSepolia.id]: http(),
  },
})

export function Providers({ children }: { children: ReactNode }) {
  return (
    <WagmiConfig config={config}>
      <QueryClientProvider client={queryClient}>
        {children}
      </QueryClientProvider>
    </WagmiConfig>
  )
}