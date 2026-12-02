import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  transpilePackages: ["viem", "ox", "abitype", "@wagmi/core", "wagmi", "@tanstack/react-query"],
};

export default nextConfig;