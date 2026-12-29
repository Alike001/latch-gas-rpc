// Reads the current gas price straight from a chain's own JSON-RPC nodes, from two independent providers.
import { type Chain, GasError } from "./chains.js";

const GWEI = 1e9;

async function rpc<T>(url: string, method: string, params: unknown[], attempt = 1): Promise<T> {
  try {
    return await rpcOnce<T>(url, method, params);
  } catch (error) {
    // Free public RPC tiers throttle bursts (429/408/5xx): one retry after a short pause.
    if (attempt < 2 && /HTTP (408|429|5\d\d)|TimeoutError/.test(String((error as Error).message))) {
      await new Promise((r) => setTimeout(r, 400));
      return rpc<T>(url, method, params, attempt + 1);
    }
    throw error;
  }
}

async function rpcOnce<T>(url: string, method: string, params: unknown[]): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "latch-gas-rpc/1.0 (+https://github.com/Alike001/latch-gas-rpc)" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(6000),
    });
  } catch (error) {
    throw new Error(`${new URL(url).host} ${method}: ${(error as Error).name}`);
  }
  if (!response.ok) throw new Error(`${new URL(url).host} ${method}: HTTP ${response.status}`);
  const body = (await response.json()) as { result?: T; error?: { message: string } };
  if (body.error || body.result === undefined) throw new Error(`${new URL(url).host} ${method}: ${body.error?.message ?? "no result"}`);
  return body.result;
}

const hex = (value: string) => Number(BigInt(value));

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export interface FeeHistory {
  oldestBlock: string;
  baseFeePerGas: string[];
  reward?: string[][];
}

/**
 * EIP-1559 price a wallet would pay now: next block's base fee (the last entry of baseFeePerGas) plus the median
 * of the per-block median priority tips over the last 20 blocks. Empty blocks report a tip of 0 and are skipped.
 */
export function priceFromHistory(history: FeeHistory): { baseFeeGwei: number; tipGwei: number; priceGwei: number } {
  const nextBase = hex(history.baseFeePerGas[history.baseFeePerGas.length - 1]) / GWEI;
  const tips = (history.reward ?? []).map((r) => hex(r[0]) / GWEI).filter((t) => t > 0);
  const tip = tips.length ? median(tips) : 0;
  return { baseFeeGwei: nextBase, tipGwei: tip, priceGwei: nextBase + tip };
}

export interface ProviderReading {
  provider: string;
  chain_id: number;
  block: number;
  block_time: string;
  gas_price_gwei: number;
  base_fee_gwei: number | null;
  priority_fee_gwei: number | null;
  node_gas_price_gwei: number;
  suggested_fee_gwei: number | null;
}

async function readProvider(chain: Chain, url: string): Promise<ProviderReading> {
  const [chainId, block, nodePrice, history] = await Promise.all([
    rpc<string>(url, "eth_chainId", []),
    rpc<{ number: string; timestamp: string; baseFeePerGas?: string }>(url, "eth_getBlockByNumber", ["latest", false]),
    rpc<string>(url, "eth_gasPrice", []),
    chain.pricing === "eip1559" ? rpc<FeeHistory>(url, "eth_feeHistory", [20, "latest", [50]]).catch(() => null) : Promise.resolve(null),
  ]);
  // Never trust a provider that serves a different chain than the one asked.
  if (hex(chainId) !== chain.chainId) throw new Error(`${new URL(url).host} serves chain ${hex(chainId)}, not ${chain.chainId}`);
  const node = hex(nodePrice) / GWEI;
  const fromHistory = history ? priceFromHistory(history) : null;
  // The current gas price is the node's own eth_gasPrice, the figure wallets and explorers show.
  // Next base fee + median tip is kept separately as a fee suggestion.
  const price = node;
  return {
    provider: new URL(url).host,
    chain_id: chain.chainId,
    block: hex(block.number),
    block_time: new Date(hex(block.timestamp) * 1000).toISOString(),
    gas_price_gwei: price,
    base_fee_gwei: block.baseFeePerGas ? hex(block.baseFeePerGas) / GWEI : null,
    priority_fee_gwei: fromHistory ? fromHistory.tipGwei : null,
    suggested_fee_gwei: fromHistory && fromHistory.priceGwei > 0 ? fromHistory.priceGwei : null,
    node_gas_price_gwei: node,
  };
}

/** Two readings agree when they are within 25% of each other or both under 0.01 gwei apart. */
export function agree(a: number, b: number): boolean {
  return Math.abs(a - b) <= 0.01 || Math.abs(a - b) / Math.max(a, b) <= 0.25;
}

/** Rounds to 4 significant figures: L2 prices sit far below 1 gwei. */
export function sig(value: number): number {
  if (value === 0) return 0;
  return Number(value.toPrecision(4));
}

async function usdPrice(product: string | null, attempt = 1): Promise<number | null> {
  if (!product) return null;
  const value = await usdPriceOnce(product);
  return value === null && attempt < 2 ? usdPrice(product, attempt + 1) : value;
}

async function usdPriceOnce(product: string): Promise<number | null> {
  try {
    const response = await fetch(`https://api.coinbase.com/v2/prices/${product}/spot`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { amount?: string } };
    const amount = Number(body.data?.amount);
    return Number.isFinite(amount) && amount > 0 ? amount : null;
  } catch {
    return null;
  }
}

export async function gasPrice(chain: Chain) {
  const [readings, usd] = await Promise.all([Promise.allSettled(chain.rpcs.map((url) => readProvider(chain, url))), usdPrice(chain.usdProduct)]);
  const ok = readings.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
  const failed = readings.flatMap((r) => (r.status === "rejected" ? [String((r.reason as Error).message ?? r.reason)] : []));
  if (ok.length === 0) throw new GasError(502, "rpc_unavailable", `No RPC provider for ${chain.name} answered: ${failed.join("; ")}`);

  // Answer from the reading on the newest block; report whether the second provider agrees.
  const primary = [...ok].sort((a, b) => b.block - a.block)[0];
  const others = ok.filter((r) => r !== primary);
  const agreed = others.length ? others.every((r) => agree(r.gas_price_gwei, primary.gas_price_gwei)) : null;
  const price = primary.gas_price_gwei;
  const transferEth = (21_000 * price) / GWEI;

  return {
    chain: chain.name,
    chain_id: chain.chainId,
    gas_price_gwei: sig(price),
    base_fee_gwei: primary.base_fee_gwei === null ? null : sig(primary.base_fee_gwei),
    priority_fee_gwei: primary.priority_fee_gwei === null ? null : sig(primary.priority_fee_gwei),
    node_gas_price_gwei: sig(primary.node_gas_price_gwei),
    suggested_fee_gwei: primary.suggested_fee_gwei === null ? null : sig(primary.suggested_fee_gwei),
    chain_key: chain.key,
    transfer_fee_usd: usd === null ? null : Number((transferEth * usd).toPrecision(3)),
    transfer_fee_native: Number(transferEth.toPrecision(3)),
    native_token: chain.native,
    native_usd: usd,
    as_of: primary.block_time,
    block: primary.block,
    method:
      chain.pricing === "eip1559"
        ? "the node's eth_gasPrice; base fee from the latest block; priority_fee and suggested_fee (next base fee + median tip) from eth_feeHistory over 20 blocks"
        : "the node's eth_gasPrice (this chain ignores or fixes priority tips)",
    providers_agree: agreed,
    providers: ok.map((r) => ({ provider: r.provider, block: r.block, gas_price_gwei: sig(r.gas_price_gwei) })),
    provider_errors: failed,
    price_source: usd === null ? null : `Coinbase spot ${chain.usdProduct}`,
    note: chain.note ?? null,
  };
}
