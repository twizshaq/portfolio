import { unstable_cache } from "next/cache";

type CommitSearch = {
  total_count: number;
  incomplete_results: boolean;
  items: Array<{
    sha: string;
    author: { login: string } | null;
    repository: { private: boolean };
    commit: { author: { date: string } };
  }>;
};

const username = "twizshaq";
const pageSize = 100;
const maxPages = 10;

const getActivity = unstable_cache(async () => {
  const now = new Date();
  const since = new Date(now);
  since.setUTCDate(since.getUTCDate() - 349);
  const startDate = since.toISOString().slice(0, 10);
  const updatedAt = now.toISOString().slice(0, 10);
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  const signal = AbortSignal.timeout(9000);
  let truncated = false;

  for (let page = 1; page <= maxPages; page++) {
    const url = new URL("https://api.github.com/search/commits");
    url.search = new URLSearchParams({
      q: `author:${username} author-date:${startDate}..${updatedAt} is:public`,
      sort: "author-date",
      order: "desc",
      per_page: String(pageSize),
      page: String(page),
    }).toString();

    const response = await fetch(url, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "shaq-portfolio-activity",
      },
      signal,
    });

    if (!response.ok) throw new Error("GitHub search unavailable");
    const data = (await response.json()) as CommitSearch;
    if (data.incomplete_results || !Array.isArray(data.items)) {
      throw new Error("GitHub search returned incomplete data");
    }
    truncated ||= data.total_count > pageSize * maxPages;

    for (const item of data.items) {
      if (item.repository.private !== false || item.author?.login !== username || seen.has(item.sha)) continue;
      const day = item.commit.author.date.slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < startDate || day > updatedAt) continue;
      seen.add(item.sha);
      counts.set(day, (counts.get(day) ?? 0) + 1);
    }
    if (data.items.length < pageSize || page * pageSize >= data.total_count) break;
  }

  return { updatedAt, counts: Object.fromEntries(counts), truncated };
}, ["public-github-activity-v1"], { revalidate: 3600 });

export async function GET() {
  try {
    return Response.json(await getActivity(), {
      headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=3600" },
    });
  } catch {
    return Response.json({ error: "GitHub activity is unavailable right now." }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
