const fs = require("fs");
const { google } = require("googleapis");

require("dotenv").config();

const CLIENT_ID = process.env.ID_CLIENT || process.env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = process.env.SECRET_CLIENT || process.env.GOOGLE_CLIENT_SECRET;
const REDIRECT_URI =
  process.env.REDIRECT_URI ||
  process.env.GOOGLE_REDIRECT_URI ||
  "http://localhost:3000/oauth2/callback";
const ACCESS_TOKEN = process.env.ACCESS_TOKEN || process.env.GOOGLE_ACCESS_TOKEN;
const REFRESH_TOKEN = process.env.REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN;
const REQUEST_DELAY_MS =
  Number.parseInt(process.env.REQUEST_DELAY_MS || "0", 10) || 0;
const CUTOFF_DATE = process.env.CUTOFF_DATE || "2019-08-27T00:00:00.000Z";

if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error(
    "Missing client credentials. Set ID_CLIENT/SECRET_CLIENT (or GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET)."
  );
  process.exit(1);
}

if (!ACCESS_TOKEN && !REFRESH_TOKEN) {
  console.error(
    "Missing tokens. Set ACCESS_TOKEN/REFRESH_TOKEN (or GOOGLE_ACCESS_TOKEN/GOOGLE_REFRESH_TOKEN)."
  );
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(
  CLIENT_ID,
  CLIENT_SECRET,
  REDIRECT_URI
);

oauth2.setCredentials({
  ...(ACCESS_TOKEN ? { access_token: ACCESS_TOKEN } : {}),
  ...(REFRESH_TOKEN ? { refresh_token: REFRESH_TOKEN } : {}),
});

const youtube = google.youtube({ version: "v3", auth: oauth2 });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getLikesPlaylistId() {
  const res = await youtube.channels.list({
    part: ["contentDetails"],
    mine: true,
  });

  const ch = res.data.items?.[0];
  const likesId = ch?.contentDetails?.relatedPlaylists?.likes;
  if (!likesId) throw new Error("No likes playlist id found");
  return likesId;
}

async function fetchVideoDetails(videoIds) {
  const details = new Map();

  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    if (batch.length === 0) continue;

    const res = await youtube.videos.list({
      part: ["snippet", "contentDetails", "topicDetails", "status"],
      id: batch.join(","),
      maxResults: 50,
    });

    for (const video of res.data.items ?? []) {
      if (!video.id) continue;
      details.set(video.id, {
        title: video.snippet?.title ?? "",
        channelTitle: video.snippet?.channelTitle ?? "",
        categoryId: video.snippet?.categoryId ?? "",
        duration: video.contentDetails?.duration ?? "",
        topicDetails: video.topicDetails ?? null,

        // NEW
        privacyStatus: video.status?.privacyStatus ?? null, // public | unlisted | private
        embeddable: video.status?.embeddable ?? null,
        regionRestriction: video.contentDetails?.regionRestriction ?? null,
      });

    }

    if (REQUEST_DELAY_MS) {
      await sleep(REQUEST_DELAY_MS);
    }
  }

  return details;
}

async function exportLikedVideos() {
  const likesId = await getLikesPlaylistId();

  let pageToken;
  const items = [];
  const cutoffTimestamp = new Date(CUTOFF_DATE).getTime();

  console.log(`Fetching videos liked after: ${CUTOFF_DATE} (timestamp: ${cutoffTimestamp})`);

  pagination: do {
    const res = await youtube.playlistItems.list({
      part: ["snippet", "contentDetails"],
      playlistId: likesId,
      maxResults: 50,
      pageToken,
    });

    for (const it of res.data.items ?? []) {
      const videoId = it.contentDetails?.videoId;
      // The playlist item publish date is the like timestamp.
      const likedAt = it.snippet?.publishedAt;
      const title = it.snippet?.title ?? "";


      if (videoId && likedAt) {
        const ts = +new Date(likedAt);

        if (ts < cutoffTimestamp) {
          break pagination;
        }

        items.push({ videoId, likedAt, title });
      } else {
        console.warn("Skipping item with missing videoId or likedAt:", it);
      }
    }

    console.log(`Fetched ${items.length} liked videos...`);

    pageToken = res.data.nextPageToken ?? undefined;
    if (REQUEST_DELAY_MS) {
      await sleep(REQUEST_DELAY_MS);
    }
  } while (pageToken);

  const uniqueIds = Array.from(new Set(items.map((item) => item.videoId)));
  const details = await fetchVideoDetails(uniqueIds);

  const rows = [];
  
  for (const item of items) {
    const detail = details.get(item.videoId);
    
    // Early filter: only process music videos that aren't public
    if (detail?.categoryId !== '10' || detail?.privacyStatus === 'public') {
      continue;
    }
    
    const channelTitle = detail?.channelTitle ?? "";
    const artist = channelTitle.replace(/\s*-\s*Topic\s*$/i, "").trim();
    const baseTitle = detail?.title || item.title || "";
    const hasArtistInTitle =
      artist &&
      baseTitle.toLowerCase().includes(artist.toLowerCase());
    const titleWithArtist =
      artist && baseTitle
        ? hasArtistInTitle
          ? baseTitle
          : `${baseTitle} - ${artist}`
        : baseTitle || artist;
    
    rows.push({
      likedAt: item.likedAt,
      title: titleWithArtist,
      privacyStatus: detail?.privacyStatus ?? null,
      duration: detail?.duration ?? "",
      videoUrl: `https://www.youtube.com/watch?v=${item.videoId}`,
    });
  }

  return rows;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let outPath = "";

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--out") {
      outPath = args[i + 1] || "";
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node index.js [--out path]");
      process.exit(0);
    }
  }

  if (!outPath) {
    outPath = "unlisted-videos.json";
  }

  return { outPath };
}

async function main() {
  const { outPath } = parseArgs(process.argv);
  const rows = await exportLikedVideos();

  fs.writeFileSync(outPath, JSON.stringify(rows, null, 2));

  console.log(`\n✅ Wrote ${rows.length} unlisted videos to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
