#!/usr/bin/env node

/**
 * AI-Powered Branch and Commit Script
 *
 * Usage: npm run bc
 *
 * 1. Stages all changes.
 * 2. Optionally creates or switches to a branch.
 * 3. Uses OpenAI to generate a branch name when requested.
 * 4. Uses OpenAI to generate a commit message.
 * 5. Lets the developer confirm or edit the commit message.
 * 6. Creates the Git commit.
 *
 * Required environment variable: OPENAI_API_KEY
 */

const path = require("path");
const fs = require("fs");
const { execFileSync } = require("child_process");
const readline = require("readline");

// ── Locate .env ──────────────────────────────────────────────────────────────

const envCandidates = [
  path.join(__dirname, "..", "..", "stok-trust-backend", ".env"),
  path.join(__dirname, "..", ".env"),
  path.join(process.cwd(), ".env"),
];

let envLoaded = false;

for (const candidate of envCandidates) {
  if (!fs.existsSync(candidate)) continue;

  require("dotenv").config({ path: candidate, override: false });

  if (process.env.OPENAI_API_KEY) {
    envLoaded = true;
    console.log(`Loaded environment from: ${candidate}`);
    break;
  }
}

if (!envLoaded && process.env.OPENAI_API_KEY) {
  envLoaded = true;
}

if (!envLoaded) {
  console.error(
    "Could not find OPENAI_API_KEY.\nChecked:\n" +
      envCandidates.map((candidate) => `  - ${candidate}`).join("\n")
  );
  process.exit(1);
}

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;

// ── Git helpers ─────────────────────────────────────────────────────────────

function git(args, options = {}) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    ...options,
  }).trim();
}

function isGitRepository() {
  try {
    git(["rev-parse", "--show-toplevel"]);
    return true;
  } catch {
    return false;
  }
}

function branchExistsLocally(branchName) {
  try {
    git(["show-ref", "--verify", "--quiet", `refs/heads/${branchName}`]);
    return true;
  } catch {
    return false;
  }
}

function branchExistsOnOrigin(branchName) {
  try {
    git(["show-ref", "--verify", "--quiet", `refs/remotes/origin/${branchName}`]);
    return true;
  } catch {
    return false;
  }
}

function switchOrCreateBranch(branchName) {
  const currentBranch = git(["branch", "--show-current"]);

  if (currentBranch === branchName) {
    console.log(`Already on branch: ${branchName}`);
    return;
  }

  if (branchExistsLocally(branchName)) {
    git(["switch", branchName]);
    console.log(`Switched to existing local branch: ${branchName}`);
    return;
  }

  if (branchExistsOnOrigin(branchName)) {
    git(["switch", "--track", `origin/${branchName}`]);
    console.log(`Switched to existing remote branch: ${branchName}`);
    return;
  }

  git(["switch", "-c", branchName]);
  console.log(`Created and switched to branch: ${branchName}`);
}

// ── Interactive prompts ──────────────────────────────────────────────────────

function ask(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) =>
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    })
  );
}

async function askYesNo(question) {
  while (true) {
    const answer = (await ask(question)).toLowerCase();

    if (["y", "yes"].includes(answer)) return true;
    if (["n", "no"].includes(answer)) return false;

    console.log("Please enter y or n.");
  }
}

async function askBranchType() {
  console.log("\nSelect the type of branch:");
  console.log("  1. Feature");
  console.log("  2. Improvement");
  console.log("  3. Quick fix");

  const choices = {
    "1": { label: "Feature", prefix: "feature/" },
    "2": { label: "Improvement", prefix: "improve/" },
    "3": { label: "Quick fix", prefix: "fix/" },
  };

  while (true) {
    const answer = await ask("Choose an option (1-3): ");
    if (choices[answer]) return choices[answer];
    console.log("Invalid option. Choose 1, 2, or 3.");
  }
}

function normaliseBranchName(input, prefix) {
  let name = input.trim().toLowerCase().replace(/\\/g, "/");

  if (name.startsWith(prefix)) {
    name = name.slice(prefix.length);
  } else if (name.includes("/")) {
    throw new Error(`Branch name must use the "${prefix}" prefix.`);
  }

  name = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");

  if (!name) {
    throw new Error("The branch description cannot be empty.");
  }

  return `${prefix}${name}`;
}

async function askForManualBranchName(prefix) {
  while (true) {
    const answer = await ask(
      `Enter the branch name or description (prefix: ${prefix}): `
    );

    try {
      const branchName = normaliseBranchName(answer, prefix);
      git(["check-ref-format", "--branch", branchName]);
      return branchName;
    } catch (error) {
      console.log(`Invalid branch name: ${error.message}`);
    }
  }
}

// ── Diff helpers ─────────────────────────────────────────────────────────────

function getStagedChanges() {
  const diffStat = git(["diff", "--cached", "--stat"]);
  const diff = git(["diff", "--cached"]);
  return { diffStat, diff };
}

function classifyFiles(diffStat) {
  const result = {
    routes: [],
    components: [],
    pages: [],
    services: [],
    controllers: [],
    models: [],
    config: [],
    middleware: [],
    other: [],
  };

  for (const line of diffStat.split("\n")) {
    const file = line.replace(/\s*\|.*$/, "").trim();
    if (!file || file.includes("changed")) continue;

    const lower = file.toLowerCase();

    if (lower.includes("routes/") || lower.includes("route")) result.routes.push(file);
    else if (lower.includes("components/") || lower.includes("component")) result.components.push(file);
    else if (lower.includes("pages/")) result.pages.push(file);
    else if (lower.includes("services/")) result.services.push(file);
    else if (lower.includes("controllers/")) result.controllers.push(file);
    else if (lower.includes("models/")) result.models.push(file);
    else if (lower.includes("config/") || lower.includes("config.")) result.config.push(file);
    else if (lower.includes("middleware/")) result.middleware.push(file);
    else result.other.push(file);
  }

  return result;
}

// ── OpenAI helpers ───────────────────────────────────────────────────────────

function getOpenAIClient() {
  const OpenAI = require("openai");
  return new OpenAI({ apiKey: OPENAI_API_KEY });
}

async function generateBranchName(branchType, diffStat, diff) {
  const openai = getOpenAIClient();

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    temperature: 0.3,
    max_tokens: 100,
    messages: [
      {
        role: "system",
        content:
          "You are a senior software developer. Generate one concise Git branch description based on the supplied changes. " +
          "Return only a lowercase kebab-case description, without a branch prefix, quotes, markdown, or explanation. " +
          "Use 2 to 6 words where possible. Describe the actual change, not vague wording.",
      },
      {
        role: "user",
        content:
          `Branch type: ${branchType.label}\n` +
          `Required prefix will be: ${branchType.prefix}\n\n` +
          `Diff stat:\n${diffStat}\n\n` +
          `Diff (truncated to 10000 characters):\n${diff.slice(0, 10000)}`,
      },
    ],
  });

  const raw = response.choices[0]?.message?.content?.trim() || "";
  const description = raw
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/^(feature|improve|fix)\//i, "");

  return normaliseBranchName(description, branchType.prefix);
}

async function generateCommitMessage(diffStat, diff, classified, branch) {
  const openai = getOpenAIClient();

  const classifiedSummary = Object.entries(classified)
    .filter(([, files]) => files.length > 0)
    .map(([category, files]) => `${category}: ${files.join(", ")}`)
    .join("\n");

  const systemPrompt = `You are a senior software developer commit-message generator.
You MUST respond with valid JSON only. No markdown fences or extra commentary.

Writing rules:
- Use British English.
- Do not use em dashes or en dashes.
- Use a concise, professional tone.
- The summary must be in imperative mood and under 72 characters.

Return an object with exactly these keys:
{
  "type": "Feature|Fix|Refactor|Chore|Docs|Style|Test|Build|CI|Perf|Revert|Other",
  "scope": "Frontend|Backend|Shared|Infrastructure|Other",
  "title": "short title, 3-6 words",
  "summary": "one-line imperative summary, max 72 characters",
  "businessPurpose": "why this change matters",
  "modulesAffected": ["module1", "module2"]
}

Use empty strings or empty arrays when information is unavailable.
Analyse only what is supported by the supplied diff. Do not invent functionality, tests, routes, or business outcomes.`;

  const userPrompt =
    `Branch: ${branch}\n\n` +
    `File classification:\n${classifiedSummary}\n\n` +
    `Diff stat:\n${diffStat}\n\n` +
    `Full diff (truncated to 12000 characters):\n${diff.slice(0, 12000)}`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    temperature: 0.3,
    max_tokens: 1000,
  });

  const raw = response.choices[0]?.message?.content?.trim() || "";
  const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "");
  return JSON.parse(cleaned);
}

// ── Commit message editing ───────────────────────────────────────────────────

async function askForEditedCommitMessage() {
  console.log("\nEnter your custom commit message (press Enter twice to finish):");

  const lines = [];
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  await new Promise((resolve) => {
    let consecutiveEmptyLines = 0;

    rl.on("line", (line) => {
      if (line === "") {
        consecutiveEmptyLines += 1;

        if (consecutiveEmptyLines >= 2) {
          rl.close();
          resolve();
          return;
        }
      } else {
        consecutiveEmptyLines = 0;
      }

      lines.push(line);
    });
  });

  return lines.join("\n").trim();
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("\n🚀  AI Branch & Commit\n");

  if (!isGitRepository()) {
    throw new Error("This directory is not inside a Git repository.");
  }

  const currentBranch = git(["branch", "--show-current"]);
  console.log(`Current branch: ${currentBranch}\n`);

  // Stage changes, matching the behaviour of the original commit script.
  console.log("Staging all changes...");
  git(["add", "-A"]);

  const { diffStat, diff } = getStagedChanges();

  if (!diffStat || !diff) {
    console.log("No staged changes to commit.");
    return;
  }

  console.log("\nChanges to be committed:");
  console.log(diffStat);

  // Optional branch creation/switching.
  const createBranch = await askYesNo("\nDo you want to create a new branch? (y/n): ");

  let branch = currentBranch;

  if (createBranch) {
    const branchType = await askBranchType();

    console.log("\nHow would you like to name the branch?");
    console.log("  1. Reuse an existing/known branch name (enter it manually)");
    console.log("  2. Generate a new branch name using AI");

    let branchName;

    while (true) {
      const namingChoice = await ask("Choose an option (1-2): ");

      if (namingChoice === "1") {
        branchName = await askForManualBranchName(branchType.prefix);
        break;
      }

      if (namingChoice === "2") {
        console.log("\nGenerating branch name with AI...");
        branchName = await generateBranchName(branchType, diffStat, diff);
        break;
      }

      console.log("Invalid option. Choose 1 or 2.");
    }

    console.log(`\nSelected branch: ${branchName}`);

    const confirmBranch = await askYesNo("Proceed with this branch? (y/n): ");

    if (!confirmBranch) {
      console.log("Branch operation cancelled. No commit was created.");
      return;
    }

    switchOrCreateBranch(branchName);
    branch = git(["branch", "--show-current"]);
  }

  // Generate the commit message using the staged diff.
  const classified = classifyFiles(diffStat);

  console.log("\nGenerating commit message with AI...\n");

  const structured = await generateCommitMessage(
    diffStat,
    diff,
    classified,
    branch
  );

  const commitMessage =
    `${structured.type || "Other"}(${structured.scope || "Other"}): ` +
    `${structured.summary || "update application"}\n\n` +
    `Business Purpose: ${structured.businessPurpose || "N/A"}\n` +
    `Modules: ${(structured.modulesAffected || []).join(", ") || "N/A"}\n` +
    `Branch: ${branch}`;

  console.log("\n" + "─".repeat(60));
  console.log(commitMessage);
  console.log("─".repeat(60));

  const answer = (await ask("\nProceed with this commit? (y/n/e=edit): ")).toLowerCase();

  let finalMessage = commitMessage;

  if (answer === "e") {
    finalMessage = await askForEditedCommitMessage();

    if (!finalMessage) {
      throw new Error("The commit message is empty. Commit cancelled.");
    }
  } else if (answer !== "y" && answer !== "yes") {
    console.log("Commit cancelled. Your staged changes have been preserved.");
    return;
  }

  // Stage the latest changes only after the user approves the commit message.
  console.log("\nStaging changes with git add ...");
  git(["add", "."]);

  // Pass the message through stdin to avoid shell-escaping issues.
  git(["commit", "-F", "-"], { input: finalMessage });

  const commitHash = git(["rev-parse", "HEAD"]);

  console.log(`\n✅ Commit created successfully.`);
  console.log(`Branch: ${branch}`);
  console.log(`Commit: ${commitHash.slice(0, 8)}`);
  console.log("Run 'git push' when ready.\n");
}

main().catch((error) => {
  console.error("\n❌ Error:", error.message);

  if (error.stderr) {
    console.error(error.stderr.toString());
  }

  process.exit(1);
});
