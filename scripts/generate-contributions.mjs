import fs from 'node:fs';
import path from 'node:path';

const ORG = process.env.GITHUB_ORG || 'hiailabs';
const TOKEN = process.env.GH_TOKEN || '';
const OUT_FILE = 'profile/contributions.svg';

const headers = {
	Accept: 'application/vnd.github+json',
	'User-Agent': `${ORG}-contribution-graph`,
	...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

async function fetchJson(url) {
	const res = await fetch(url, { headers });
	if (!res.ok) {
		throw new Error(`GitHub API ${res.status} on ${url}`);
	}
	return res.json();
}

async function getAllOrgRepos() {
	const repos = [];
	for (let page = 1; page <= 10; page++) {
		const batch = await fetchJson(
			`https://api.github.com/orgs/${ORG}/repos?type=all&per_page=100&page=${page}`,
		);
		repos.push(...batch.filter((r) => !r.fork));
		if (batch.length < 100) break;
	}
	return repos;
}

async function countRepoCommits(repoName, sinceIso, dailyCounts) {
	for (let page = 1; page <= 20; page++) {
		const url = `https://api.github.com/repos/${ORG}/${repoName}/commits?since=${encodeURIComponent(sinceIso)}&per_page=100&page=${page}`;
		const res = await fetch(url, { headers });
		if (res.status === 409 || res.status === 404) break; // empty repo
		if (!res.ok) throw new Error(`Commits API ${res.status} on ${repoName}`);
		const commits = await res.json();
		if (!Array.isArray(commits) || commits.length === 0) break;

		for (const c of commits) {
			const dateStr = (c.commit?.author?.date || c.commit?.committer?.date || '').slice(0, 10);
			if (dateStr) {
				dailyCounts.set(dateStr, (dailyCounts.get(dateStr) || 0) + 1);
			}
		}
		if (commits.length < 100) break;
	}
}

function getLevel(count, maxCount) {
	if (count <= 0) return 0;
	if (maxCount <= 4) return Math.min(4, count);
	const ratio = count / maxCount;
	if (ratio <= 0.25) return 1;
	if (ratio <= 0.5) return 2;
	if (ratio <= 0.75) return 3;
	return 4;
}

function renderSvg(dailyCounts) {
	const today = new Date();
	today.setUTCHours(0, 0, 0, 0);

	// Align start date to Sunday 52 weeks ago (53 columns total)
	const start = new Date(today);
	start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay());

	const cells = [];
	const monthLabels = [];
	const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

	let totalCommits = 0;
	let maxCount = 0;
	let lastMonth = -1;

	const cursor = new Date(start);
	let col = 0;
	while (cursor <= today) {
		const row = cursor.getUTCDay();
		const iso = cursor.toISOString().slice(0, 10);
		const count = dailyCounts.get(iso) || 0;
		totalCommits += count;
		if (count > maxCount) maxCount = count;

		if (row === 0 && cursor.getUTCMonth() !== lastMonth) {
			lastMonth = cursor.getUTCMonth();
			monthLabels.push({ col, label: months[lastMonth] });
		}

		cells.push({ col, row, iso, count });

		cursor.setUTCDate(cursor.getUTCDate() + 1);
		if (cursor.getUTCDay() === 0) col += 1;
	}

	const cellSize = 11;
	const gap = 3;
	const step = cellSize + gap;
	const padX = 16;
	const padTop = 44;
	const cols = col + 1;
	const width = padX * 2 + cols * step - gap;
	const height = padTop + 7 * step - gap + 28;

	const rects = cells
		.map(({ col: c, row: r, iso, count }) => {
			const x = padX + c * step;
			const y = padTop + r * step;
			const lvl = getLevel(count, maxCount);
			return `<rect class="c l${lvl}" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2"><title>${iso}: ${count} commit${count === 1 ? '' : 's'}</title></rect>`;
		})
		.join('\n    ');

	const monthTexts = monthLabels
		.map(({ col: c, label }) => {
			const x = padX + c * step;
			return `<text class="m" x="${x}" y="${padTop - 8}">${label}</text>`;
		})
		.join('\n    ');

	const legendY = height - 12;
	const legendX = width - padX - 118;

	return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${ORG} commit activity: ${totalCommits} commits in the last year">
  <style>
    .bg { fill: #ffffff; stroke: #e4e4e7; }
    .title { font: 600 12px ui-monospace, SFMono-Regular, Menlo, monospace; fill: #09090b; }
    .m { font: 400 10px ui-sans-serif, system-ui, -apple-system, sans-serif; fill: #71717a; }
    .l0 { fill: #ebedf0; }
    .l1 { fill: #9be9a8; }
    .l2 { fill: #40c463; }
    .l3 { fill: #30a14e; }
    .l4 { fill: #216e39; }
    @media (prefers-color-scheme: dark) {
      .bg { fill: #0d1117; stroke: #27272a; }
      .title { fill: #fafafa; }
      .m { fill: #a1a1aa; }
      .l0 { fill: #161b22; }
      .l1 { fill: #0e4429; }
      .l2 { fill: #006d32; }
      .l3 { fill: #26a641; }
      .l4 { fill: #39d353; }
    }
  </style>
  <rect class="bg" x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="6" />
  <text class="title" x="${padX}" y="22">${ORG.toUpperCase()} · ${totalCommits.toLocaleString('en-US')} COMMITS IN THE LAST YEAR</text>
  ${monthTexts}
  ${rects}
  <text class="m" x="${legendX}" y="${legendY}">Less</text>
  <rect class="l0" x="${legendX + 26}" y="${legendY - 9}" width="10" height="10" rx="2" />
  <rect class="l1" x="${legendX + 39}" y="${legendY - 9}" width="10" height="10" rx="2" />
  <rect class="l2" x="${legendX + 52}" y="${legendY - 9}" width="10" height="10" rx="2" />
  <rect class="l3" x="${legendX + 65}" y="${legendY - 9}" width="10" height="10" rx="2" />
  <rect class="l4" x="${legendX + 78}" y="${legendY - 9}" width="10" height="10" rx="2" />
  <text class="m" x="${legendX + 93}" y="${legendY}">More</text>
</svg>
`;
}

async function main() {
	const since = new Date();
	since.setUTCDate(since.getUTCDate() - 371);
	const sinceIso = since.toISOString();

	const repos = await getAllOrgRepos();
	const dailyCounts = new Map();

	for (const repo of repos) {
		await countRepoCommits(repo.name, sinceIso, dailyCounts);
	}

	fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
	fs.writeFileSync(OUT_FILE, renderSvg(dailyCounts), 'utf8');
	console.log(`Generated ${OUT_FILE} from ${repos.length} repositories.`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
