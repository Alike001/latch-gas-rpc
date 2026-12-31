# Latch Gas Price from RPC

A [Telegraph](https://anjoman.ai) Miner for **`GAS_PRICE_GENERAL`**: *what does a transaction cost on this chain right now?*

Gas trackers (Owlracle, Etherscan, Blocknative) are websites in front of nodes. This Miner skips them and asks **the chain's own JSON-RPC nodes**, at two independent providers (PublicNode and dRPC), for each request:

`gas_price_gwei` is the node's own `eth_gasPrice`, the figure wallets and explorers show as the current gas price. On EIP-1559 chains (Ethereum, Polygon PoS, Avalanche, Gnosis, Linea, Celo, Sonic) the answer also gives the latest block's base fee and the median priority tip over the last 20 blocks (`eth_feeHistory`, 50th percentile, empty blocks ignored); `&detail=full` adds `suggested_fee_gwei`, the next block's base fee plus that tip. Arbitrum ignores tips, and the OP Stack chains (Base, OP Mainnet, Unichain) add an L1 data fee that is not included.

Each provider's `eth_chainId` is checked, so a misrouted RPC can't answer for the wrong chain. Both readings are returned under `&detail=full`, with `providers_agree` (within 25%); the default answer names the providers and says when they agree.

The transfer fee is 21,000 gas at that price, in the native token and in USD at Coinbase's spot rate. It is only priced where Coinbase lists the exact asset; Mantle and Celo get `null` rather than a guessed price.

- **Live:** https://latch-gas-rpc.vercel.app
- **Hosting:** Vercel serverless (Node.js 22).

## Try it

```bash
curl -s "https://latch-gas-rpc.vercel.app/gas?chain=ethereum" | jq '{gas_price_gwei, base_fee_gwei, priority_fee_gwei, transfer_fee_usd, answer}'
curl -s "https://latch-gas-rpc.vercel.app/gas?chain=137&detail=full" | jq
```

The default answer is short: the intent's fields, the source, and one plain sentence in `answer`. Add `&detail=full` to get every intermediate value as well.


Readings on 2026-12-29, about 15:00 UTC:

| Chain | gwei | Transfer (USD) | Providers agree |
|---|---|---|---|
| Ethereum | 0.28 | 0.0091 | yes |
| Base | 0.006 | 0.0002 | yes |
| Arbitrum One | 0.020 | 0.00066 | yes |
| Polygon PoS | 329 | 0.00038 | yes |
| BNB Smart Chain | 0.05 | 0.00048 | yes |
| Avalanche C-Chain | 20.1 | 0.0024 | yes |

## Refusals

| Input | Status | `error` |
|---|---|---|
| Non-EVM chain (Bitcoin, Solana, TON, …): no gwei gas price | 422 | `not_an_evm_chain` |
| Unknown chain | 404 | `unknown_chain` |
| Neither RPC provider answers | 502 | `rpc_unavailable` |

Free public RPC tiers throttle bursts, so each call gets one retry on 408, 429 or 5xx.

## Limits

- **Rollup L1 data fees are not included** (Base, OP Mainnet, Unichain, Scroll); `note` says so on those chains. The real transfer cost there is higher than `transfer_fee_usd`.
- The tip is a recent median, not a guaranteed inclusion price for the next block.
- xDAI on Gnosis is priced at Coinbase's DAI-USD rate.

## Run and test

```bash
npm install
npm test          # chain matching, fee-history maths, agreement
npm run serve     # local server on :3000
```

## On Telegraph

- **Miner 7726** on the Telegraph network (Ethereum Sepolia testnet), floor price $0.01 test USDC.
- Live endpoint: [https://latch-gas-rpc.vercel.app/gas](https://latch-gas-rpc.vercel.app/gas), hosted on Vercel.
- Validation by Telegraph's own validator:
  - `GAS_PRICE_GENERAL`: **Approved**, passed 3 of 4 graded questions; needed 3 (2026-12-29 16:02 UTC).
  Check it yourself: `curl https://devnode.telegraphprotocol.com/api/miners/7726/validation`
- Bought through Telegraph MCP: receipt `0x0a1d765c…2654b6`, recorded in [`evidence/part2-mcp/2026-12-31T07-15-45-260Z-miners-paid.json`](https://github.com/Alike001/latch/blob/main/evidence/part2-mcp/2026-12-31T07-15-45-260Z-miners-paid.json).
- Part of [Latch](https://github.com/Alike001/latch), Telegraph Season II Part 2. The demo video and every Miner's results are in [`docs/PART2_SUBMISSION.md`](https://github.com/Alike001/latch/blob/main/docs/PART2_SUBMISSION.md).

## Licence

MIT.
