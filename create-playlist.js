const fs = require("fs");
const { google } = require("googleapis");

require("dotenv").config();

const CLIENT_ID = process.env.ID_CLIENT || process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.SECRET_CLIENT || process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI = process.env.REDIRECT_URI || process.env.GOOGLE_REDIRECT_URI || "http://localhost:3000/oauth2/callback";
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || process.env.GOOGLE_ACCESS_TOKEN;
const REFRESH_TOKEN = process.env.REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN;

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("Missing client credentials. Set ID_CLIENT/SECRET_CLIENT (or GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET).");
  process.exit(1);
}

if (!ACCESS_TOKEN && !REFRESH_TOKEN) {
  console.error("Missing tokens. Set ACCESS_TOKEN/REFRESH_TOKEN (or GOOGLE_ACCESS_TOKEN/GOOGLE_REFRESH_TOKEN).");
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);

oauth2.setCredentials({
  ...(ACCESS_TOKEN ? { access_token: ACCESS_TOKEN } : {}),
  ...(REFRESH_TOKEN ? { refresh_token: REFRESH_TOKEN } : {}),
});

const youtube = google.youtube({ version: "v3", auth: oauth2 });

async function createPlaylist() {
  try {
    // Load found alternatives
    const foundAlternatives = JSON.parse(
      fs.readFileSync("found-alternatives.json", "utf8")
    );

    console.log(`\n📋 Creating playlist with ${foundAlternatives.length} videos...\n`);

    // Create the playlist
    const playlistResponse = await youtube.playlists.insert({
      part: ["snippet", "status"],
      requestBody: {
        snippet: {
          title: "Recovered YouTube Music Liked Videos",
          description: `Recovered alternatives for ${foundAlternatives.length} unlisted/private videos from my YouTube Music library. Original videos were liked between 2019-2025.`,
        },
        status: {
          privacyStatus: "private", // or "public" or "unlisted"
        },
      },
    });

    const playlistId = playlistResponse.data.id;
    console.log(`✅ Created playlist: "${playlistResponse.data.snippet.title}"`);
    console.log(`   Playlist ID: ${playlistId}`);
    console.log(`   URL: https://www.youtube.com/playlist?list=${playlistId}\n`);

    // Add videos to playlist
    let addedCount = 0;
    let failedCount = 0;
    const failed = [];

    for (let i = 0; i < foundAlternatives.length; i++) {
      const video = foundAlternatives[i];
      
      // Extract video ID from URL
      const videoId = video.videoUrl.match(/[?&]v=([^&]+)/)?.[1];
      
      if (!videoId) {
        console.log(`❌ [${i + 1}/${foundAlternatives.length}] Invalid URL: ${video.title}`);
        failedCount++;
        failed.push({ title: video.title, reason: "Invalid URL" });
        continue;
      }

      try {
        await youtube.playlistItems.insert({
          part: ["snippet"],
          requestBody: {
            snippet: {
              playlistId: playlistId,
              resourceId: {
                kind: "youtube#video",
                videoId: videoId,
              },
            },
          },
        });

        addedCount++;
        console.log(`✅ [${i + 1}/${foundAlternatives.length}] Added: ${video.title}`);

        // Small delay to avoid rate limiting
        if ((i + 1) % 10 === 0) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }

      } catch (error) {
        failedCount++;
        failed.push({ 
          title: video.title, 
          videoId: videoId,
          reason: error.message 
        });
        console.log(`❌ [${i + 1}/${foundAlternatives.length}] Failed: ${video.title}`);
        console.log(`   Error: ${error.message}`);
      }
    }

    // Summary
    console.log("\n" + "=".repeat(80));
    console.log("SUMMARY:");
    console.log(`  Playlist created: ${playlistResponse.data.snippet.title}`);
    console.log(`  Playlist URL: https://www.youtube.com/playlist?list=${playlistId}`);
    console.log(`  Videos added: ${addedCount}/${foundAlternatives.length}`);
    console.log(`  Failed: ${failedCount}`);
    console.log("=".repeat(80));

    if (failed.length > 0) {
      console.log("\nFailed videos:");
      failed.forEach((f, i) => {
        console.log(`  ${i + 1}. ${f.title}`);
        console.log(`     Reason: ${f.reason}`);
      });
      
      // Save failed items
      fs.writeFileSync(
        "playlist-failures.json",
        JSON.stringify(failed, null, 2)
      );
      console.log("\n💾 Failed videos saved to: playlist-failures.json");
    }

    console.log("\n✨ Done! You can now like the videos manually from the playlist.\n");

  } catch (error) {
    console.error("❌ Error:", error.message);
    if (error.errors) {
      console.error("Details:", error.errors);
    }
    process.exit(1);
  }
}

createPlaylist();
