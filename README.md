# OOBE Autonomous Agent — MarketIntel

Autonomous market intelligence agent registered on the **OOBE Synapse SAP** network (Solana). Uses **3 distinct Ace Data Cloud APIs** in each cycle to produce AI-driven market reports.

Built for the [Superteam Earn OOBE Bounty](https://superteam.fun/earn/listing/build-an-autonomous-agent-on-oobe-protocol).

## What It Does

Every 10 minutes the agent autonomously:

1. **Searches** the web via Ace Data Cloud Search API (`/serp/google`)
2. **Analyzes** results via Ace Data Cloud Chat API (GPT-4o-mini, `/v1/chat/completions`)
3. **Generates** a visual via Ace Data Cloud Image API (Midjourney, `/midjourney/imagine`)

All three APIs are from Ace Data Cloud — satisfying the bounty requirement of using 3+ distinct Ace APIs.

## On-Chain Registration

The agent is registered on the Synapse Agent Protocol (SAP) network:

- **Agent PDA**: Derived from wallet via `sap_agent` seed
- **Tool published**: `market-report` — registered on-chain with input/output schema hashes
- **Capabilities**: `ace:search`, `ace:analysis`, `ace:image-gen`

On-chain transactions (Solana mainnet):
- Agent registration TX: `564nRwVpZkjyj87F5vPyvF8zKYQbWqWrjVr6cana6f5BzTrTomCCBTb5zNzxGfXPThNNungAjBLVgNR5AND58qp8`
- Tool publish TX: `KBYJN5H9WRsxPgvZpX59x5iBN82Bjay2XvWt26AfHHGAcFZBuwWd75urq2znDBP1KsBVbHsKX2G8tWnLvfpzKmq`

## Setup

### 1. Get API Keys

| Key | Where |
|-----|-------|
| Solana wallet | Export base58 private key from Phantom / Backpack |
| OOBE Synapse RPC | [app.oobeprotocol.ai](https://app.oobeprotocol.ai) |
| Ace Data Cloud | [platform.acedata.cloud](https://platform.acedata.cloud) |

### 2. Install

```bash
cp .env.example .env
# Fill in your keys
npm install
```

### 3. Run

```bash
# Register agent on OOBE SAP network
npm run register

# Start autonomous loop (research cycle every 10 minutes)
npm run run

# Run a single research cycle (for testing)
npm run cycle
```

## Architecture

```
┌─────────────────────────────────────────────────┐
│                  Agent Startup                   │
│  registerAgent() → publishTool("market-report")  │
└──────────────────────┬──────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────┐
│              Autonomous Loop (10 min)            │
│                                                  │
│  1. aceSearch(topic)     ← Ace Search API        │
│  2. aceChat(analysis)    ← Ace Chat API          │
│  3. aceImageGen(visual)  ← Ace Image API         │
│  4. Log MarketReport                             │
│                                                  │
│  Topics rotate: DeFi, OOBE ecosystem, NFTs,      │
│  AI agents, validator economics                  │
└─────────────────────────────────────────────────┘
```

## Tech Stack

- **Runtime**: Node.js + TypeScript (tsx)
- **Blockchain**: Solana (`@solana/web3.js`)
- **Protocol**: OOBE Synapse SAP SDK (`@oobe-protocol-labs/synapse-sap-sdk`)
- **AI APIs**: Ace Data Cloud (search, chat, image generation)
- **Anchor**: `@coral-xyz/anchor` (for SAP program interaction)

## Files

- `src/agent.ts` — Main agent: on-chain registration, tool publishing, autonomous research loop
- `src/consumer.ts` — Consumer stub (escrow-based tool invocation, requires staking — planned)

## Future Work

- **Escrow payment flow**: Consumer agent that discovers, invokes, and pays for tool calls via on-chain escrow (requires SOL staking, `MIN_STAKE_LAMPORTS = 1 SOL`)
- **Report persistence**: Store reports on-chain or IPFS
- **Multi-agent discovery**: Cross-agent tool invocation via SAP network
