// Process alternatives.json into two files:
// 1. found-alternatives.json - Videos with alternatives (liked.json format)
// 2. not-found.json - Videos without alternatives (with search results for debugging)

const fs = require('fs');

if (!fs.existsSync('alternatives.json')) {
  console.error('Error: alternatives.json not found');
  process.exit(1);
}

const results = JSON.parse(fs.readFileSync('alternatives.json', 'utf-8'));

console.log(`Processing ${results.length} results...\n`);

const found = [];
const notFound = [];

for (const item of results) {
  if (item.alternativeUrl) {
    // Has alternative - convert to liked.json format with new video info
    found.push({
      likedAt: item.likedAt,
      title: item.alternativeTitle,
      privacyStatus: 'public', // Alternatives are public
      duration: item.alternativeDuration,
      videoUrl: item.alternativeUrl,
      // Keep original info for reference
      originalTitle: item.title,
      originalUrl: item.videoUrl,
      originalPrivacyStatus: item.privacyStatus
    });
  } else {
    // No alternative found - include search results for debugging
    notFound.push({
      likedAt: item.likedAt,
      title: item.title,
      privacyStatus: item.privacyStatus,
      duration: item.duration,
      videoUrl: item.videoUrl,
      // Include search results so you can manually review
      searchResults: item.searchResults || []
    });
  }
}

// Save found alternatives
fs.writeFileSync('found-alternatives.json', JSON.stringify(found, null, 2), 'utf-8');
console.log(`✓ Found: ${found.length} videos with alternatives`);
console.log(`  Saved to: found-alternatives.json`);

// Save not found
fs.writeFileSync('not-found.json', JSON.stringify(notFound, null, 2), 'utf-8');
console.log(`\n✗ Not found: ${notFound.length} videos without alternatives`);
console.log(`  Saved to: not-found.json`);
console.log(`  (includes search results for manual review)`);

// Summary
console.log(`\n${"=".repeat(80)}`);
console.log(`SUMMARY:`);
console.log(`  Total processed: ${results.length}`);
console.log(`  Found alternatives: ${found.length} (${Math.round(found.length/results.length*100)}%)`);
console.log(`  Not found: ${notFound.length} (${Math.round(notFound.length/results.length*100)}%)`);
console.log(`${"=".repeat(80)}\n`);

// Show not found list
if (notFound.length > 0) {
  console.log('Videos without alternatives:');
  notFound.forEach((v, i) => {
    const candidates = v.searchResults.length;
    console.log(`  ${i + 1}. "${v.title}" (${candidates} search results found)`);
  });
  console.log();
}
