export interface Chain {
  key: string;
  name: string;
  chainId: number;
  rpcs: [string, string];
  native: string;
  /** Coinbase spot product for the native token, only where Coinbase lists that exact asset. */
  usdProduct: string | null;
  /**
   * How the network prices gas: EIP-1559 fee history, or the node's own eth_gasPrice where tips are ignored or
   * where wallets use the node's suggestion (OP Stack nodes add a minimum suggested tip that fee history omits).
   */
  pricing: "eip1559" | "node";
  aliases: string[];
  note?: string;
}

export const CHAINS: Chain[] = [
  { key: "ethereum", name: "Ethereum mainnet", chainId: 1, rpcs: ["https://ethereum-rpc.publicnode.com", "https://eth.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "eip1559", aliases: ["eth", "ethereum mainnet", "mainnet", "ether", "l1"] },
  { key: "base", name: "Base", chainId: 8453, rpcs: ["https://base-rpc.publicnode.com", "https://base.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "node", aliases: ["base mainnet"], note: "OP Stack: the L1 data fee is charged on top and is not included" },
  { key: "arbitrum", name: "Arbitrum One", chainId: 42161, rpcs: ["https://arbitrum-one-rpc.publicnode.com", "https://arbitrum.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "node", aliases: ["arbitrum one", "arb", "arbitrum mainnet"], note: "Arbitrum ignores priority tips; the L1 component is folded into gas used, not price" },
  { key: "optimism", name: "OP Mainnet", chainId: 10, rpcs: ["https://optimism-rpc.publicnode.com", "https://optimism.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "node", aliases: ["op mainnet", "op", "optimism mainnet"], note: "OP Stack: the L1 data fee is charged on top and is not included" },
  { key: "polygon", name: "Polygon PoS", chainId: 137, rpcs: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"], native: "POL", usdProduct: "POL-USD", pricing: "eip1559", aliases: ["polygon pos", "matic", "polygon mainnet", "pol"] },
  { key: "bsc", name: "BNB Smart Chain", chainId: 56, rpcs: ["https://bsc-rpc.publicnode.com", "https://bsc.drpc.org"], native: "BNB", usdProduct: "BNB-USD", pricing: "node", aliases: ["bnb", "bnb chain", "bnb smart chain", "binance smart chain", "binance", "bep20"] },
  { key: "avalanche", name: "Avalanche C-Chain", chainId: 43114, rpcs: ["https://avalanche-c-chain-rpc.publicnode.com/ext/bc/C/rpc", "https://avalanche.drpc.org"], native: "AVAX", usdProduct: "AVAX-USD", pricing: "eip1559", aliases: ["avax", "avalanche c-chain", "avalanche c chain", "c-chain"] },
  { key: "gnosis", name: "Gnosis Chain", chainId: 100, rpcs: ["https://gnosis-rpc.publicnode.com", "https://gnosis.drpc.org"], native: "xDAI", usdProduct: "DAI-USD", pricing: "eip1559", aliases: ["gnosis chain", "xdai"], note: "xDAI is priced at Coinbase's DAI-USD rate (xDAI is bridged DAI)" },
  { key: "linea", name: "Linea", chainId: 59144, rpcs: ["https://linea-rpc.publicnode.com", "https://linea.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "eip1559", aliases: ["linea mainnet"] },
  { key: "scroll", name: "Scroll", chainId: 534352, rpcs: ["https://scroll-rpc.publicnode.com", "https://scroll.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "node", aliases: ["scroll mainnet"], note: "Scroll adds an L1 data fee that is not included" },
  { key: "mantle", name: "Mantle", chainId: 5000, rpcs: ["https://mantle-rpc.publicnode.com", "https://mantle.drpc.org"], native: "MNT", usdProduct: null, pricing: "node", aliases: ["mantle mainnet"] },
  { key: "celo", name: "Celo", chainId: 42220, rpcs: ["https://celo-rpc.publicnode.com", "https://celo.drpc.org"], native: "CELO", usdProduct: null, pricing: "eip1559", aliases: ["celo mainnet"] },
  { key: "sonic", name: "Sonic", chainId: 146, rpcs: ["https://sonic-rpc.publicnode.com", "https://sonic.drpc.org"], native: "S", usdProduct: "S-USD", pricing: "eip1559", aliases: ["sonic mainnet"] },
  { key: "unichain", name: "Unichain", chainId: 130, rpcs: ["https://unichain-rpc.publicnode.com", "https://unichain.drpc.org"], native: "ETH", usdProduct: "ETH-USD", pricing: "node", aliases: ["unichain mainnet"], note: "OP Stack: the L1 data fee is charged on top and is not included" },
];

const NOT_EVM = /\b(bitcoin|btc|solana|sol|ton|tron|trx|cardano|ada|xrp|ripple|cosmos|atom|near|aptos|sui|polkadot|dot|stellar|xlm|litecoin|ltc|dogecoin|doge)\b/;

export class GasError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function findChain(input: string): Chain {
  const text = input.trim().toLowerCase().replace(/[_]+/g, " ").replace(/\s+/g, " ");
  const id = /^(?:chain ?id ?)?(\d{1,7})$/.exec(text);
  if (id) {
    const byId = CHAINS.find((c) => c.chainId === Number(id[1]));
    if (byId) return byId;
  }
  const stripped = text.replace(/\b(network|chain|mainnet|l2)\b/g, "").trim();
  const hit = CHAINS.find((c) => c.key === text || c.key === stripped || c.aliases.includes(text) || c.aliases.includes(stripped) || c.name.toLowerCase() === text);
  if (hit) return hit;
  if (NOT_EVM.test(text)) {
    throw new GasError(422, "not_an_evm_chain", `${input} does not price transactions in gwei; this service covers EVM chains: ${CHAINS.map((c) => c.name).join(", ")}`);
  }
  throw new GasError(404, "unknown_chain", `Unknown chain "${input}". Supported: ${CHAINS.map((c) => c.name).join(", ")}`);
}
