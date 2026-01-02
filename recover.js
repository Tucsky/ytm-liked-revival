const fs = require("fs");
const { execSync } = require("child_process");
const http = require("http");
const readline = require("readline");
const { google } = require("googleapis");

// Load environment (will be reloaded after auth)
require("dotenv").config();

// State file to track progress
const STATE_FILE = ".recovery-state.json";

// File paths
const FILES = {
  unlistedVideos: "unlisted-videos.json",
  alternatives: "alternatives.json",
  foundAlternatives: "found-alternatives.json",
  notFound: "not-found.json",
  playlistFailures: "playlist-failures.json",
};

// Recovery steps
const STEPS = {
  AUTH: "auth",
  FIND_UNLISTED: "find-unlisted",
  FIND_ALTERNATIVES: "find-alternatives",
  PROCESS_RESULTS: "process-results",
  CREATE_PLAYLIST: "create-playlist",
  COMPLETE: "complete",
};

const STEP_ORDER = [
  STEPS.AUTH,
  STEPS.FIND_UNLISTED,
  STEPS.FIND_ALTERNATIVES,
  STEPS.PROCESS_RESULTS,
  STEPS.CREATE_PLAYLIST,
  STEPS.COMPLETE,
];

function loadState() {
  if (fs.existsSync(STATE_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
    } catch (e) {
      console.warn("⚠ Could not parse state file, starting fresh");
    }
  }
  return {
    currentStep: STEPS.AUTH,
    completedSteps: [],
    startedAt: new Date().toISOString(),
    lastRun: null,
  };
}

function saveState(state) {
  state.lastRun = new Date().toISOString();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function markStepComplete(state, step) {
  if (!state.completedSteps.includes(step)) {
    state.completedSteps.push(step);
  }
  
  const currentIndex = STEP_ORDER.indexOf(step);
  if (currentIndex < STEP_ORDER.length - 1) {
    state.currentStep = STEP_ORDER[currentIndex + 1];
  } else {
    state.currentStep = STEPS.COMPLETE;
  }
  
  saveState(state);
}

function isStepComplete(state, step) {
  return state.completedSteps.includes(step);
}

function checkPrerequisites() {
  const errors = [];
  
  // Reload env in case it was just updated
  delete require.cache[require.resolve('dotenv')];
  require("dotenv").config();
  
  // Check for required env variables
  const CLIENT_ID = process.env.ID_CLIENT || process.env.GOOGLE_CLIENT_ID;
  const CLIENT_SECRET = process.env.SECRET_CLIENT || process.env.GOOGLE_CLIENT_SECRET;
  
  if (!CLIENT_ID || !CLIENT_SECRET) {
    errors.push("Missing CLIENT_ID or CLIENT_SECRET in .env");
    errors.push("  → Please add your Google OAuth credentials to .env");
  }
  
  return errors;
}

function hasValidTokens() {
  // Reload env to get latest tokens
  delete require.cache[require.resolve('dotenv')];
  require("dotenv").config();
  
  const ACCESS_TOKEN = process.env.ACCESS_TOKEN || process.env.GOOGLE_ACCESS_TOKEN;
  const REFRESH_TOKEN = process.env.REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN;
  
  return !!(ACCESS_TOKEN || REFRESH_TOKEN);
}

function updateEnvFile(tokens) {
  const envPath = ".env";
  
  let envContent = "";
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, "utf8");
  }

  // Remove old tokens first to avoid duplicates
  envContent = envContent
    .split('\n')
    .filter(line => !line.startsWith('ACCESS_TOKEN=') && !line.startsWith('REFRESH_TOKEN='))
    .join('\n');

  // Add new tokens
  if (tokens.access_token) {
    envContent += `\nACCESS_TOKEN=${tokens.access_token}`;
  }
  if (tokens.refresh_token) {
    envContent += `\nREFRESH_TOKEN=${tokens.refresh_token}`;
  }

  fs.writeFileSync(envPath, envContent.trim() + "\n");
  console.log("✅ Tokens saved to .env");
}

async function authenticate() {
  console.log("\n" + "=".repeat(80));
  console.log("🔐 AUTHENTICATION");
  console.log("=".repeat(80));
  
  const CLIENT_ID = process.env.ID_CLIENT || process.env.GOOGLE_CLIENT_ID;
  const CLIENT_SECRET = process.env.SECRET_CLIENT || process.env.GOOGLE_CLIENT_SECRET;
  const REDIRECT_URI = process.env.REDIRECT_URI || process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/oauth2/callback";

  const oauth2 = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);
  const scopes = ["https://www.googleapis.com/auth/youtube"];
  const authUrl = oauth2.generateAuthUrl({
    access_type: "offline",
    scope: scopes,
    prompt: "consent",
  });

  console.log("\n📋 To authorize this app, visit this URL:");
  console.log("\n" + authUrl + "\n");
  console.log("After authorizing, you'll be redirected to a URL.");
  console.log("Copy the 'code' parameter from that URL.\n");

  return new Promise((resolve, reject) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
    });

    rl.question("Enter the authorization code: ", async (code) => {
      try {
        const { tokens } = await oauth2.getToken(code.trim());
        
        console.log("\n📝 Received tokens:");
        if (tokens.access_token) {
          console.log(`   ACCESS_TOKEN=${tokens.access_token.substring(0, 20)}...`);
        }
        if (tokens.refresh_token) {
          console.log(`   REFRESH_TOKEN=${tokens.refresh_token.substring(0, 20)}...`);
        }
        
        updateEnvFile(tokens);
        rl.close();
        resolve(true);
      } catch (err) {
        console.error("\n❌ Authentication failed:", err.message);
        rl.close();
        reject(err);
      }
    });
  });
}

function runCommand(command, description) {
  console.log(`\n${"=".repeat(80)}`);
  console.log(`▶ ${description}`);
  console.log(`${"=".repeat(80)}\n`);
  
  try {
    execSync(command, { stdio: "inherit" });
    return true;
  } catch (error) {
    console.error(`\n❌ Command failed: ${command}`);
    console.error(`   Error: ${error.message}`);
    return false;
  }
}

function printStatus(state) {
  console.log("\n" + "=".repeat(80));
  console.log("📊 RECOVERY STATUS");
  console.log("=".repeat(80));
  console.log(`Started: ${state.startedAt}`);
  console.log(`Last run: ${state.lastRun || "Never"}`);
  console.log(`Current step: ${state.currentStep}`);
  console.log(`\nCompleted steps:`);
  
  STEP_ORDER.forEach((step) => {
    const status = isStepComplete(state, step) ? "✅" : 
                   state.currentStep === step ? "🔄" : "⏳";
    console.log(`  ${status} ${step}`);
  });
  
  console.log("\n" + "=".repeat(80) + "\n");
}

function printSummary(state) {
  console.log("\n" + "=".repeat(80));
  console.log("📈 RECOVERY SUMMARY");
  console.log("=".repeat(80));
  
  if (fs.existsSync(FILES.unlistedVideos)) {
    const unlisted = JSON.parse(fs.readFileSync(FILES.unlistedVideos, "utf8"));
    console.log(`Unlisted videos found: ${unlisted.length}`);
  }
  
  if (fs.existsSync(FILES.alternatives)) {
    const alternatives = JSON.parse(fs.readFileSync(FILES.alternatives, "utf8"));
    const found = alternatives.filter(v => v.alternativeUrl).length;
    const notFound = alternatives.length - found;
    console.log(`Alternatives found: ${found}/${alternatives.length} (${Math.round(found/alternatives.length*100)}%)`);
    console.log(`Not found: ${notFound}`);
  }
  
  if (fs.existsSync(FILES.foundAlternatives)) {
    const found = JSON.parse(fs.readFileSync(FILES.foundAlternatives, "utf8"));
    console.log(`Videos ready for playlist: ${found.length}`);
  }
  
  console.log("=".repeat(80) + "\n");
}

async function main() {
  console.log("🎵 YouTube Music Recovery Tool");
  console.log("================================\n");
  
  // Check prerequisites
  const errors = checkPrerequisites();
  if (errors.length > 0) {
    console.error("❌ Prerequisites not met:\n");
    errors.forEach(err => console.error(`   ${err}`));
    console.error("\nPlease fix the issues above and try again.\n");
    process.exit(1);
  }
  
  // Load state
  let state = loadState();
  
  // Print current status
  printStatus(state);
  
  // Check if already complete
  if (state.currentStep === STEPS.COMPLETE) {
    console.log("✅ Recovery already complete!\n");
    printSummary(state);
    console.log("💡 To start over, delete .recovery-state.json\n");
    return;
  }
  
  // Execute current step
  let success = false;
  
  switch (state.currentStep) {
    case STEPS.AUTH:
      // Check if we already have valid tokens
      if (hasValidTokens()) {
        console.log("✅ Authentication tokens found\n");
        markStepComplete(state, STEPS.AUTH);
        // Continue to next step immediately
        state = loadState();
        // Don't break - fall through to next step
      } else {
        console.log("🔐 Authentication required\n");
        try {
          await authenticate();
          console.log("\n✅ Authentication successful!\n");
          markStepComplete(state, STEPS.AUTH);
          console.log("🔄 Run 'node recover' again to continue\n");
          return;
        } catch (err) {
          console.error("\n❌ Authentication failed");
          process.exit(1);
        }
      }
      // Fall through to next step if already authenticated
      
    case STEPS.FIND_UNLISTED:
      console.log("📋 Step 1: Finding unlisted/private videos in your liked videos...\n");
      success = runCommand("node find-unlisted.js", "Finding unlisted videos");
      
      if (success && fs.existsSync(FILES.unlistedVideos)) {
        const videos = JSON.parse(fs.readFileSync(FILES.unlistedVideos, "utf8"));
        console.log(`\n✅ Found ${videos.length} unlisted/private videos`);
        markStepComplete(state, STEPS.FIND_UNLISTED);
      } else {
        console.error("\n❌ Failed to find unlisted videos");
        process.exit(1);
      }
      break;
      
    case STEPS.FIND_ALTERNATIVES:
      console.log("🔍 Step 2: Searching for public alternatives...\n");
      console.log("⚠️  This may take multiple days due to API quota limits");
      console.log("    The script will save progress and can be resumed\n");
      
      success = runCommand("node find-alternatives.js", "Searching for alternatives");
      
      if (fs.existsSync(FILES.alternatives)) {
        const alternatives = JSON.parse(fs.readFileSync(FILES.alternatives, "utf8"));
        const unlisted = JSON.parse(fs.readFileSync(FILES.unlistedVideos, "utf8"));
        
        if (alternatives.length === unlisted.length) {
          const found = alternatives.filter(v => v.alternativeUrl).length;
          console.log(`\n✅ Search complete! Found ${found}/${unlisted.length} alternatives`);
          markStepComplete(state, STEPS.FIND_ALTERNATIVES);
        } else {
          console.log(`\n⏸ Progress saved: ${alternatives.length}/${unlisted.length} videos processed`);
          console.log("   Run 'node recover' again tomorrow to continue\n");
          process.exit(0);
        }
      } else if (!success) {
        // Quota exceeded or other error
        console.log("\n⏸ Search interrupted (likely quota exceeded)");
        console.log("   Progress has been saved. Run 'node recover' again tomorrow\n");
        process.exit(0);
      }
      break;
      
    case STEPS.PROCESS_RESULTS:
      console.log("📊 Step 3: Processing results...\n");
      success = runCommand("node process-results.js", "Processing results");
      
      if (success && fs.existsSync(FILES.foundAlternatives)) {
        const found = JSON.parse(fs.readFileSync(FILES.foundAlternatives, "utf8"));
        console.log(`\n✅ Processed ${found.length} found alternatives`);
        markStepComplete(state, STEPS.PROCESS_RESULTS);
      } else {
        console.error("\n❌ Failed to process results");
        process.exit(1);
      }
      break;
      
    case STEPS.CREATE_PLAYLIST:
      console.log("🎵 Step 4: Creating YouTube Music playlist...\n");
      success = runCommand("node create-playlist.js", "Creating playlist");
      
      // Check if playlist was created (even partial success counts)
      if (success || fs.existsSync(FILES.playlistFailures)) {
        console.log("\n✅ Playlist creation attempted");
        markStepComplete(state, STEPS.CREATE_PLAYLIST);
        state.currentStep = STEPS.COMPLETE;
        saveState(state);
      } else {
        console.error("\n❌ Failed to create playlist");
        process.exit(1);
      }
      break;
  }
  
  // Print final summary
  console.log("\n");
  printSummary(state);
  
  // Check if more steps remain
  if (state.currentStep !== STEPS.COMPLETE) {
    console.log("🔄 More steps remaining. Run 'node recover' to continue.\n");
  } else {
    console.log("🎉 Recovery complete!\n");
    console.log("Next steps:");
    console.log("  1. Open the playlist URL (shown above)");
    console.log("  2. Like the videos manually from the playlist");
    console.log("  3. Check not-found.json for videos that couldn't be recovered\n");
  }
}

main().catch((err) => {
  console.error("\n❌ Unexpected error:", err);
  process.exit(1);
});
