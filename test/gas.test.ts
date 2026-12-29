import { describe, expect, it } from "vitest";

import { CHAINS, findChain, GasError } from "../src/chains.js";
import { agree, median, priceFromHistory, sig } from "../src/gas.js";

describe("findChain", () => {
  it("accepts names, aliases and chain ids", () => {
    expect(findChain("Ethereum").chainId).toBe(1);
    expect(findChain("ETH mainnet").chainId).toBe(1);
    expect(findChain("Polygon PoS").chainId).toBe(137);
    expect(findChain("matic").chainId).toBe(137);
    expect(findChain("BNB Chain").chainId).toBe(56);
    expect(findChain("Binance Smart Chain").chainId).toBe(56);
    expect(findChain("arbitrum one").chainId).toBe(42161);
    expect(findChain("Avalanche C-Chain").chainId).toBe(43114);
    expect(findChain("8453").key).toBe("base");
    expect(findChain("chain id 10").key).toBe("optimism");
  });

  it("refuses non-EVM and unknown chains with distinct errors", () => {
    expect(() => findChain("Solana")).toThrow(GasError);
    try {
      findChain("bitcoin");
    } catch (error) {
      expect((error as GasError).code).toBe("not_an_evm_chain");
    }
    try {
      findChain("fantom opera");
    } catch (error) {
      expect((error as GasError).code).toBe("unknown_chain");
    }
  });

  it("gives every chain two distinct RPC providers", () => {
    for (const chain of CHAINS) expect(new Set(chain.rpcs.map((u) => new URL(u).host)).size, chain.key).toBe(2);
  });
});

describe("priceFromHistory", () => {
  it("adds the next base fee to the median non-zero tip", () => {
    const g = (gwei: number) => `0x${BigInt(Math.round(gwei * 1e9)).toString(16)}`;
    const history = {
      oldestBlock: "0x1",
      baseFeePerGas: [g(10), g(11), g(12), g(12.5)], // the last entry is the next block's base fee
      reward: [[g(1)], [g(0)], [g(2)]], // the empty block (tip 0) is ignored
    };
    expect(priceFromHistory(history)).toEqual({ baseFeeGwei: 12.5, tipGwei: 1.5, priceGwei: 14 });
  });

  it("handles a history without rewards", () => {
    expect(priceFromHistory({ oldestBlock: "0x1", baseFeePerGas: ["0x3b9aca00"] }).priceGwei).toBe(1);
  });
});

describe("helpers", () => {
  it("median, agreement and significant figures", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(agree(10, 12)).toBe(true);
    expect(agree(10, 14)).toBe(false);
    expect(agree(0.001, 0.005)).toBe(true); // both tiny
    expect(sig(0.000040712)).toBe(0.00004071);
    expect(sig(329.84)).toBe(329.8);
  });
});

describe("compact answer", () => {
  it("keeps the intent fields and says the price in one sentence", async () => {
    const { compact } = await import("../src/handler.js");
    const full = {
      chain: "Ethereum mainnet", chain_key: "ethereum", chain_id: 1, gas_price_gwei: 0.335, base_fee_gwei: 0.2851, priority_fee_gwei: 0.04996,
      node_gas_price_gwei: 0.33, transfer_fee_usd: 0.0109, transfer_fee_native: 0.0000070, native_token: "ETH", native_usd: 1550,
      as_of: "2026-12-29T15:13:35.000Z", block: 26736793, method: "fee history", providers_agree: true,
      providers: [{ provider: "a.example" }, { provider: "b.example" }], provider_errors: [], price_source: "coinbase", note: null,
    } as unknown as Parameters<typeof compact>[0];
    const short = compact(full);
    expect(short).toMatchObject({ chain: "ethereum", chain_name: "Ethereum mainnet", chain_id: 1, gas_price_gwei: 0.335, transfer_fee_usd: 0.0109, as_of: "2026-12-29T15:13:35.000Z" });
    expect(short.answer).toBe(
      "The current gas price on Ethereum mainnet is 0.335 gwei (block 26736793, 2026-12-29T15:13:35.000Z). The base fee is 0.2851 gwei and the median priority tip is 0.04996 gwei. A plain ETH transfer (21,000 gas) costs about $0.0109.",
    );
    expect(short.source).toBe("Ethereum mainnet JSON-RPC nodes (a.example, b.example), readings agree");
    expect(short).not.toHaveProperty("providers");
  });
});
