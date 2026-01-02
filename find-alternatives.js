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

// Cache configuration
const CACHE_FILE = 'search-cache.json';
const CACHE_TEMP_FILE = 'search-cache.json.tmp';
let searchCache = {};

// Load existing cache if available
if (fs.existsSync(CACHE_FILE)) {
  try {
    const cacheData = fs.readFileSync(CACHE_FILE, 'utf-8');
    searchCache = JSON.parse(cacheData);
    
    // Validate cache structure
    if (typeof searchCache !== 'object' || searchCache === null || Array.isArray(searchCache)) {
      console.warn('⚠ Invalid cache structure, resetting cache');
      searchCache = {};
    } else {
      console.log(`✓ Loaded ${Object.keys(searchCache).length} cached searches from ${CACHE_FILE}`);
    }
  } catch (e) {
    console.warn(`⚠ Failed to load cache: ${e.message}`);
    console.warn('  Starting with empty cache');
    searchCache = {};
  }
}

function saveCache() {
  try {
    // Atomic write: write to temp file first, then rename
    const cacheData = JSON.stringify(searchCache, null, 2);
    fs.writeFileSync(CACHE_TEMP_FILE, cacheData, 'utf-8');
    fs.renameSync(CACHE_TEMP_FILE, CACHE_FILE);
  } catch (e) {
    console.error(`⚠ Failed to save cache: ${e.message}`);
    // Don't throw - continue execution
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseDuration(isoDuration) {
  // Parse ISO 8601 duration (PT4M6S) to seconds
  const match = isoDuration.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  
  const hours = parseInt(match[1] || 0, 10);
  const minutes = parseInt(match[2] || 0, 10);
  const seconds = parseInt(match[3] || 0, 10);
  
  return hours * 3600 + minutes * 60 + seconds;
}

function normalizeTitle(title) {
  // Remove common suffixes and normalize
  let normalized = title.toLowerCase();
  
  // Remove common video-specific markers but preserve remixes, features, versions
  normalized = normalized
    // Remove "Official Audio/Video" type markers
    .replace(/\s*[\(\[]?\s*(official\s+)?(audio|video|music\s+video|lyric\s+video|visualizer|mv)(\s+official)?\s*[\)\]]?\s*$/i, '')
    .replace(/\s*\[\s*(official|audio|video|music video|lyric video|visualizer|mv)\s*\]/gi, '')
    // Remove "with lyrics", "360 reality audio" etc
    .replace(/\s*[\(\[]\s*(with\s+)?(lyrics?|letra|360\s+reality\s+audio|audio\s+only|alternate\s+mv)\s*[\)\]]/gi, '')
    // Remove topic channel markers
    .replace(/\s*-\s*topic\s*$/i, '')
    // Remove record labels in brackets like [Octopus Records], [DEP031], etc
    .replace(/\s*\[[A-Z0-9]+\]\s*/gi, ' ')
    // Strip "extended mix", "original mix", "club mix" etc for more flexible matching
    // BUT keep "remix" with artist name as that's important
    .replace(/\s*[\(\[]\s*(extended|original|club|radio)\s+(mix|version|edit)\s*[\)\]]/gi, '')
    // Remove (feat. X) variations for simpler matching - we'll compare base tracks
    .replace(/\s*[\(\[]?\s*(feat\.?|ft\.?|featuring|with)\s+[^\)\]]+[\)\]]?/gi, '')
    // Remove most punctuation (keep apostrophes in words like "don't")
    .replace(/[,;:!?"""'''`]/g, '')
    // Remove extra dots but keep apostrophes
    .replace(/\.+/g, '')
    // Normalize spaces around hyphens and remove extra spaces
    .replace(/\s*-\s*/g, ' - ')
    // Normalize multiple spaces
    .replace(/\s+/g, ' ')
    .trim();
  
  return normalized;
}

function extractArtistAndTrack(title) {
  // Extract artist and track from "Track - Artist" or "Artist - Track" format
  const parts = title.split('-').map(p => p.trim());
  if (parts.length >= 2) {
    return {
      part1: normalizeTitle(parts[0]),
      part2: normalizeTitle(parts[1]),
      full: normalizeTitle(title)
    };
  }
  return {
    part1: normalizeTitle(title),
    part2: '',
    full: normalizeTitle(title)
  };
}

function titleMatchScore(searchTitle, resultTitle) {
  const search = extractArtistAndTrack(searchTitle);
  const result = extractArtistAndTrack(resultTitle);
  
  // Helper function to check if two parts match (exactly or one contains the other)
  const partsMatch = (p1, p2) => {
    if (!p1 || !p2) return false;
    if (p1 === p2) return true;
    // One contains the other (for cases like "sugar (original mix)" vs "sugar")
    if (p1.includes(p2) || p2.includes(p1)) return true;
    return false;
  };
  
  // Reject AMVs (Anime Music Videos), tributes, covers, etc.
  const resultLower = resultTitle.toLowerCase();
  if (resultLower.includes('[amv]') || 
      resultLower.includes('(amv)') ||
      resultLower.includes('anime music video') ||
      (resultLower.includes('tribute') && !searchTitle.toLowerCase().includes('tribute')) ||
      (resultLower.includes('vs ') && resultLower.includes('one piece'))) {
    return 0;
  }
  
  // Exact match (normalized)
  if (search.full === result.full) return 100;
  
  // Both parts match (artist and track, any order)
  if (search.part1 && search.part2 && result.part1 && result.part2) {
    // Check both orderings with fuzzy matching
    if ((partsMatch(search.part1, result.part1) && partsMatch(search.part2, result.part2)) ||
        (partsMatch(search.part1, result.part2) && partsMatch(search.part2, result.part1))) {
      return 95;
    }
    
    // Check if one part matches
    const part1MatchesResult = partsMatch(search.part1, result.part1) || partsMatch(search.part1, result.part2);
    const part2MatchesResult = partsMatch(search.part2, result.part1) || partsMatch(search.part2, result.part2);
    
    if (part1MatchesResult || part2MatchesResult) {
      // If the non-matching part is very short (like "sl", "pj"), it's probably OK
      const nonMatchingParts = [
        !part1MatchesResult ? search.part1 : null,
        !part2MatchesResult ? search.part2 : null,
        !part1MatchesResult ? result.part1 : null,
        !part2MatchesResult ? result.part2 : null
      ].filter(p => p && p.length > 0);
      
      const hasShortPart = nonMatchingParts.some(p => p.length <= 4);
      
      if (hasShortPart) {
        return 85;
      }
      
      // Otherwise, it's risky - could be same artist, different track
      return 50;
    }
  }
  
  // Single-part search vs two-part result (or vice versa)
  if (search.part2 && !result.part2) {
    if (partsMatch(search.part1, result.part1) || partsMatch(search.part2, result.part1)) {
      return 90;
    }
  }
  
  if (!search.part2 && result.part1 && result.part2) {
    if (partsMatch(search.part1, result.part1) || partsMatch(search.part1, result.part2)) {
      return 90;
    }
  }
  
  // Single-part titles (no dash in either)
  if (!search.part2 && !result.part2) {
    if (partsMatch(search.part1, result.part1)) {
      return 95;
    }
  }
  
  // Contains but not exact
  if (result.full.includes(search.full) || search.full.includes(result.full)) {
    return 40;
  }
  
  return 0;
}

async function findAlternativeVideo(title, originalDuration) {
  const originalSeconds = parseDuration(originalDuration);
  
  // Check cache first
  const cacheKey = `${title}|${originalDuration}`;
  let candidates = [];
  
  if (searchCache[cacheKey]) {
    console.log(`  [CACHE HIT] Using cached results for "${title}"`);
    candidates = searchCache[cacheKey];
  } else {
    console.log(`  [CACHE MISS] Fetching from API for "${title}"`);
    
    try {
      // Search for the video by title
      const searchRes = await youtube.search.list({
        part: ["snippet"],
        q: title,
        type: ["video"],
        maxResults: 10,
        videoCategoryId: "10", // Music category
      });

      if (!searchRes.data.items || searchRes.data.items.length === 0) {
        // Cache the empty result too
        searchCache[cacheKey] = [];
        saveCache();
        return null;
      }

      // Get video IDs from search results
      const videoIds = searchRes.data.items
        .map(item => item.id?.videoId)
        .filter(Boolean);

      if (videoIds.length === 0) {
        searchCache[cacheKey] = [];
        saveCache();
        return null;
      }

      // Fetch full details for these videos
      const detailsRes = await youtube.videos.list({
        part: ["snippet", "contentDetails", "status"],
        id: videoIds.join(","),
        maxResults: 10,
      });

      // Filter for public videos only
      candidates = detailsRes.data.items?.filter(
        video => video.status?.privacyStatus === "public"
      ) ?? [];
      
      // Cache the raw API response immediately (before processing)
      searchCache[cacheKey] = candidates;
      saveCache();
      
    } catch (apiError) {
      // Log API errors but don't cache failures
      console.error(`  ⚠ API Error: ${apiError.message}`);
      
      // Check if it's a quota error
      if (apiError.message?.includes('quota') || 
          apiError.code === 403 ||
          apiError.errors?.[0]?.reason === 'quotaExceeded') {
        console.error(`  ⚠ QUOTA EXCEEDED - stopping to preserve cache`);
        // Save cache one final time
        saveCache();
        throw new Error('YouTube API quota exceeded');
      }
      
      // For other API errors, return null but don't cache
      console.error(`  ⚠ Skipping this video due to API error`);
      return null;
    }
  }

  if (candidates.length === 0) {
    return null;
  }

  // Score each candidate and collect all alternatives
  const scoredCandidates = [];

  for (const video of candidates) {
    const resultTitle = video.snippet?.title ?? "";
    const duration = video.contentDetails?.duration ?? "";
    const durationSeconds = parseDuration(duration);
    const durationDiff = Math.abs(durationSeconds - originalSeconds);
    
    // Title match score (0-100)
    const titleScore = titleMatchScore(title, resultTitle);
    
    // Duration score (0-100)
    let durationScore = 0;
    if (durationDiff <= 3) durationScore = 100;
    else if (durationDiff <= 10) durationScore = 80;
    else if (durationDiff <= 30) durationScore = 50;
    
    // Combined score: title is more important (70%) than duration (30%)
    const combinedScore = (titleScore * 0.7) + (durationScore * 0.3);
    
    scoredCandidates.push({
      videoId: video.id,
      title: resultTitle,
      channelTitle: video.snippet?.channelTitle ?? "",
      duration: duration,
      url: `https://www.youtube.com/watch?v=${video.id}`,
      titleScore,
      durationScore,
      combinedScore,
      durationDiff,
    });
  }

  // Sort by combined score
  scoredCandidates.sort((a, b) => b.combinedScore - a.combinedScore);

  // Return top match if it meets threshold, plus all candidates for debugging
  const bestMatch = scoredCandidates[0];
  const meetsThreshold = bestMatch && bestMatch.titleScore >= 70 && bestMatch.durationScore >= 50;

  return {
    best: meetsThreshold ? {
      videoId: bestMatch.videoId,
      title: bestMatch.title,
      channelTitle: bestMatch.channelTitle,
      duration: bestMatch.duration,
      url: bestMatch.url,
    } : null,
    allCandidates: scoredCandidates.map(c => ({
      title: c.title,
      channel: c.channelTitle,
      url: c.url,
      titleScore: Math.round(c.titleScore),
      durationScore: Math.round(c.durationScore),
      combinedScore: Math.round(c.combinedScore),
      durationDiff: c.durationDiff,
    })),
  };
}

function parseArgs(argv) {
  const args = argv.slice(2);
  let inPath = "";
  let outPath = "";

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];

    if (arg === "--in") {
      inPath = args[i + 1] || "";
      i += 1;
    } else if (arg === "--out") {
      outPath = args[i + 1] || "";
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node find-alternatives.js [--in path] [--out path]");
      console.log("  --in   Input JSON file with unlisted videos (default: unlisted-videos.json)");
      console.log("  --out  Output JSON file with alternatives (default: alternatives.json)");
      process.exit(0);
    }
  }

  if (!inPath) {
    inPath = "unlisted-videos.json";
  }

  if (!outPath) {
    outPath = "alternatives.json";
  }

  return { inPath, outPath };
}

async function main() {
  const { inPath, outPath } = parseArgs(process.argv);

  // Read existing liked videos
  if (!fs.existsSync(inPath)) {
    console.error(`Input file not found: ${inPath}`);
    console.error("Run 'node index.js' first to generate the liked videos list.");
    process.exit(1);
  }

  let videos;
  try {
    videos = JSON.parse(fs.readFileSync(inPath, "utf-8"));
  } catch (e) {
    console.error(`Failed to parse input file ${inPath}: ${e.message}`);
    process.exit(1);
  }

  console.log(`✓ Loaded ${videos.length} unlisted videos from ${inPath}`);

  // Load existing results if output file exists (for resuming)
  let results = [];
  let startIndex = 0;
  
  if (fs.existsSync(outPath)) {
    try {
      results = JSON.parse(fs.readFileSync(outPath, "utf-8"));
      startIndex = results.length;
      console.log(`✓ Resuming from video ${startIndex + 1}/${videos.length}...`);
    } catch (e) {
      console.error(`⚠ Failed to parse existing output file: ${e.message}`);
      console.error(`  Starting fresh (old file backed up as ${outPath}.backup)`);
      fs.renameSync(outPath, `${outPath}.backup`);
      results = [];
      startIndex = 0;
    }
  }

  let foundCount = results.filter(r => r.alternativeUrl).length;
  let notFoundCount = results.filter(r => !r.alternativeUrl).length;

  console.log(`\nStarting search...`);
  console.log(`  Found so far: ${foundCount}`);
  console.log(`  Not found: ${notFoundCount}`);
  console.log(`  Remaining: ${videos.length - startIndex}`);
  console.log(`  Request delay: ${REQUEST_DELAY_MS || 1000}ms\n`);

  // Graceful shutdown handler
  let shutdownRequested = false;
  
  process.on('SIGINT', () => {
    console.log('\n\n⚠ Interrupt signal received, saving progress...');
    shutdownRequested = true;
  });

  for (let i = startIndex; i < videos.length; i++) {
    // Check for shutdown request
    if (shutdownRequested) {
      console.log(`\n⚠ Graceful shutdown at video ${i + 1}/${videos.length}`);
      console.log(`✓ Cache saved with ${Object.keys(searchCache).length} entries`);
      console.log(`✓ Progress saved to ${outPath}`);
      console.log(`  Found alternatives: ${foundCount}`);
      console.log(`  Not found: ${notFoundCount}`);
      console.log(`  Remaining: ${videos.length - i}`);
      console.log(`\nRun the command again to resume from where you left off.`);
      process.exit(0);
    }

    const video = videos[i];
    const progress = `[${i + 1}/${videos.length}]`;
    
    console.log(`${progress} Searching for alternative: ${video.title}`);
    
    try {
      const alternative = await findAlternativeVideo(video.title, video.duration);
      
      if (alternative && alternative.best) {
        console.log(`${progress} ✓ Found: ${alternative.best.title}`);
        foundCount++;
      } else {
        console.log(`${progress} ✗ Not found`);
        notFoundCount++;
      }

      results.push({
        ...video,
        ...(alternative && alternative.best ? {
          alternativeUrl: alternative.best.url,
          alternativeTitle: alternative.best.title,
          alternativeChannel: alternative.best.channelTitle,
          alternativeDuration: alternative.best.duration,
        } : {}),
        // Always include all candidates for debugging
        searchResults: alternative ? alternative.allCandidates : [],
      });

      // Save progress after each video (atomic write)
      try {
        const tempOutPath = `${outPath}.tmp`;
        fs.writeFileSync(tempOutPath, JSON.stringify(results, null, 2), 'utf-8');
        fs.renameSync(tempOutPath, outPath);
      } catch (writeError) {
        console.error(`⚠ Failed to save progress: ${writeError.message}`);
        // Continue anyway - we have the data in memory
      }

      // Rate limiting: add delay after each search to avoid quota issues
      // Default to 1 second if not specified to be safe
      const delayMs = REQUEST_DELAY_MS || 1000;
      if (i < videos.length - 1) {
        await sleep(delayMs);
      }
    } catch (err) {
      console.error(`${progress} ⚠ Error: ${err.message}`);
      
      // Save current progress before handling error
      try {
        const tempOutPath = `${outPath}.tmp`;
        fs.writeFileSync(tempOutPath, JSON.stringify(results, null, 2), 'utf-8');
        fs.renameSync(tempOutPath, outPath);
      } catch (writeError) {
        console.error(`⚠ Failed to save progress: ${writeError.message}`);
      }
      
      // Save cache one final time
      saveCache();
      
      console.log(`\n⚠ Stopped at video ${i + 1}/${videos.length}`);
      console.log(`✓ Progress saved to ${outPath}`);
      console.log(`✓ Cache saved with ${Object.keys(searchCache).length} entries`);
      console.log(`  Found alternatives: ${foundCount}`);
      console.log(`  Not found: ${notFoundCount}`);
      console.log(`  Remaining: ${videos.length - i - 1}`);
      
      if (err.message.includes('quota')) {
        console.log(`\n⚠ QUOTA EXCEEDED - Wait until quota resets or use new OAuth credentials`);
        console.log(`  All search results cached - you can use reprocess-cache.js to test scoring`);
      }
      
      console.log(`\nRun the command again to resume from where you left off.`);
      process.exit(1);
    }
  }

  // Final save
  saveCache();

  console.log(`\n${"=".repeat(80)}`);
  console.log(`✓ COMPLETE - Wrote ${results.length} items to ${outPath}`);
  console.log(`✓ Cache contains ${Object.keys(searchCache).length} searches`);
  console.log(`  Found alternatives: ${foundCount}`);
  console.log(`  Not found: ${notFoundCount}`);
  console.log(`${"=".repeat(80)}`);
}

main().catch((err) => {
  console.error(`\n❌ Fatal error: ${err.message}`);
  console.error(err.stack);
  
  // Try to save cache on fatal error
  try {
    saveCache();
    console.log(`✓ Cache saved before exit`);
  } catch (e) {
    console.error(`⚠ Could not save cache: ${e.message}`);
  }
  
  process.exit(1);
});
