"use client";

import { Squircle } from "@squircle-js/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import claudeCodeUsage from "@/public/claude-code-usage.json";
import codexUsage from "@/public/codex-usage.json";

type UsageSnapshot = {
  updatedAt: string;
  dailyUsageBuckets: Array<{
    startDate: string;
    tokens: number;
  }>;
  summary?: {
    peakDailyTokens?: number | null;
  };
};

type ActivityView = "tokens" | "github";

type GitHubActivity = { startDate: string; updatedAt: string; counts: Record<string, number> };

type UsageCell = {
  contributions: number;
  claudeCodeTokens: number;
  codexTokens: number;
  date: string;
  id: string;
  level: number;
  tokens: number;
};

type ActiveUsagePopup = UsageCell & {
  x: number;
  y: number;
};

const codexSnapshot = codexUsage as UsageSnapshot;
const claudeCodeSnapshot = claudeCodeUsage as UsageSnapshot;
const columnCount = 49;
const rowCount = 7;

// Use charcoal for zero tokens, then progressively brighter shades of the site pink.
// Apply each fill directly so it doesn't depend on generated CSS classes.
const levelColors = [
  "#161616", "#411127", "#601533",
  "#81193f", "#a31d4d", "#c6235d",
  "#e92770", "#ff297c", "#ff619f",
];

const githubLevelColors = [
  "#161616", "#0e3020", "#11452b", "#175735", "#1a6b3d",
  "#207f47", "#2b9b56", "#40b76e", "#65d78c",
];

const views = [
  { id: "tokens", label: "AI Tokens" },
  { id: "github", label: "GitHub Activity" },
] as const;

const contributionsFormatter = new Intl.NumberFormat("en");

function formatContributions(count: number) {
  return `${contributionsFormatter.format(count)} ${count === 1 ? "contribution" : "contributions"}`;
}

const monthFormatter = new Intl.DateTimeFormat("en", {
  month: "short",
  timeZone: "UTC",
});

const longMonthFormatter = new Intl.DateTimeFormat("en", {
  month: "short",
  timeZone: "UTC",
});

const compactTokenFormatter = new Intl.NumberFormat("en", {
  maximumFractionDigits: 1,
  notation: "compact",
});

function getOrdinalSuffix(day: number) {
  const lastTwoDigits = day % 100;

  if (lastTwoDigits >= 11 && lastTwoDigits <= 13) {
    return "th";
  }

  switch (day % 10) {
    case 1:
      return "st";
    case 2:
      return "nd";
    case 3:
      return "rd";
    default:
      return "th";
  }
}

function formatDisplayDate(value: string) {
  const date = parseDate(value);
  const month = longMonthFormatter.format(date);
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();

  return `${month} ${day}${getOrdinalSuffix(day)}, ${year}`;
}

function formatTokenUsage(tokens: number) {
  return `${compactTokenFormatter.format(tokens)} ${tokens === 1 ? "token" : "tokens"}`;
}

function parseDate(value: string) {
  return new Date(`${value}T00:00:00.000Z`);
}

function formatDate(date: Date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date: Date, days: number) {
  const nextDate = new Date(date);
  nextDate.setUTCDate(nextDate.getUTCDate() + days);
  return nextDate;
}

function startOfWeek(date: Date) {
  return addDays(date, -date.getUTCDay());
}

function getUsageByDate(snapshot: UsageSnapshot) {
  return new Map(
    snapshot.dailyUsageBuckets.map((bucket) => [
      bucket.startDate,
      Math.max(0, bucket.tokens),
    ]),
  );
}

function getLevel(tokens: number, peakTokens: number) {
  if (tokens <= 0 || peakTokens <= 0) {
    return 0;
  }

  // Spread lower counts across more shades so peak days don't flatten the grid.
  const intensity = Math.sqrt(Math.min(1, tokens / peakTokens));
  return Math.max(1, Math.ceil(intensity * (levelColors.length - 1)));
}

function buildCells(github?: GitHubActivity): UsageCell[] {
  const codexByDate = getUsageByDate(codexSnapshot);
  const claudeCodeByDate = getUsageByDate(claudeCodeSnapshot);
  const allDates = new Set([...codexByDate.keys(), ...claudeCodeByDate.keys()]);
  const peakTokens = Math.max(
    0,
    ...[...allDates].map(
      (date) => (codexByDate.get(date) ?? 0) + (claudeCodeByDate.get(date) ?? 0),
    ),
  );
  const latestDate = parseDate(
    github?.updatedAt ?? [codexSnapshot.updatedAt, claudeCodeSnapshot.updatedAt].sort().at(-1)!,
  );
  const peakContributions = Math.max(0, ...Object.values(github?.counts ?? {}));
  const lastWeek = startOfWeek(latestDate);
  const gridStart = github
    ? startOfWeek(parseDate(github.startDate))
    : addDays(lastWeek, -(columnCount - 1) * rowCount);
  const numberOfColumns = Math.round((lastWeek.getTime() - gridStart.getTime()) / (7 * 86_400_000)) + 1;

  return Array.from({ length: numberOfColumns * rowCount }, (_, index) => {
    const column = Math.floor(index / rowCount);
    const row = index % rowCount;
    const date = formatDate(addDays(gridStart, column * rowCount + row));
    const codexTokens = codexByDate.get(date) ?? 0;
    const claudeCodeTokens = claudeCodeByDate.get(date) ?? 0;
    const tokens = codexTokens + claudeCodeTokens;

    const contributions = github?.counts[date] ?? 0;

    return {
      contributions,
      claudeCodeTokens,
      codexTokens,
      date,
      id: `${github ? "github" : "daily"}-${date}`,
      level: github ? getLevel(contributions, peakContributions) : getLevel(tokens, peakTokens),
      tokens,
    };
  });
}

function buildMonthLabels(cells: UsageCell[]): string[] {
  return cells
    .filter((_, index) => index % rowCount === 0)
    .map((cell, index, columns) => {
      const month = monthFormatter.format(parseDate(cell.date));
      const previousMonth =
        index > 0 ? monthFormatter.format(parseDate(columns[index - 1].date)) : null;

      return index === 0 || month === previousMonth ? "" : month;
    })
    .filter(Boolean);
}

const tokenCells = buildCells();

export function TokenUsageGrid() {
  const [view, setView] = useState<ActivityView>("tokens");
  const [github, setGithub] = useState<GitHubActivity>();
  const [githubLoading, setGithubLoading] = useState(false);
  const [githubError, setGithubError] = useState(false);
  const tabRefs = useRef<Partial<Record<ActivityView, HTMLButtonElement | null>>>({});
  const [activePopup, setActivePopup] = useState<ActiveUsagePopup | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [edgeMask, setEdgeMask] = useState<string>();
  const isGitHub = view === "github";
  const activityAvailable = !isGitHub || Boolean(github);
  const cells = isGitHub && github ? buildCells(github) : tokenCells;
  const monthLabels = buildMonthLabels(cells);
  const contributionTotal = cells.reduce((total, cell) => total + cell.contributions, 0);

  async function loadGitHub() {
    if (githubLoading) return;
    setGithubLoading(true);
    setGithubError(false);
    try {
      const response = await fetch("/api/github-activity");
      if (!response.ok) throw new Error("GitHub unavailable");
      setGithub((await response.json()) as GitHubActivity);
    } catch {
      setGithubError(true);
    } finally {
      setGithubLoading(false);
    }
  }

  function selectTab(next: ActivityView) {
    setActivePopup(null);
    setView(next);
    if (next === "github" && !github && !githubLoading) void loadGitHub();
  }

  function handleTabKeys(event: KeyboardEvent<HTMLButtonElement>) {
    let next: ActivityView;
    if (event.key === "Home") next = "tokens";
    else if (event.key === "End") next = "github";
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      next = view === "tokens" ? "github" : "tokens";
    } else return;
    event.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  }

  useEffect(() => {
    const scroller = scrollRef.current;
    const content = scroller?.firstElementChild;
    if (!scroller || !content) return;

    function updateEdges() {
      if (!scroller) return;
      const overflow = scroller.scrollWidth - scroller.clientWidth;
      // The grid starts at the right edge, so scrolling left gives a negative offset.
      const offset = -scroller.scrollLeft;
      const fadeLeft = overflow - offset > 1;
      const fadeRight = offset > 1 && overflow > 1;
      const leftEdge = fadeLeft ? "transparent, black 16px" : "black";
      const rightEdge = fadeRight ? "black calc(100% - 16px), transparent" : "black";

      setEdgeMask(fadeLeft || fadeRight ? `linear-gradient(to right, ${leftEdge}, ${rightEdge})` : undefined);
    }

    const observer = new ResizeObserver(updateEdges);
    observer.observe(scroller);
    observer.observe(content);
    scroller.addEventListener("scroll", updateEdges, { passive: true });
    updateEdges();

    return () => {
      observer.disconnect();
      scroller.removeEventListener("scroll", updateEdges);
    };
  }, [activityAvailable, view]);

  function showPopup(cell: UsageCell, element: HTMLElement) {
    const rect = element.getBoundingClientRect();

    setActivePopup({
      ...cell,
      x: rect.left + rect.width / 2,
      y: rect.top,
    });
  }

  function handlePointerEnter(
    cell: UsageCell,
    event: PointerEvent<HTMLButtonElement>,
  ) {
    // Only trigger hover state for pointing devices (e.g. physical mice)
    if (event.pointerType === "mouse") {
      showPopup(cell, event.currentTarget);
    }
  }

  function handlePointerLeave(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === "mouse") {
      setActivePopup(null);
    }
  }

  return (
    <section className="mt-20 w-[800px] max-w-[90vw]">
      <div className="mt-6">
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
          <h2 className="text-[1.45rem] font-semibold leading-none text-strong">
            Activity
          </h2>
          <div role="tablist" aria-label="Activity type" className="inline-flex gap-1 rounded-full border border-line p-1">
            {views.map(({ id, label }) => (
              <button
                key={id}
                ref={(element) => { tabRefs.current[id] = element; }}
                id={`activity-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={view === id}
                aria-controls={`activity-panel-${id}`}
                tabIndex={view === id ? 0 : -1}
                onClick={() => selectTab(id)}
                onKeyDown={handleTabKeys}
                className={`rounded-full px-3 py-2 text-xs font-semibold whitespace-nowrap transition-colors outline-offset-2 focus-visible:outline-2 sm:px-4 sm:text-sm ${
                  view === id ? "bg-button text-button-text" : "text-subtle hover:bg-strong/10 hover:text-strong"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div
          hidden
          id={`activity-panel-${isGitHub ? "tokens" : "github"}`}
          role="tabpanel"
          aria-labelledby={`activity-tab-${isGitHub ? "tokens" : "github"}`}
        />
        <div
          key={view}
          id={`activity-panel-${view}`}
          role="tabpanel"
          aria-labelledby={`activity-tab-${view}`}
        >
          {activityAvailable ? (
            <div
              ref={scrollRef}
              className="token-scrollbar-hidden mt-7 overflow-x-auto pb-1"
              dir="rtl"
              style={{ maskImage: edgeMask, WebkitMaskImage: edgeMask }}
            >
              <div className="w-max" dir="ltr">
                <div className="grid grid-flow-col grid-rows-7 gap-[7px]">
                  {cells.map((cell) => (
                    <button
                      id={cell.id}
                      key={cell.id}
                      type="button"
                      aria-describedby={
                        activePopup?.id === cell.id ? `${cell.id}-popup` : undefined
                      }
                      aria-label={isGitHub
                        ? `${formatDisplayDate(cell.date)}: ${formatContributions(cell.contributions)}`
                        : `${formatDisplayDate(cell.date)}: Codex ${formatTokenUsage(
                        cell.codexTokens,
                      )}, Claude Code ${formatTokenUsage(
                        cell.claudeCodeTokens,
                      )}, total ${formatTokenUsage(cell.tokens)}`}
                      className="group h-4 w-4 cursor-default touch-manipulation rounded-[4px] border-0 bg-transparent p-0 focus-visible:outline-1"
                      onPointerEnter={(event) => handlePointerEnter(cell, event)}
                      onPointerLeave={handlePointerLeave}
                      onFocus={(event) => showPopup(cell, event.currentTarget)}
                      onBlur={() => setActivePopup(null)}
                      onClick={(event) => showPopup(cell, event.currentTarget)}
                      onKeyDown={(event) => { if (event.key === "Escape") setActivePopup(null); }}
                    >
                      <Squircle
                        aria-hidden="true"
                        className="h-4 w-4 transition duration-150 group-hover:ring-1 group-hover:ring-strong/0"
                        style={{ backgroundColor: (isGitHub ? githubLevelColors : levelColors)[cell.level] }}
                        cornerRadius={4}
                        cornerSmoothing={1}
                        height={16}
                        width={16}
                      />
                    </button>
                  ))}
                </div>

                <div
                  className="mt-4 grid text-center text-[1rem] font-medium leading-none text-faint"
                  style={{
                    gridTemplateColumns: `repeat(${monthLabels.length}, minmax(0, 1fr))`,
                  }}
                >
                  {monthLabels.map((month, index) => (
                    <span
                      key={`${index}-${month}`}
                      className="min-w-0"
                    >
                      {month}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-7 flex min-h-40 items-center text-sm text-subtle">
              {githubError ? (
                <p role="status">
                  GitHub activity couldn’t load.{" "}
                  <button type="button" className="underline underline-offset-4" onClick={() => void loadGitHub()}>Try again</button>
                </p>
              ) : (
                <p role="status">Loading GitHub activity…</p>
              )}
            </div>
          )}
          {isGitHub && github ? (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-subtle">
              <p>
                {formatContributions(contributionTotal)} in the past year
                <span className="block text-xs text-subtle">Matches your GitHub profile, including any private activity you choose to show.</span>
              </p>
              <a href="https://github.com/twizshaq" className="text-strong underline underline-offset-4">
                View on GitHub ↗
              </a>
            </div>
          ) : null}
        </div>
      </div>

      {activePopup ? (
        <div
          id={`${activePopup.id}-popup`}
          role="tooltip"
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[calc(100%+0.7rem)] rounded-[16px] border border-line bg-popover px-3 py-2 text-left shadow-[0_14px_40px_var(--shadow)]"
          style={{ left: activePopup.x, top: activePopup.y }}
        >
          <p className="whitespace-nowrap text-[0.82rem] font-semibold leading-none text-strong">
            {formatDisplayDate(activePopup.date)}
          </p>
          {isGitHub ? (
            <p className="mt-2.5 whitespace-nowrap text-[0.78rem] text-subtle">
              {formatContributions(activePopup.contributions)}
            </p>
          ) : (
            <dl className="mt-2.5 grid grid-cols-[auto_auto] gap-x-4 gap-y-1.5 whitespace-nowrap text-[0.78rem] leading-none">
              <dt className="text-subtle">Codex</dt>
              <dd className="text-right tabular-nums text-subtle">
                {formatTokenUsage(activePopup.codexTokens)}
              </dd>
              <dt className="text-subtle">Claude Code</dt>
              <dd className="text-right tabular-nums text-subtle">
                {formatTokenUsage(activePopup.claudeCodeTokens)}
              </dd>
              <dt className="mt-0.5 border-t border-line pt-1.5 font-semibold text-strong">
                Total
              </dt>
              <dd className="mt-0.5 border-t border-line pt-1.5 text-right font-semibold tabular-nums text-strong">
                {formatTokenUsage(activePopup.tokens)}
              </dd>
            </dl>
          )}
        </div>
      ) : null}
    </section>
  );
}
