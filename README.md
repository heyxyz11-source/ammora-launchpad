# Ammora Launchpad Builder

A functional, responsive web application integrated with the **Ammora SDK** for launching tokens and swapping on GIWA Sepolia testnet.

## Features

- **Wallet Connection**: MetaMask & Injected wallet support via wagmi
- **Token Launch**: Create new tokens using Ammora V4 Launch Factory (Config ID: 6)
- **Curve Swapping**: Buy/Sell tokens on ALC Segmented V3 bonding curves
- **Config Explorer**: View Ammora V4 configuration details
- **Responsive UI**: Built with Next.js 15, Tailwind CSS v4, TypeScript

## Tech Stack

- **Framework**: Next.js 15 (App Router)
- **Styling**: Tailwind CSS v4
- **Web3**: wagmi v2, viem, @ammora-protocol/sdk
- **State**: TanStack Query (React Query)
- **Language**: TypeScript

## Getting Started

### Prerequisites

- Node.js 18+
- pnpm (recommended) or npm
- MetaMask browser extension
- GIWA Sepolia testnet ETH (from faucet)

### Installation

```bash
# Clone the repository
git clone https://github.com/YOUR_USERNAME/ammora-launchpad.git
cd ammora-launchpad/ammora-launchpad-web

# Install dependencies
npm install

# Run development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Add GIWA Sepolia to MetaMask

- **Network Name**: GIWA Sepolia
- **RPC URL**: https://sepolia-rpc.giwa.io
- **Chain ID**: 91342
- **Currency Symbol**: ETH
- **Block Explorer**: https://sepolia-explorer.giwa.io

### Get Testnet ETH

Visit the [GIWA Sepolia Faucet](https://sepolia-faucet.giwa.io) to get testnet ETH.

## Usage

### Launch a Token

1. Connect your wallet (MetaMask)
2. Fill in token details:
   - **Name**: Full token name (e.g., "My Token")
   - **Symbol**: Ticker symbol (e.g., "MTK")
   - **Metadata URI**: IPFS link to token metadata
   - **Creator Metadata URI**: Optional IPFS link for creator info
   - **Config ID**: Use `6` for default GIWA config
3. Click "Launch Token" and confirm transaction
4. View transaction on [GIWA Explorer](https://sepolia-explorer.giwa.io)

### Swap on Curve

1. Get a curve address from a launched token
2. Select **Buy** (ETH → tokens) or **Sell** (tokens → ETH)
2. Enter amount in ETH
3. Set slippage tolerance (default: 100 bps = 1%)
4. Click "Buy Tokens" / "Sell Tokens" and confirm

### View Ammora Config

Click "Refresh Config" to fetch the current V4 config (ID: 6) from the registry.

## Project Structure

```
src/
├── app/
│   ├── globals.css       # Tailwind v4 imports & theme
│   ├── layout.tsx        # Root layout with providers
│   └── page.tsx          # Main UI (wallet, launch, swap, config)
├── lib/
│   ├── ammora.ts         # Ammora SDK integration hooks
│   └── providers.tsx     # Wagmi + QueryClient providers
```

## Build & Deploy

### Production Build

```bash
npm run build
```

The build outputs to `.next/` and passes type checking.

### Deploy to Vercel (Recommended)

1. Push to GitHub
2. Import project in [Vercel](https://vercel.com)
3. Deploy - no additional config needed

### Deploy to Netlify

```bash
npm run build
# Deploy .next/ folder or use @netlify/plugin-nextjs
```

### Deploy to Any Node.js Host

```bash
npm run build
npm start
```

## Environment Variables

No required environment variables. The app uses public GIWA Sepolia RPC.

Optional: Create `.env.local` for custom RPC:
```
NEXT_PUBLIC_RPC_URL=https://your-custom-rpc.com
```

## Ammora SDK Integration

This app uses `@ammora-protocol/sdk` for:

- `buildCreateAmmoraV4Launch` - Build launch calldata
- `getAmmoraV4ConfigAtBlock` - Fetch V4 config snapshot
- `buildALCSegmentedV3ExactInput` / `ExactOutput` - Build swap calldata

Contract addresses from SDK's `giwaSepoliaAutoRouteAddresses` and `giwaSepoliaAtomicLaunchDeployment`.

## Resources

- [Ammora Launchpad Builder Docs](https://docs.ammora.org/#launchpad-builder)
- [Ammora Protocol GitHub](https://github.com/ammora-protocol)
- [GIWA Sepolia Explorer](https://sepolia-explorer.giwa.io)
- [GIWA Sepolia Faucet](https://sepolia-faucet.giwa.io)

## License

MIT