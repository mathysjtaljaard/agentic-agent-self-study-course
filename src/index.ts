import "dotenv/config";
import OpenAI from "openai";

type Plan = {
  mission: string;
  steps: string[];
  risks: string[];
};

type StepChecklist = {
  step: string;
  checklist: string[];
  inputs_needed: string[];
  outputs: string[];
  success_criteria: string[];
};

function usageAndExit(): never {
  console.error('Usage: npm run dev "your goal here"');
  process.exit(1);
}

function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;

  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (ch === "{") depth++;
    else if (ch === "}") depth--;

    if (depth === 0) return text.slice(start, i + 1);
  }
  return null;
}

function safeJsonParse<T>(raw: string): T {
  // Try whole string first
  try {
    return JSON.parse(raw) as T;
  } catch {
    const extracted = extractFirstJsonObject(raw);
    if (!extracted) throw new Error("No JSON object found in model output.");
    return JSON.parse(extracted) as T;
  }
}

function isPlan(x: any): x is Plan {
  return (
    x &&
    typeof x === "object" &&
    typeof x.mission === "string" &&
    Array.isArray(x.steps) &&
    x.steps.every((s: any) => typeof s === "string") &&
    Array.isArray(x.risks) &&
    x.risks.every((r: any) => typeof r === "string")
  );
}

function isChecklist(x: any): x is StepChecklist {
  const isStrArr = (a: any) => Array.isArray(a) && a.every((v: any) => typeof v === "string");
  return (
    x &&
    typeof x === "object" &&
    typeof x.step === "string" &&
    isStrArr(x.checklist) &&
    isStrArr(x.inputs_needed) &&
    isStrArr(x.outputs) &&
    isStrArr(x.success_criteria)
  );
}

function printPlan(plan: Plan) {
  console.log("\nMission:");
  console.log(`- ${plan.mission}`);

  console.log("\nSteps:");
  plan.steps.forEach((s, i) => console.log(`${i + 1}. ${s}`));

  console.log("\nRisks:");
  plan.risks.forEach((r, i) => console.log(`${i + 1}. ${r}`));
}

function printChecklist(c: StepChecklist) {
  console.log("\nStep 1 Execution Checklist:");
  console.log(`- Step: ${c.step}`);

  console.log("\nChecklist:");
  c.checklist.forEach((item, i) => console.log(`${i + 1}. ${item}`));

  console.log("\nInputs needed:");
  c.inputs_needed.forEach((item, i) => console.log(`${i + 1}. ${item}`));

  console.log("\nOutputs:");
  c.outputs.forEach((item, i) => console.log(`${i + 1}. ${item}`));

  console.log("\nSuccess criteria:");
  c.success_criteria.forEach((item, i) => console.log(`${i + 1}. ${item}`));
  console.log("");
}

async function callJson<T>(client: OpenAI, model: string, system: string, user: string): Promise<T> {
  const resp = await client.responses.create({
    model,
    input: [
      { role: "system", content: system },
      { role: "user", content: user }
    ],
    temperature: 0.2
  });

  const rawText =
    resp.output_text?.trim() ||
    // fallback: output_text should exist, but keep defensive.
    "";

  if (!rawText) throw new Error("Empty model output.");

  return safeJsonParse<T>(rawText);
}

async function main() {
  const goal = process.argv.slice(2).join(" ").trim();
  if (!goal) usageAndExit();

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("Missing OPENAI_API_KEY in environment (.env).");
    process.exit(1);
  }

  const client = new OpenAI({ apiKey });
  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";

  const plannerSystem = [
    "You are an autonomous planning agent.",
    "Break the user goal into 5 high-level actionable steps.",
    "Return valid JSON only with this exact schema and no extra keys:",
    '{ "mission": string, "steps": string[], "risks": string[] }',
    "No markdown. No commentary.",
  ].join(" ");

  const plan = await callJson<Plan>(client, model, plannerSystem, goal);
  if (!isPlan(plan))
    throw new Error("Planner JSON did not match expected schema.");

  printPlan(plan);

  const step1 = plan.steps[0] ?? "";
  if (!step1) throw new Error("Plan contained no steps.");

  const executorSystem = [
    "You are an execution agent.",
    "Given a single plan step, produce a practical execution checklist.",
    "Return valid JSON only with this exact schema and no extra keys:",
    '{ "step": string, "checklist": string[], "inputs_needed": string[], "outputs": string[], "success_criteria": string[] }',
    "Checklist must have 6–10 items.",
    "No markdown. No commentary.",
  ].join(" ");

  const checklist = await callJson<StepChecklist>(
    client,
    model,
    executorSystem,
    step1,
  );
  if (!isChecklist(checklist))
    throw new Error("Checklist JSON did not match expected schema.");

  printChecklist(checklist);
}

main().catch((err) => {
  console.error("Fatal error:", err?.message || err);
  process.exit(1);
});