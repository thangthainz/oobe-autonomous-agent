import "dotenv/config";
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import bs58 from "bs58";
import { SapConnection, type SapClient } from "@synapse-sap/sdk";

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

const SOLANA_PRIVATE_KEY = process.env.SOLANA_PRIVATE_KEY!;
const SYNAPSE_RPC_URL = process.env.SYNAPSE_RPC_URL!;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface ToolInvocationResult {
  success: boolean;
  data: {
    topic: string;
    analysis: string;
    imageUrl: string;
    sources: Array<{ title: string; url: string }>;
    timestamp: string;
  };
  cost: number;
  transactionSignature: string;
}

interface EscrowResult {
  escrowId: string;
  amount: number;
  status: string;
}

// ---------------------------------------------------------------------------
// Solana / SAP Connection
// ---------------------------------------------------------------------------

function getKeypair(): Keypair {
  const secretKey = bs58.decode(SOLANA_PRIVATE_KEY);
  return Keypair.fromSecretKey(secretKey);
}

async function createSapClient(): Promise<SapClient> {
  console.log("[CONSUMER-SAP] Creating connection...");
  const keypair = getKeypair();
  console.log(`[CONSUMER-SAP] Wallet: ${keypair.publicKey.toBase58()}`);

  const client = await SapConnection.fromKeypair(keypair, {
    rpcUrl: SYNAPSE_RPC_URL,
  });

  console.log("[CONSUMER-SAP] Connected to Synapse network");
  return client;
}

// ---------------------------------------------------------------------------
// Discover Agents
// ---------------------------------------------------------------------------

async function discoverAgents(client: SapClient): Promise<void> {
  console.log("\n[DISCOVER] Searching for market intelligence agents...");

  const agents = await client.network.discoverAgents({
    capabilities: ["market-research"],
  });

  console.log(`[DISCOVER] Found ${agents.length} agent(s) with market-research capability:`);
  for (const agent of agents) {
    console.log(`  - ${agent.name} (${agent.publicKey})`);
    console.log(`    Capabilities: ${agent.capabilities.join(", ")}`);
    console.log(`    Status: ${agent.status}`);
  }
}

// ---------------------------------------------------------------------------
// Create Escrow & Invoke Tool
// ---------------------------------------------------------------------------

async function createEscrowAndInvoke(
  client: SapClient,
  agentPubkey: string,
  topic: string
): Promise<ToolInvocationResult> {
  console.log("\n========================================");
  console.log("  CREATING ESCROW & INVOKING TOOL");
  console.log("========================================\n");

  // Step 1: Create escrow for payment
  const escrowAmount = 0.01 * LAMPORTS_PER_SOL; // 0.01 SOL
  console.log(`[ESCROW] Creating escrow for ${escrowAmount / LAMPORTS_PER_SOL} SOL...`);
  console.log(`[ESCROW] Target agent: ${agentPubkey}`);

  const escrow: EscrowResult = await client.payments.createEscrow({
    recipient: new PublicKey(agentPubkey),
    amount: escrowAmount,
    memo: `market-report: ${topic}`,
  });

  console.log(`[ESCROW] Escrow created: ${escrow.escrowId}`);
  console.log(`[ESCROW] Amount: ${escrow.amount / LAMPORTS_PER_SOL} SOL`);
  console.log(`[ESCROW] Status: ${escrow.status}`);

  // Step 2: Invoke the market-report tool on the agent
  console.log(`\n[INVOKE] Calling market-report tool on agent...`);
  console.log(`[INVOKE] Topic: "${topic}"`);

  const result: ToolInvocationResult = await client.tools.invoke({
    agent: new PublicKey(agentPubkey),
    tool: "market-report",
    input: {
      topic,
      depth: "standard",
    },
    escrowId: escrow.escrowId,
  });

  console.log(`\n[INVOKE] Tool invocation complete!`);
  console.log(`[INVOKE] Success: ${result.success}`);
  console.log(`[INVOKE] Cost: ${result.cost / LAMPORTS_PER_SOL} SOL`);
  console.log(`[INVOKE] TX: ${result.transactionSignature}`);

  if (result.data) {
    console.log(`\n[RESULT] Report received:`);
    console.log(`  Topic: ${result.data.topic}`);
    console.log(`  Analysis: ${result.data.analysis.slice(0, 200)}...`);
    console.log(`  Image: ${result.data.imageUrl}`);
    console.log(`  Sources: ${result.data.sources.length}`);
    console.log(`  Timestamp: ${result.data.timestamp}`);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Consumer Batch Cycle
// ---------------------------------------------------------------------------

async function consumerCycle(client: SapClient): Promise<void> {
  console.log("\n========================================");
  console.log("  CONSUMER BATCH CYCLE");
  console.log("========================================\n");

  // Discover available agents
  await discoverAgents(client);

  // Find our MarketIntel agent
  const agents = await client.network.discoverAgents({
    capabilities: ["market-research"],
  });

  if (agents.length === 0) {
    console.log("[CONSUMER] No market-research agents found. Register one first.");
    console.log("[CONSUMER] Run: npm run register && npm run run");
    return;
  }

  const targetAgent = agents[0];
  console.log(`\n[CONSUMER] Selected agent: ${targetAgent.name} (${targetAgent.publicKey})`);

  // Generate payment volume with multiple report requests
  const topics = [
    "Solana memecoin trends and trading volume analysis",
    "Decentralized AI agent platforms comparison 2026",
    "Cross-chain bridge security incidents and solutions",
  ];

  for (let i = 0; i < topics.length; i++) {
    console.log(`\n--- Request ${i + 1}/${topics.length} ---`);
    try {
      const result = await createEscrowAndInvoke(
        client,
        targetAgent.publicKey,
        topics[i]
      );
      console.log(`[CONSUMER] Request ${i + 1} completed: ${result.success ? "SUCCESS" : "FAILED"}`);
    } catch (error) {
      console.error(`[CONSUMER] Request ${i + 1} failed:`, error);
    }

    // Small delay between requests
    if (i < topics.length - 1) {
      console.log("[CONSUMER] Waiting 5 seconds before next request...");
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }

  console.log("\n========================================");
  console.log("  CONSUMER CYCLE COMPLETE");
  console.log(`  Requests sent: ${topics.length}`);
  console.log("========================================\n");
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  console.log("==========================================");
  console.log("  OOBE Consumer Agent");
  console.log("==========================================");
  console.log(`Timestamp: ${new Date().toISOString()}`);
  console.log(`Wallet: ${getKeypair().publicKey.toBase58()}`);
  console.log("==========================================\n");

  const client = await createSapClient();
  await consumerCycle(client);
}

main().catch((error) => {
  console.error("[FATAL] Consumer error:", error);
  process.exit(1);
});
