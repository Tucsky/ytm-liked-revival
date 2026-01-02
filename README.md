# YouTube Music Recovery Tool

Recover unlisted/private videos from your YouTube Music liked videos library by finding public alternatives.

## The Problem

**TL;DR**: YouTube Music silently loses ~1% of your liked songs every year due to videos becoming unlisted. This tool recovers them.

### What's Happening

If you've been using YouTube Music for years, you've likely lost hundreds of tracks from your liked playlist without realizing it. Here's why:

**The Core Issue**: Likes are tied to specific video IDs, not to stable track identities. When a video becomes unlisted or private:
- ❌ The like disappears completely from your playlist
- ❌ No "unavailable" marker is shown
- ❌ No automatic migration to equivalent tracks
- ❌ No warning or notification
- ❌ The track just silently vanishes

**Why This Happens**:
- Early YouTube Music relied heavily on auto-generated "Topic" uploads
- Later, when official uploads were added or catalogs were redistributed, original videos were unlisted
- New users never see this problem, but long-term users slowly lose their musical history
- Your taste profile gets corrupted as the algorithm thinks you never liked those tracks

**Real Impact**: After 7+ years of using YouTube Music, ~10% of a library can be unlisted. That's hundreds of songs you've lost, with no trace they ever existed in your playlist.

**Example**: A user with 1,400 liked songs discovered:
- 136 videos became unlisted (9.7% of library)
- Lost over multiple years (~1-2% per year)
- Most were early "Topic" uploads later replaced by official versions
- Zero notification or indication this was happening
- Many songs still exist on the platform, just under different video IDs

**The emotional impact**:
- You scroll through your liked playlist and something feels... wrong
- You remember liking certain tracks but can't find them
- Your taste profile is corrupted (algorithm thinks you never liked those tracks)
- Years of musical memory slowly vanish
- You wonder if you imagined liking them in the first place (you didn't)

### What This Tool Does

1. ✅ Finds all unlisted/private videos in your liked playlist
2. ✅ Searches YouTube for public alternatives (same song, different upload)
3. ✅ Uses smart matching (title + duration) to find the right version
4. ✅ Creates a playlist with recovered tracks
5. ✅ Achieves ~95% recovery rate

This tool lets you reclaim your musical history.

### The Root Cause (Technical)

YouTube Music's architecture has a fundamental flaw for long-term users:

**Likes are tied to video IDs, not track identities.**

When YouTube Music first launched, it relied heavily on auto-generated "Topic" channel uploads. As the platform matured:
1. Record labels added official uploads
2. Content was redistributed across channels
3. Catalogs were consolidated
4. Original videos were unlisted or made private

**What should happen**: Your like should migrate to the new official version.  
**What actually happens**: Your like dies with the video. No migration, no warning, no trace.

This is why:
- 🔴 New users don't experience this problem (they like official uploads from the start)
- 🔴 Long-term users slowly lose their library (early likes pointed to now-unlisted videos)
- 🔴 The longer you've used YouTube Music, the more you've lost

**What YouTube Music should do**:
- Migrate likes to equivalent official uploads automatically
- Show "unavailable" tracks in the UI (like Spotify does)
- Give users a way to manually re-associate lost tracks
- Notify users when liked tracks become unavailable

**What they actually do**: Nothing. Your musical history just quietly erodes.

This tool is a workaround until YouTube fixes the underlying issue.

### Why Multiple Days?

**YouTube API Quota Limits**: The YouTube Data API has a daily quota of 10,000 units that resets at midnight Pacific Time.

**What uses quota**:
- Finding unlisted videos: ~100 units total
- Searching for each alternative: ~100 units per video
- Creating playlist + adding videos: ~50 units per video

**For 136 unlisted videos**:
- Day 1: Find unlisted videos (~100 units) ✅
- Day 2-4: Search alternatives (100 units × ~35 videos/day) ⏳
- Day 5: Create playlist and add videos (~6,250 units) ✅

**Why can't it do everything at once?**
- Searching for 136 videos = ~13,600 units
- Daily quota = 10,000 units
- Math doesn't work! 😅

**The tool handles this automatically**:
- Saves progress after each video
- Detects quota errors
- Resumes exactly where it left off
- You just run `node recover` daily until done

**If you only have a few unlisted videos** (say, 10-20), it might finish in a single day!

## Features

- ✅ **Resumable**: Can be run over multiple days (respects API quota limits)
- ✅ **Progress tracking**: Saves state after each step
- ✅ **Incremental caching**: Never loses search results
- ✅ **Smart matching**: 95%+ success rate with title + duration scoring
- ✅ **Automatic auth**: Updates tokens in .env automatically
- ✅ **One command**: Just run `node recover` repeatedly until done

## Prerequisites

1. **Node.js** (v14 or higher)
2. **Google Cloud Project** with YouTube Data API v3 enabled
3. **OAuth 2.0 credentials** (Client ID and Secret)

## Setup

### 1. Install Dependencies

```bash
npm install googleapis dotenv
```

### 2. Get Google OAuth Credentials

1. Go to [Google Cloud Console](https://console.cloud.google.com/)
2. Create a new project (or use existing)
3. Enable **YouTube Data API v3**
4. Create **OAuth 2.0 Client ID** credentials:
   - Application type: Desktop app
   - Download the JSON credentials
5. Note your Client ID and Client Secret

### 3. Configure Environment

Create a `.env` file in the project root:

```env
# OAuth credentials (from Google Cloud Console)
ID_CLIENT=your_client_id_here
SECRET_CLIENT=your_client_secret_here
REDIRECT_URI=http://localhost:3000/oauth2/callback

# Cutoff date (ISO 8601 format)
# Only process videos liked after this date
CUTOFF_DATE=2019-08-27T00:00:00.000Z

# Optional: delay between API requests (milliseconds)
REQUEST_DELAY_MS=500
```

**Important**: The `CUTOFF_DATE` determines how far back to search. Adjust this to your needs.

**Note**: You don't need to add ACCESS_TOKEN or REFRESH_TOKEN manually - the recovery script will handle authentication automatically on first run.

## Usage

### Simple Workflow

Just run this command and follow the prompts:

```bash
node recover
```

On first run (or when tokens expire), it will:
1. Show you an authentication URL
2. Ask you to visit it and authorize
3. Request the authorization code
4. Save tokens to .env automatically
5. Proceed with recovery

After authentication, just keep running `node recover` daily until complete.

### What Happens Each Day

**Day 1**: Authenticates (if needed) and finds all unlisted videos (fast, ~1 minute)
```
node recover
# 🔐 Authentication required
# [Follow prompts to authorize]
# ✅ Authentication successful!
# Run 'node recover' again to continue

node recover
# ✅ Found 136 unlisted/private videos
# 🔄 More steps remaining. Run 'node recover' to continue.
```

**Day 2-4**: Searches for alternatives (quota limited, ~100 videos/day)
```
node recover
# ⏸ Progress saved: 98/136 videos processed
# Run 'node recover' again tomorrow to continue
```

**Day 5**: Completes search and creates playlist
```
node recover
# ✅ Search complete! Found 129/136 alternatives
# ✅ Playlist created: https://youtube.com/playlist?list=...
# 🎉 Recovery complete!
```

### Manual Step-by-Step (Advanced)

If you want to run individual steps:

```bash
# Step 1: Find unlisted videos
node find-unlisted.js
# Output: unlisted-videos.json

# Step 2: Search for alternatives (resumable)
node find-alternatives.js
# Output: alternatives.json, search-cache.json

# Step 3: Process results
node process-results.js
# Output: found-alternatives.json, not-found.json

# Step 4: Create playlist
node create-playlist.js
# Output: Creates YouTube playlist
```

## File Structure

### Configuration
- `.env` - Environment variables (credentials, cutoff date)
- `.recovery-state.json` - Progress tracking (auto-generated)

### Scripts
- `recover.js` - **Main script** (run this!)
- `auth.js` - Standalone authentication (optional, `recover.js` handles this)
- `find-unlisted.js` - Find unlisted/private videos
- `find-alternatives.js` - Search for alternatives (resumable)
- `process-results.js` - Split results into found/not-found
- `create-playlist.js` - Create YouTube playlist

### Data Files
- `unlisted-videos.json` - List of unlisted/private videos found
- `alternatives.json` - Search results for all videos
- `found-alternatives.json` - Successfully matched alternatives
- `not-found.json` - Videos without good matches (manual review)
- `search-cache.json` - Cached API responses (for quota efficiency)

### Utility Scripts
- `reprocess-cache.js` - Reprocess cached results with updated scoring (no API calls)
- `cache-stats.js` - Display cache statistics

## API Quota

YouTube Data API v3 has a daily quota of **10,000 units** (resets at midnight Pacific Time):

- Finding unlisted videos: ~100 units (one-time)
- Searching for alternatives: ~100 units **per video**
- Creating playlist: ~50 units per video

**Example timeline for 136 unlisted videos**:
- **Day 1**: Find 136 unlisted videos (~100 units)
- **Day 2**: Search for 35 alternatives (~3,500 units)
- **Day 3**: Search for 35 more (~3,500 units)
- **Day 4**: Search for 35 more (~3,500 units)
- **Day 5**: Search for remaining 31 + create playlist (~9,650 units)

**Total time**: 3-5 days depending on how many unlisted videos you have.

**Why not all at once?**  
136 videos × 100 units = 13,600 units > 10,000 daily quota ❌

**Good news**: The tool is fully resumable and handles quota limits automatically. Just run `node recover` daily!

## Troubleshooting

### "Missing CLIENT_ID or CLIENT_SECRET" error
Add your Google OAuth credentials to `.env` file.

### Authentication URL not working
Make sure you're logged into the correct Google account and have authorized the app.

### "Quota exceeded" error
This is normal! Wait until tomorrow (midnight Pacific Time) and run `node recover` again.

### Tokens expired
Just run `node recover` - it will detect expired tokens and re-authenticate automatically.

### Videos not matching correctly
- Check `not-found.json` for videos that couldn't be matched
- You can manually search for these on YouTube
- The tool achieves ~95% accuracy, some manual review is expected

### Starting over
Delete `.recovery-state.json` and run `node recover` again.

## How It Works

### 1. Finding Unlisted Videos
- Fetches your YouTube likes playlist
- Filters for videos with `privacyStatus != "public"`
- Filters for music videos (`categoryId == "10"`)
- Stops at the cutoff date

### 2. Searching for Alternatives
- For each unlisted video:
  - Searches YouTube with the title
  - Fetches details for top 10 results
  - Scores each result based on:
    - **Title similarity** (70% weight): Fuzzy matching with normalization
    - **Duration similarity** (30% weight): Duration must match within threshold
  - Selects best match if score meets threshold

### 3. Caching System
- All API responses are saved to `search-cache.json`
- If you need to tweak scoring, use `reprocess-cache.js` (no API calls)
- Cache survives crashes, quota errors, and interruptions

### 4. Creating Playlist
- Creates a private YouTube playlist
- Adds all found alternatives
- Handles quota gracefully (saves failures for manual retry)

## Success Rate

Based on real usage:
- **Total unlisted videos**: 136
- **Alternatives found**: 129 (95%)
- **Added to playlist**: 124 (91% - quota limited on last 5)
- **Not found**: 7 (5% - typos in titles, rare tracks, region-locked)

## Tips

1. **Set CUTOFF_DATE carefully**: Going back too far increases API usage
2. **Review not-found.json**: Some videos might be findable manually
3. **Keep search-cache.json**: It contains all API responses (valuable!)
4. **Use reprocess-cache.js**: Test scoring changes without burning quota

## Example .env

```env
# OAuth credentials
ID_CLIENT=123456789-abc123def456.apps.googleusercontent.com
SECRET_CLIENT=GOCSPX-abc123def456
REDIRECT_URI=http://localhost:3000/oauth2/callback

# Configuration
CUTOFF_DATE=2019-08-27T00:00:00.000Z
REQUEST_DELAY_MS=500

# Tokens (auto-filled by recover.js during authentication)
ACCESS_TOKEN=ya29.a0Aa7...
REFRESH_TOKEN=1//0h...
```

## License

MIT

## Credits

Created to recover a 7+ year YouTube Music library after discovering 10% of tracks had become unlisted/private.

## Support

If you encounter issues:
1. Check the error message
2. Review this README
3. Check `.recovery-state.json` to see current step
4. Delete state file to start over if needed

**Happy recovering! 🎵**
