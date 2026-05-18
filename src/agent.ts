import "dotenv/config";
import { Keypair, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import {
  createSapClient,
  Pdas,
  Utils,
  type SapClient,
} from "@oobe-protocol-labs/synapse-sap-sdk";

const SOLANA_PRIVATE_KEY = process.env.SOLANA_PRIVATE_KEY!;
const SYNAPSE_RPC_URL = process.env.SYNAPSE_RPC_URL!;
const ACE_API_KEY = process.env.ACE_API_KEY!;

const ACE_BASE_URL = "https://api.acedata.cloud";
const CYCLE_INTERVAL_MS = 10 * 60 * 1000;

interface AceChatResponse {
  choices: Array<{ message: { role: string; content: string } }>;
}

interface AceSearchResult {
  results: Array<{ title: string; url: string; snippet: string }>;
}

interface AceImageResponse {
  images: Array<{ url: string }>;
}

interface MarketReport {
  topic: string;
  searchResults: AceSearchResult;
  analysis: string;
  imageUrl: string;
  timestamp: string;
}

// ---------------------------------------------------------------------------
// Ace Data Cloud API — 3 distinct APIs (chat, search, image)
// ---------------------------------------------------------------------------

async function aceChat(
  messages: Array<{ role: string; content: string }>,
  model = "gpt-4o-mini"
): Promise<string> {
  console.log(`[ACE-CHAT] Calling ${model}...`);
  const res = await fetch(`${ACE_BASE_URL}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ACE_API_KEY}`,
    },
    body: JSON.stringify({ model, messages, max_tokens: 2048, temperature: 0.7 }),
  });
  if (!res.ok) throw new Error(`ACE Chat error (${res.status}): ${await res.text()}`);
  const data = (await res.json()) as AceChatResponse;
  const content = data.choices[0]?.message?.content ?? "";
  console.log(`[ACE-CHAT] Got ${content.length} chars`);
  return content;
}

async function aceSearch(query: string): Promise<AceSearchResult> {
  console.log(`[ACE-SEARCH] "${query}"`);
  const res = await fetch(`${ACE_BASE_URL}/serp/google`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${ACE_API_KEY}`,
    },
    body: JSON.stringify({ query, number: 5, gl: "us", hl: "en" }),
  });
  if (!res.ok) throw new Error(`ACE Search error (${res.status}): ${await res.text()}`);
  const raw = (await res.json()) as any;
  const results = (raw.organic || raw.results || []).map((r: any) => ({
    title: r.title ?? "",
    url: r.link ?? r.url ?? "",
    snippet: r.snippet ?? r.description ?? "",
  }));
  console.log(`[ACE-SEARCH] Found ${results.length} results`);
  return { results };
}

async function aceImageGen(prompt: string): Promise<string> {
  console.log(`[ACE-IMAGE] Generating...`);

  // Try multiple endpoints in order of likelihood
  const endpoints = [
    { url: `${ACE_BASE_URL}/midjourney/imagine`, body: { prompt, process_mode: "fast" } },
    { url: `${ACE_BASE_URL}/v1/images/generations`, body: { model: "flux", prompt, n: 1, size: "1024x1024" } },
    { url: `${ACE_BASE_URL}/nanobanana/generate`, body: { prompt } },
  ];

  for (const ep of endpoints) {
    try {
      const res = await fetch(ep.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${ACE_API_KEY}`,
        },
        body: JSON.stringify(ep.body),
      });
      if (res.ok) {
        const data = await res.json() as any;
        const url = data.image_url || data.images?.[0]?.url || data.data?.[0]?.url || data.url || "";
        if (url) {
          console.log(`[ACE-IMAGE] OK via ${ep.url}`);
          return url;
        }
      }
      console.log(`[ACE-IMAGE] ${ep.url} returned ${res.status}, trying next...`);
    } catch {
      continue;
    }
  }

  console.log("[ACE-IMAGE] All image endpoints failed — skipping image");
  return "(image-generation-unavailable)";
}

// ---------------------------------------------------------------------------
// Solana / SAP helpers
// ---------------------------------------------------------------------------

function getKeypair(): Keypair {
  return Keypair.fromSecretKey(bs58.decode(SOLANA_PRIVATE_KEY));
}

function getSapClient(): SapClient {
  const kp = getKeypair();
  console.log(`[SAP] Wallet: ${kp.publicKey.toBase58()}`);
  return createSapClient(SYNAPSE_RPC_URL, kp);
}

// ---------------------------------------------------------------------------
// Agent Registration on SAP
// ---------------------------------------------------------------------------

async function registerAgent(): Promise<void> {
  console.log("\n========================================");
  console.log("  REGISTERING AGENT ON OOBE/SAP");
  console.log("========================================\n");

  const kp = getKeypair();
  const client = getSapClient();

  const [agentPDA] = Pdas.getAgentPDA(kp.publicKey);
  const [agentStatsPDA] = Pdas.getAgentStatsPDA(agentPDA);
  const [globalPDA] = Pdas.getGlobalPDA();

  console.log(`[REGISTER] Agent PDA: ${agentPDA.toBase58()}`);
  console.log(`[REGISTER] Stats PDA: ${agentStatsPDA.toBase58()}`);
  console.log(`[REGISTER] Global PDA: ${globalPDA.toBase58()}`);

  const agentName = "MarketIntel-Agent";
  const agentDescription =
    "Autonomous market intelligence agent. Uses Ace Data Cloud for search, " +
    "analysis (GPT-4o-mini), and image generation (Midjourney).";

  const balance = await client.connection.getBalance(kp.publicKey);
  console.log(`[REGISTER] Wallet balance: ${balance / 1e9} SOL`);
  if (balance < 10_000_000) {
    console.error("[REGISTER] Insufficient SOL! Need ~0.01 SOL for rent. Fund your wallet first.");
    console.log(`[REGISTER] Wallet address: ${kp.publicKey.toBase58()}`);
    return;
  }

  try {
    const ix = await client.agent.registerAgent({
      name: agentName,
      description: agentDescription,
      capabilities: [
        { id: "ace:search", description: null, protocolId: "ace-data-cloud", version: "1.0" },
        { id: "ace:analysis", description: null, protocolId: "ace-data-cloud", version: "1.0" },
        { id: "ace:image-gen", description: null, protocolId: "ace-data-cloud", version: "1.0" },
      ],
      pricing: [],
      protocols: ["ace-data-cloud"],
      agentId: null,
      agentUri: "https://github.com/oobe-bounty-agent",
      x402Endpoint: null,
      wallet: kp.publicKey,
      agent: agentPDA,
      agentStats: agentStatsPDA,
      globalRegistry: globalPDA,
      signer: kp,
    });

    const tx = new Transaction().add(ix);
    tx.feePayer = kp.publicKey;
    tx.recentBlockhash = (await client.connection.getLatestBlockhash()).blockhash;

    console.log("[REGISTER] Simulating transaction...");
    const simResult = await client.connection.simulateTransaction(tx);
    if (simResult.value.err) {
      const alreadyRegistered = simResult.value.logs?.some(
        (l: string) => l.includes("already in use")
      );
      if (alreadyRegistered) {
        console.log("[REGISTER] Agent already registered — skipping");
        return;
      }
      console.error("[REGISTER] Simulation error:", JSON.stringify(simResult.value.err));
      if (simResult.value.logs) {
        simResult.value.logs.forEach((l: string) => console.error("  ", l));
      }
      return;
    }
    console.log("[REGISTER] Simulation OK, sending...");

    const sig = await client.sendTransaction(tx, [kp]);
    console.log(`[REGISTER] TX signature: ${sig}`);
    console.log("[REGISTER] Agent registered successfully!");
  } catch (error: any) {
    if (error.message?.includes("already in use") || error.logs?.some((l: string) => l.includes("already in use"))) {
      console.log("[REGISTER] Agent already registered — skipping");
    } else {
      console.error("[REGISTER] Error:", error.message ?? error);
      if (error.logs) console.error("[REGISTER] TX Logs:", error.logs);
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------
// Tool Publishing
// ---------------------------------------------------------------------------

async function publishToolOnSAP(): Promise<void> {
  console.log("\n[TOOLS] Publishing market-report tool...");

  const kp = getKeypair();
  const client = getSapClient();

  const [agentPDA] = Pdas.getAgentPDA(kp.publicKey);
  const [globalPDA] = Pdas.getGlobalPDA();

  const toolName = "market-report";
  const toolNameHash = Utils.hashToArray(Utils.sha256(toolName));
  const protocolHash = Utils.hashToArray(Utils.sha256("ace-data-cloud"));
  const descriptionHash = Utils.hashToArray(
    Utils.sha256("Generate market intelligence using Ace Data Cloud AI services")
  );
  const inputSchemaHash = Utils.hashToArray(
    Utils.sha256(JSON.stringify({ topic: "string", depth: "string" }))
  );
  const outputSchemaHash = Utils.hashToArray(
    Utils.sha256(JSON.stringify({ analysis: "string", imageUrl: "string", sources: "array" }))
  );

  const [toolPDA] = Pdas.getToolPDA(agentPDA, toolNameHash);

  try {
    const ix = await client.tools.publishTool({
      toolName,
      toolNameHash,
      protocolHash,
      descriptionHash,
      inputSchemaHash,
      outputSchemaHash,
      httpMethod: 0,
      category: 0,
      paramsCount: 2,
      requiredParams: 1,
      isCompound: false,
      wallet: kp.publicKey,
      agent: agentPDA,
      tool: toolPDA,
      globalRegistry: globalPDA,
      signer: kp,
    });

    const tx = new Transaction().add(ix);
    tx.feePayer = kp.publicKey;
    tx.recentBlockhash = (await client.connection.getLatestBlockhash()).blockhash;

    const simResult = await client.connection.simulateTransaction(tx);
    if (simResult.value.err) {
      const alreadyPublished = simResult.value.logs?.some(
        (l: string) => l.includes("already in use")
      );
      if (alreadyPublished) {
        console.log("[TOOLS] Tool already published — skipping");
        return;
      }
      console.error("[TOOLS] Simulation error:", JSON.stringify(simResult.value.err));
      simResult.value.logs?.forEach((l: string) => console.error("  ", l));
      return;
    }

    const sig = await client.sendTransaction(tx, [kp]);
    console.log(`[TOOLS] Published! TX: ${sig}`);
  } catch (error: any) {
    if (error.message?.includes("already in use")) {
      console.log("[TOOLS] Tool already published — skipping");
    } else {
      console.error("[TOOLS] Error:", error.message ?? error);
    }
  }
}

// ---------------------------------------------------------------------------
// Agent Cycle: Search -> Analyze -> Visualize -> Report
// ---------------------------------------------------------------------------

async function runAgentCycle(
  topic: string = "Solana ecosystem trends and emerging protocols"
): Promise<MarketReport> {
  console.log("\n========================================");
  console.log(`  AGENT CYCLE — ${topic}`);
  console.log("========================================\n");

  const timestamp = new Date().toISOString();

  // Step 1: Web Search (Ace API #1)
  console.log("[CYCLE] 1/3 Searching...");
  const searchResults = await aceSearch(topic);
  const searchContext = searchResults.results
    .map((r, i) => `[${i + 1}] ${r.title}\n    ${r.snippet}`)
    .join("\n\n");

  // Step 2: AI Analysis (Ace API #2)
  console.log("[CYCLE] 2/3 Analyzing with DeepSeek...");
  const analysis = await aceChat([
    {
      role: "system",
      content:
        "You are a senior crypto market analyst. Provide actionable insights " +
        "based on search results. Be concise. Use bullet points.",
    },
    {
      role: "user",
      content: `Analyze "${topic}":\n\n${searchContext}`,
    },
  ]);

  // Step 3: Image Generation (Ace API #3)
  console.log("[CYCLE] 3/3 Generating visual...");
  const imageUrl = await aceImageGen(
    `Professional infographic for market report about ${topic}. ` +
      `Clean modern design, charts, data visualization. Blue-purple scheme. No text.`
  );

  const report: MarketReport = { topic, searchResults, analysis, imageUrl, timestamp };

  console.log("\n--- CYCLE COMPLETE ---");
  console.log(`Sources: ${searchResults.results.length}`);
  console.log(`Analysis: ${analysis.length} chars`);
  console.log(`Image: ${imageUrl.slice(0, 60)}...`);
  console.log(`Time: ${timestamp}\n`);

  return report;
}

// ---------------------------------------------------------------------------
// Autonomous Loop
// ---------------------------------------------------------------------------

async function autonomousLoop(): Promise<void> {
  console.log("\n========================================");
  console.log("  AUTONOMOUS LOOP STARTED");
  console.log(`  Interval: ${CYCLE_INTERVAL_MS / 1000}s`);
  console.log("========================================\n");

  // Register agent + publish tool first
  await registerAgent();
  await publishToolOnSAP();

  const topics = [
    "Solana DeFi TVL trends and top protocols 2026",
    "OOBE Protocol autonomous agent ecosystem growth",
    "Solana NFT marketplace volume and new collections",
    "Crypto AI agent frameworks and adoption metrics",
    "Solana validator economics and staking yields",
  ];

  let cycleIndex = 0;

  const runCycle = async () => {
    const topic = topics[cycleIndex % topics.length];
    console.log(`\n[LOOP] Cycle #${cycleIndex + 1} — ${topic}`);
    try {
      await runAgentCycle(topic);
      console.log(`[LOOP] Cycle #${cycleIndex + 1} done. Next in ${CYCLE_INTERVAL_MS / 1000}s`);
    } catch (error: any) {
      console.error(`[LOOP] Cycle #${cycleIndex + 1} failed:`, error.message ?? error);
    }
    cycleIndex++;
  };

  await runCycle();
  setInterval(runCycle, CYCLE_INTERVAL_MS);
  console.log("[LOOP] Running. Press Ctrl+C to stop.");
}

// ---------------------------------------------------------------------------
// Entry Point
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const command = process.argv[2];

  console.log("==========================================");
  console.log("  OOBE Autonomous Agent — MarketIntel");
  console.log("==========================================");
  console.log(`Command: ${command ?? "none"}`);
  console.log(`Time: ${new Date().toISOString()}`);
  console.log(`Wallet: ${getKeypair().publicKey.toBase58()}`);
  console.log("==========================================\n");

  switch (command) {
    case "register":
      await registerAgent();
      break;
    case "run":
      await autonomousLoop();
      break;
    case "cycle":
      await runAgentCycle();
      break;
    default:
      console.log("Usage:");
      console.log("  npm run register   — Register agent on SAP");
      console.log("  npm run run        — Start autonomous loop");
      console.log("  npm run cycle      — Run single research cycle");
      break;
  }
}

main().catch((err) => {
  console.error("[FATAL]", err);
  process.exit(1);
});
