import { execSync } from 'child_process';
import { readFileSync } from 'fs';

const GITHUB_TOKEN = process.env.GITHUB_TOKEN;
const NODE_URL = process.env.RUSTCHAIN_NODE_URL || 'http://50.28.86.153:8099';
const OWNER = 'Scottcjn';
const REPO = 'rustchain-bounties';

function gh(args) {
  return execSync(`gh ${args}`, {
    env: { ...process.env, GH_TOKEN: GITHUB_TOKEN, GITHUB_TOKEN },
    encoding: 'utf8'
  }).trim();
}

function api(endpoint) {
  const { execSync: _exec } = require('child_process');
  const cmd = `curl -s -H "Authorization: token ${GITHUB_TOKEN}" -H "Accept: application/vnd.github.v3+json" https://api.github.com${endpoint}`;
  return JSON.parse(execSync(cmd, { encoding: 'utf8' }));
}

async function verifyComment(comment) {
  const body = comment.body || '';
  const author = comment.user?.login;
  
  // Detect claim keywords
  const isClaim = /@(Scottcjn|chenzhizhuan)|Claiming|Wallet:|Stars:|GitHub:| bounty/i.test(body);
  if (!isClaim) return;

  console.log(`Verifying claim from @${author}...`);
  
  const checks = [];
  
  // 1. Follow check
  try {
    const followingRes = execSync(
      `curl -s -o /dev/null -w "%{http_code}" -H "Authorization: token ${GITHUB_TOKEN}" \
       "https://api.github.com/users/${author}/following/${OWNER}"`,
      { encoding: 'utf8' }
    );
    const follows = followingRes === '204';
    checks.push({ name: `Follows @${OWNER}`, result: follows ? '✅ Yes' : '❌ No' });
  } catch { checks.push({ name: `Follows @${OWNER}`, result: '⚠️ Error' }); }

  // 2. Star count
  try {
    const starred = execSync(
      `curl -s -H "Authorization: token ${GITHUB_TOKEN}" \
       "https://api.github.com/users/${author}/starred?per_page=100&page=1" | \
       python3 -c "import sys,json; stars=json.load(sys.stdin); print(len([s for s in stars if s['owner']['login']=='${OWNER}']))" 2>/dev/null || echo "0"`,
      { encoding: 'utf8' }
    ).trim();
    checks.push({ name: `${OWNER} repos starred`, result: starred || '0' });
  } catch { checks.push({ name: `${OWNER} repos starred`, result: '⚠️ Error' }); }

  // 3. Extract wallet
  const walletMatch = body.match(/(?:wallet|miner.?id)[:\s]*([A-Za-z0-9_-]+)/i);
  if (walletMatch) {
    const wallet = walletMatch[1];
    checks.push({ name: `Wallet \`${wallet}\``, result: `✅ Found (check node)` });
  } else {
    checks.push({ name: 'Wallet', result: '⚠️ Not found in comment' });
  }

  // 4. Extract URLs
  const urlMatch = body.match(/https?:\/\/[^\s]+/);
  if (urlMatch) {
    const url = urlMatch[0];
    try {
      const urlStatus = execSync(`curl -s -o /dev/null -w "%{http_code}" "${url}"`, { encoding: 'utf8' }).trim();
      const live = urlStatus.startsWith('2');
      checks.push({ name: 'Article link', result: live ? `✅ Live (${urlStatus})` : `❌ Dead (${urlStatus})` });
    } catch { checks.push({ name: 'Article link', result: '⚠️ Error checking' }); }
  }

  // Build verification comment
  const tableRows = checks.map(c => `| ${c.name} | ${c.result} |`).join('\n');
  const verifyComment = `## Automated Verification for @${author}

| Check | Result |
|-------|--------|
${tableRows}

_Verified by bounty-verification-bot_`;

  // Post comment
  const issueNum = parseInt(process.env.GITHUB_REF?.split('/')[2] || '0');
  if (issueNum > 0) {
    try {
      execSync(`gh issue comment ${issueNum} --body "${verifyComment.replace(/"/g, '\\"')}"`, {
        env: { ...process.env, GH_TOKEN: GITHUB_TOKEN, GITHUB_TOKEN }
      });
      console.log('Verification comment posted');
    } catch (e) {
      console.log('Could not post comment:', e.message);
    }
  }
}

// Main
const eventPath = process.env.GITHUB_EVENT_PATH;
const event = JSON.parse(readFileSync(eventPath, 'utf8'));
if (event.action === 'created') {
  verifyComment(event.comment);
}
