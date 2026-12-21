import { unstable_cache } from "next/cache";

const graphUrl = "https://github.com/users/twizshaq/contributions";
const dayInMs = 86_400_000;

function attribute(tag: string, name: string) {
  return tag.match(new RegExp(`\\s${name}="([^"]+)"`))?.[1];
}

function parseContributionCalendar(html: string) {
  // Read only the anonymous day totals GitHub already shows signed out.
  const datesById = new Map<string, string>();
  for (const [tag] of html.matchAll(/<td\b[^>]*>/gi)) {
    const id = attribute(tag, "id");
    const date = attribute(tag, "data-date");
    if (id?.startsWith("contribution-day-component-") && date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
      datesById.set(id, date);
    }
  }

  const counts: Record<string, number> = {};
  for (const [, tag, label] of html.matchAll(/(<tool-tip\b[^>]*>)([^<]*)<\/tool-tip>/gi)) {
    const id = attribute(tag, "for");
    const date = id && datesById.get(id);
    const count = label.trim().match(/^(No|[\d,]+) contributions? on\b/i)?.[1];
    if (!date || !count) continue;
    const amount = count.toLowerCase() === "no" ? 0 : Number(count.replaceAll(",", ""));
    if (Number.isSafeInteger(amount) && amount >= 0) counts[date] = amount;
  }

  const dates = Object.keys(counts).sort();
  // Don't show a smaller total if GitHub changes the markup or returns only part of the graph.
  if (dates.length < 365 || dates.length > 367 || datesById.size !== dates.length ||
    dates.some((date, index) => index > 0 && Date.parse(date) - Date.parse(dates[index - 1]) !== dayInMs)) {
    throw new Error("GitHub contribution calendar is incomplete");
  }

  return { startDate: dates[0], updatedAt: dates[dates.length - 1], counts };
}

const getActivity = unstable_cache(async () => {
  const response = await fetch(graphUrl, {
    headers: { "Accept-Language": "en-US,en;q=0.9" },
    signal: AbortSignal.timeout(9000),
  });
  if (!response.ok) throw new Error("GitHub contribution calendar is unavailable");
  return parseContributionCalendar(await response.text());
}, ["public-github-contribution-calendar-v2"], { revalidate: 3600 });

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
