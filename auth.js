const http = require("http");
const readline = require("readline");
const { google } = require("googleapis");

require("dotenv").config();

const CLIENT_ID = process.env.ID_CLIENT || process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.SECRET_CLIENT || process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI =
  process.env.REDIRECT_URI ||
  process.env.GOOGLE_REDIRECT_URI ||
  "http://localhost:3000/oauth2/callback";

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "Missing client credentials. Set ID_CLIENT/SECRET_CLIENT (or GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)."
  );
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI
);

const scopes = ["https://www.googleapis.com/auth/youtube"];

const authUrl = oauth2.generateAuthUrl({
  access_type: "offline",
  scope: scopes,
  prompt: "consent",
});

function updateEnvFile(tokens) {
  const fs = require("fs");
  const envPath = ".env";
  
  let envContent = "";
  if (fs.existsSync(envPath)) {
    envContent = fs.readFileSync(envPath, "utf8");
  }

  // Update or add ACCESS_TOKEN
  if (tokens.access_token) {
    if (envContent.includes("ACCESS_TOKEN=")) {
      envContent = envContent.replace(/ACCESS_TOKEN=.*/g, `ACCESS_TOKEN=${tokens.access_token}`);
    } else {
      envContent += `\nACCESS_TOKEN=${tokens.access_token}`;
    }
  }

  // Update or add REFRESH_TOKEN
  if (tokens.refresh_token) {
    if (envContent.includes("REFRESH_TOKEN=")) {
      envContent = envContent.replace(/REFRESH_TOKEN=.*/g, `REFRESH_TOKEN=${tokens.refresh_token}`);
    } else {
      envContent += `\nREFRESH_TOKEN=${tokens.refresh_token}`;
    }
  }

  fs.writeFileSync(envPath, envContent.trim() + "\n");
  console.log("\n✅ Tokens saved to .env");
}

function printTokens(tokens) {
  console.log("\n📝 Received tokens:");
  if (tokens.access_token) {
    console.log(`   ACCESS_TOKEN=${tokens.access_token.substring(0, 20)}...`);
  }
  if (tokens.refresh_token) {
    console.log(`   REFRESH_TOKEN=${tokens.refresh_token.substring(0, 20)}...`);
  } else {
    console.log(
      "   ⚠ No refresh token returned. Revoke access or re-run to force consent."
    );
  }
  
  updateEnvFile(tokens);
}

function startManualFlow() {
  console.log("Authorize this app by visiting this url:");
  console.log(authUrl);

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  rl.question("Enter the code from that page here: ", async (code) => {
    try {
      const { tokens } = await oauth2.getToken(code.trim());
      printTokens(tokens);
      rl.close();
    } catch (err) {
      console.error(err);
      rl.close();
      process.exit(1);
    }
  });
}

function startServerFlow() {
  let redirect;

  try {
    redirect = new URL(REDIRECT_URI);
  } catch (err) {
    console.error("Invalid REDIRECT_URI. Use --manual to paste a code instead.");
    process.exit(1);
  }

  const host = redirect.hostname;
  const port = redirect.port ? Number(redirect.port) : 0;
  const pathname = redirect.pathname || "/";
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);

  if (!localHosts.has(host)) {
    console.error(
      "REDIRECT_URI host must be localhost for the local server. Use --manual to paste a code instead."
    );
    process.exit(1);
  }

  if (!port) {
    console.error(
      "REDIRECT_URI must include a port, e.g. http://localhost:3000/oauth2/callback"
    );
    process.exit(1);
  }

  let handled = false;
  const server = http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || "", redirect.origin);

    if (reqUrl.pathname !== pathname) {
      res.statusCode = 404;
      res.end("Not found");
      return;
    }

    const error = reqUrl.searchParams.get("error");
    if (error) {
      res.statusCode = 400;
      res.end("Authorization failed. Check the terminal for details.");
      console.error(`OAuth error: ${error}`);
      return;
    }

    const code = reqUrl.searchParams.get("code");
    if (!code) {
      res.statusCode = 400;
      res.end("Missing code parameter.");
      return;
    }

    if (handled) {
      res.statusCode = 200;
      res.end("Already received the code. You can close this tab.");
      return;
    }

    handled = true;
    res.statusCode = 200;
    res.setHeader("Content-Type", "text/plain");
    res.end("Authorization received. You can close this tab.");

    try {
      const { tokens } = await oauth2.getToken(code.trim());
      printTokens(tokens);
    } catch (err) {
      console.error(err);
    } finally {
      server.close();
    }
  });

  server.on("error", (err) => {
    console.error(err);
    process.exit(1);
  });

  server.listen(port, host, () => {
    console.log("Authorize this app by visiting this url:");
    console.log(authUrl);
    console.log(`Waiting for redirect at ${REDIRECT_URI}`);
  });
}

const args = new Set(process.argv.slice(2));
if (args.has("--manual")) {
  startManualFlow();
} else {
  startServerFlow();
}
