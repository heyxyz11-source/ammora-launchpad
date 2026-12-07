// viem / wagmi RPC results and the Ammora SDK return native `bigint` values.
// `JSON.stringify` throws "Do not know how to serialize a BigInt" on them,
// which crashed the page the moment chain state (the launchpad config) was
// rendered. Two layers of defense:
//
// 1. `installBigIntJsonGuard` — overwrites `BigInt.prototype.toJSON` once so
//    ANY JSON.stringify in the browser (app code, React Query devtools,
//    console, storage) stops throwing on bigint values. Verified on V8:
//    with the overwrite, `JSON.stringify({a: 5n})` serializes instead of
//    throwing (the native toJSON is never consulted by engines for BigInt
//    values, so an explicit overwrite is required). Called from the app
//    provider so it is active before any chain state is rendered or logged.
// 2. `safeJsonStringify` / `bigIntToString` — explicit conversion at the
//    places we control the stringify/state boundary, so they do not depend
//    on the global patch.

let guardInstalled = false

/**
 * Idempotent, browser-only: make `JSON.stringify` serialize bigint values
 * as "123n" strings instead of throwing.
 */
export function installBigIntJsonGuard(): void {
  if (guardInstalled || typeof window === "undefined") return
  guardInstalled = true
  BigInt.prototype.toJSON = function toJSON(this: bigint) {
    return `${this}n`
  }
}

/**
 * JSON.stringify that converts BigInt values to "123n" strings via an
 * explicit replacer. Use for any state derived from chain RPCs or the
 * Ammora SDK before rendering, logging, or persisting.
 */
export function safeJsonStringify(
  value: unknown,
  space?: number | string,
): string {
  return JSON.stringify(
    value,
    (_key: string, val: unknown) =>
      typeof val === "bigint" ? `${val}n` : val,
    space,
  )
}

/**
 * Deep-convert BigInt values in a plain object/array to "123n" strings so
 * the result is safe to store in React state, localStorage, or send over
 * the wire.
 */
export function bigIntToString(value: unknown): unknown {
  if (typeof value === "bigint") return `${value}n`
  if (Array.isArray(value)) return value.map(bigIntToString)
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = bigIntToString(v)
    }
    return out
  }
  return value
}
