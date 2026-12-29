import type { IncomingMessage, ServerResponse } from "node:http";

import { CHAINS, findChain, GasError } from "./chains.js";
import { gasPrice } from "./gas.js";

export const ABOUT = {
  name: "Latch Gas Price from RPC",
  intent: "GAS_PRICE_GENERAL",
  description:
    "Current gas price for an EVM chain, read straight from the chain's own JSON-RPC nodes rather than a gas-tracker " +
    "website: next block base fee plus the median priority tip over the last 20 blocks (eth_feeHistory), or the node's " +
    "eth_gasPrice on chains that ignore tips. Two independent RPC providers are asked and their agreement reported; " +
    "the transfer fee is 21,000 gas at that price, in USD at Coinbase's spot rate.",
  endpoint: "GET /gas?chain=<name or chain id>",
  chains: CHAINS.map((c) => ({ chain: c.name, chain_id: c.chainId, accepts: [c.key, ...c.aliases] })),
  refuses: ["non-EVM chains (Bitcoin, Solana, TON, …): they do not price gas in gwei", "unknown chains"],
  examples: ["/gas?chain=ethereum", "/gas?chain=base", "/gas?chain=137"],
  source_code: "https://github.com/Alike001/latch-gas-rpc",
};

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

export async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "method_not_allowed" });
  if (url.pathname === "/health") return send(res, 200, { ok: true, node: process.version });
  const isGas = url.pathname === "/gas" || url.pathname === "/api/gas";
  const isRoot = url.pathname === "/" || url.pathname === "/api" || url.pathname === "/api/index";
  if (!isGas && !isRoot) return send(res, 404, { error: "not_found", see: "/" });
  if (isRoot && !url.searchParams.has("chain")) return send(res, 200, ABOUT);

  const input = (url.searchParams.get("chain") ?? url.searchParams.get("network") ?? "").trim();
  if (!input || input.length > 60) return send(res, 400, { error: "chain_required", message: "Pass chain, e.g. /gas?chain=ethereum" });
  try {
    const answer = await gasPrice(findChain(input));
    console.log(JSON.stringify({ chain: answer.chain, gwei: answer.gas_price_gwei, agree: answer.providers_agree }));
    send(res, 200, answer);
  } catch (error) {
    if (error instanceof GasError) return send(res, error.status, { error: error.code, message: error.message, chain: input });
    console.error(error);
    send(res, 500, { error: "internal_error" });
  }
}
