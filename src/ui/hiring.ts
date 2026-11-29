/**
 * Smart "Who Is Hiring?" detector, structured job-post parser, filter/sorter, and Markdown exporter.
 * Pure and DOM-free so it runs in both the browser and unit tests with zero overhead on non-hiring pages.
 */

import type { Comment, Story } from '../hn/types';

export type HiringKind = 'hiring' | 'seeking' | 'freelance';
export type WorkMode = 'remote' | 'hybrid' | 'onsite';
export type JobSort = 'hn' | 'newest' | 'salary' | 'replies';
export type JobTriageView = 'active' | 'saved' | 'applied' | 'hidden';

export type JobListing = {
  id: number;
  comment: Comment;
  replies: Comment[];
  company: string;
  headline: string;
  location: string | null;
  workModes: WorkMode[];
  visa: boolean;
  salary: string | null;
  /** Rough annual USD-equivalent upper bound for sorting "Salary listed first". */
  salaryScore: number | null;
  stacks: string[];
  applyUrl: string | null;
  email: string | null;
  excerpt: string;
  searchText: string;
  timestamp: number;
};

export type JobFilter = {
  query: string;
  workMode: WorkMode | 'all';
  hasSalary: boolean;
  visa: boolean;
  stack: string | null;
  triage: JobTriageView;
  sort: JobSort;
};

export const DEFAULT_JOB_FILTER: JobFilter = {
  query: '',
  workMode: 'all',
  hasSalary: false,
  visa: false,
  stack: null,
  triage: 'active',
  sort: 'hn',
};

/** Detect monthly Hacker News hiring threads with high precision. */
export const detectHiringThread = (story: Pick<Story, 'title' | 'by'>): HiringKind | null => {
  const title = story.title.trim();
  if (/^ask hn:\s*who is hiring\b/i.test(title)) return 'hiring';
  if (/^ask hn:\s*who wants to be hired\b/i.test(title)) return 'seeking';
  if (/^ask hn:\s*freelancer\?/i.test(title)) return 'freelance';
  if (story.by?.toLowerCase() === 'whoishiring') {
    if (/wants to be hired/i.test(title)) return 'seeking';
    if (/freelancer/i.test(title)) return 'freelance';
    if (/hiring/i.test(title)) return 'hiring';
  }
  return null;
};

// ---- HTML -> structured lines & links (pure, zero DOM dependency) ------------------------------------

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#x27;': "'",
  '&#39;': "'",
  '&#x2F;': '/',
  '&nbsp;': ' ',
};

const decodeEntities = (s: string): string =>
  s
    .replace(/&(?:amp|lt|gt|quot|nbsp|#x27|#39|#x2F);/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));

const stripTags = (html: string): string => decodeEntities(html.replace(/<[^>]+>/g, ''));

/** Split HN's `<p>`-separated `.commtext` HTML into trimmed plain-text lines. */
const extractLines = (html: string): string[] => {
  const withBreaks = html
    .replace(/<\/p>/gi, '\n')
    .replace(/<p\b[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/pre>/gi, '\n');
  return stripTags(withBreaks)
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
};

const ATS_HOST = /(?:ashbyhq|greenhouse|lever|workable|rippling|bamboohr|smartrecruiters|recruitee|breezy|wellfound|ycombinator\.com\/companies|jobs\.|careers\.)/i;

/** Pull outbound http(s) hrefs from HN comment HTML, preferring career/ATS links. */
const extractApplyUrl = (html: string): string | null => {
  const urls: string[] = [];
  const re = /href="([^"]+)"/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const raw = decodeEntities(m[1]!).trim();
    if (!/^https?:\/\//i.test(raw)) continue;
    if (/^https?:\/\/news\.ycombinator\.com/i.test(raw)) continue;
    if (!urls.includes(raw)) urls.push(raw);
  }
  if (urls.length === 0) return null;
  return urls.find((u) => ATS_HOST.test(u) || /\/(?:jobs|careers|apply|hiring|openings)\b/i.test(u)) ?? urls[0]!;
};

/** Extract recruiter/candidate contact email, including common `[at]` / `(at)` obfuscation. */
const extractEmail = (plain: string): string | null => {
  const direct = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.exec(plain);
  if (direct) return direct[0];
  const obfuscated =
    /\b([A-Za-z0-9._%+-]+)\s*(?:\[at\]|\(at\)|<at>)\s*([A-Za-z0-9.-]+)\s*(?:\[dot\]|\(dot\)|\.)\s*([A-Za-z]{2,})\b/i.exec(plain);
  if (obfuscated) return `${obfuscated[1]}@${obfuscated[2]}.${obfuscated[3]}`;
  return null;
};

// ---- Salary, Work Mode, Location & Tech Stack heuristics ---------------------------------------------

const CURRENCY_MULT: Record<string, number> = { '$': 1, '€': 1.08, '£': 1.26, USD: 1, EUR: 1.08, GBP: 1.26, CAD: 0.74 };

const parseAmount = (numStr: string, hasK: boolean): number => {
  const n = Number(numStr.replace(/,/g, ''));
  if (!Number.isFinite(n)) return 0;
  return hasK ? n * 1000 : n;
};

/** Extract the clearest salary mention (e.g. `$160k–$210k`, `€95k`, `$180,000 - $220,000`). */
export const extractSalary = (text: string): { label: string; score: number } | null => {
  // Match ranges first: $150k - $220k, $160,000–$200,000, €85K-110K, £90k-£120k, 160k-200k USD
  const rangeRe =
    /([$€£])\s*(\d{2,3}(?:,\d{3})|\d{2,3}(?:\.\d+)?)\s*([kK])?\s*(?:-|–|—|to)\s*[$€£]?\s*(\d{2,3}(?:,\d{3})|\d{2,3}(?:\.\d+)?)\s*([kK])?/g;
  let m: RegExpExecArray | null;
  while ((m = rangeRe.exec(text)) !== null) {
    const sym = m[1]!;
    const hasK2 = Boolean(m[5]);
    const hasK1 = Boolean(m[3]) || (hasK2 && !m[2]!.includes(','));
    const lo = parseAmount(m[2]!, hasK1);
    const hi = parseAmount(m[4]!, hasK2 || (!m[4]!.includes(',') && hiLooksK(m[4]!, hasK1)));
    if (lo >= 30_000 && hi >= lo && hi <= 1_500_000) {
      const mult = CURRENCY_MULT[sym] ?? 1;
      const fmt = (v: number) => `${Math.round(v / 1000)}k`;
      return { label: `${sym}${fmt(lo)}–${sym}${fmt(hi)}`, score: Math.round(hi * mult) };
    }
  }

  // Single figure: $180k, $200,000, €90k, £110k (must be >= 35k to avoid Series A $20M or $500 stipend)
  const singleRe = /([$€£])\s*(\d{2,3}(?:,\d{3})|\d{2,3})\s*([kK])?(?!\s*[mMbB]\b)/g;
  while ((m = singleRe.exec(text)) !== null) {
    const sym = m[1]!;
    const hasK = Boolean(m[3]);
    if (!hasK && !m[2]!.includes(',')) continue;
    const val = parseAmount(m[2]!, hasK);
    if (val >= 35_000 && val <= 1_500_000) {
      const mult = CURRENCY_MULT[sym] ?? 1;
      return { label: `${sym}${Math.round(val / 1000)}k`, score: Math.round(val * mult) };
    }
  }

  // Suffix currency: 140k-180k USD / 90k EUR
  const suffixRe = /\b(\d{2,3})\s*[kK]\s*(?:(?:-|–|to)\s*(\d{2,3})\s*[kK]\s*)?(USD|EUR|GBP|CAD)\b/i;
  const sm = suffixRe.exec(text);
  if (sm) {
    const lo = Number(sm[1]) * 1000;
    const hi = sm[2] ? Number(sm[2]) * 1000 : lo;
    const cur = sm[3]!.toUpperCase();
    const mult = CURRENCY_MULT[cur] ?? 1;
    if (lo >= 35_000 && hi <= 1_500_000) {
      const label = sm[2] ? `${sm[1]}k–${sm[2]}k ${cur}` : `${sm[1]}k ${cur}`;
      return { label, score: Math.round(hi * mult) };
    }
  }
  return null;
};

const hiLooksK = (raw: string, loHadK: boolean) => loHadK && Number(raw) < 1000;

const detectWorkModes = (header: string, full: string): WorkMode[] => {
  const modes: WorkMode[] = [];
  const hay = `${header}\n${full.slice(0, 700)}`;
  // Guard against "no remote" / "not remote"
  const noRemote = /\b(?:no|not|non)[- ]remote\b/i.test(hay);
  if (!noRemote && /\bremote\b/i.test(hay)) modes.push('remote');
  if (/\bhybrid\b/i.test(hay)) modes.push('hybrid');
  if (/\b(?:on[- ]?site|in[- ]?person|in[- ]?office)\b/i.test(hay)) modes.push('onsite');
  return modes;
};

const detectVisa = (text: string): boolean => {
  if (/\bno\s+visa\b|\bcannot\s+sponsor\b|\bunable\s+to\s+sponsor\b|\bwithout\s+sponsorship\b/i.test(text)) return false;
  return /\bvisa\b|\bsponsor(?:ship)?\b|\bh-?1b\b|\bo-?1\b|\brelocat(?:e|ion)\b/i.test(text);
};

/** Curated tech stack matchers. Case-sensitive for short ambiguous names like `Go`, `C`, `R`. */
const STACK_PATTERNS: ReadonlyArray<[string, RegExp]> = [
  ['TypeScript', /\btypescript\b/i],
  ['JavaScript', /\bjavascript\b|\bnode\.?js\b/i],
  ['React', /\breact(?:\.js| native)?\b/i],
  ['Next.js', /\bnext\.?js\b/i],
  ['Python', /\bpython\b/i],
  ['Rust', /\brust\b/i],
  ['Go', /\bgolang\b|\bGo\b/],
  ['C++', /\bc\+\+/i],
  ['C', /(?:^|[\s,(/])C(?:\s*\/\s*C\+\+|[\s,)/.]|$)/],
  ['Java', /\bjava\b(?!script)/i],
  ['Kotlin', /\bkotlin\b/i],
  ['Swift', /\bswift\b/i],
  ['C#', /\bc#|\b\.net\b/i],
  ['Ruby', /\bruby\b|\brails\b/i],
  ['Elixir', /\belixir\b|\bphoenix\b/i],
  ['PHP', /\bphp\b|\blaravel\b/i],
  ['Zig', /\bzig\b/i],
  ['Postgres', /\bpostgres(?:ql)?\b/i],
  ['SQL', /\bsql(?:ite)?\b|\bmysql\b|\bclickhouse\b/i],
  ['Kubernetes', /\bkubernetes\b|\bk8s\b/i],
  ['Docker', /\bdocker\b/i],
  ['AWS', /\baws\b/i],
  ['GCP', /\bgcp\b|\bgoogle cloud\b/i],
  ['AI / ML', /\b(?:llm|llms|machine learning|deep learning|pytorch|cuda|ai\/ml|mlops|genai)\b/i],
  ['GraphQL', /\bgraphql\b/i],
  ['iOS', /\bios\b/i],
  ['Android', /\bandroid\b/i],
];

export const extractStacks = (text: string): string[] => {
  const found: string[] = [];
  for (const [label, re] of STACK_PATTERNS) {
    if (re.test(text)) found.push(label);
  }
  return found;
};

const WORK_ONLY =
  /^(?:remote|hybrid|on[- ]?site|in[- ]?person|full[- ]?time|part[- ]?time|contract|intern(?:ship)?|visa|worldwide|global|us|eu|uk)(?:\s*\([^)]{1,28}\))?(?:\s*[/,&+-]\s*(?:remote|hybrid|on[- ]?site|in[- ]?person|full[- ]?time|part[- ]?time|contract|visa|us|eu|uk|only|preferred|ok|friendly)(?:\s*\([^)]{1,28}\))?)*$/i;
const SALARY_ONLY = /^(?:[$€£]\s*\d|\d{2,3}k|competitive|salary|comp)/i;
const URL_ONLY = /^https?:\/\/|^[a-z0-9-]+\.(?:com|io|ai|dev|org|co|net|app|xyz)(?:\/\S*)?$/i;
const LOCATION_HINT =
  /\b(?:san francisco|sf|bay area|new york|nyc|manhattan|brooklyn|seattle|austin|boston|chicago|los angeles|la|denver|atlanta|miami|london|berlin|munich|paris|amsterdam|zurich|dublin|toronto|vancouver|montreal|singapore|tokyo|sydney|melbourne|bangalore|bengaluru|tel aviv|stockholm|madrid|barcelona|lisbon|prague|warsaw|usa?|united states|uk|europe|eu|canada|germany|france|uk|india|apac|emea|est|pst|cet|utc|gmt|worldwide|anywhere)\b/i;

const cleanHeaderToken = (s: string): string => s.replace(/\s+/g, ' ').replace(/^[-–—•·]+\s*/, '').trim();

/** Parse the first header line (`Company | Role | Location | Remote | Salary`) into structured fields. */
const parseHeaderLine = (
  firstLine: string,
  kind: HiringKind,
  fallbackAuthor: string,
): { company: string; headline: string; location: string | null } => {
  // Seeking threads often use "Location: ... / Remote: ... / Technologies: ..."
  if (kind === 'seeking') {
    const locMatch = /location:\s*([^|]+)/i.exec(firstLine);
    const title = firstLine.length > 96 ? `${firstLine.slice(0, 93)}…` : firstLine;
    return {
      company: fallbackAuthor || 'Candidate',
      headline: title,
      location: locMatch ? locMatch[1]!.trim().slice(0, 48) : null,
    };
  }

  const parts = firstLine
    .split(/\s*\|\s*/)
    .map(cleanHeaderToken)
    .filter(Boolean);

  if (parts.length >= 2) {
    // First segment is almost always Company (sometimes "Company (https://...)" or "Company - tagline")
    const rawCompany = parts[0]!.replace(/\s*\(https?:\/\/[^)]+\)\s*/gi, '').trim();
    const company = rawCompany.length > 60 ? `${rawCompany.slice(0, 57)}…` : rawCompany;

    let location: string | null = null;
    const roleParts: string[] = [];

    for (const seg of parts.slice(1)) {
      if (URL_ONLY.test(seg) || SALARY_ONLY.test(seg)) continue;
      if (WORK_ONLY.test(seg)) continue;
      if (!location && seg.length <= 56 && LOCATION_HINT.test(seg) && !/\b(?:engineer|developer|designer|manager|architect|scientist|lead|staff|senior|founding|cto|vp|head of|product)\b/i.test(seg)) {
        location = seg.replace(/\s*\((?:remote|hybrid|on[- ]?site)\)/gi, '').trim();
        continue;
      }
      roleParts.push(seg);
    }

    const headline = roleParts.join(' · ').slice(0, 140) || parts.slice(1).join(' · ').slice(0, 140);
    return { company: company || fallbackAuthor, headline, location };
  }

  // Fallback for posts without `|` delimiters
  const dashSplit = firstLine.split(/\s+[—–-]\s+/);
  if (dashSplit.length >= 2 && dashSplit[0]!.length <= 45) {
    return {
      company: dashSplit[0]!.trim(),
      headline: dashSplit.slice(1).join(' — ').slice(0, 140),
      location: null,
    };
  }
  return {
    company: firstLine.length <= 52 ? firstLine : `${firstLine.slice(0, 49)}…`,
    headline: '',
    location: null,
  };
};

/** Group top-level comments (`depth === 0`) with their replies and parse each into a JobListing. */
export const extractJobListings = (comments: readonly Comment[], kind: HiringKind): JobListing[] => {
  const listings: JobListing[] = [];
  let current: { root: Comment; replies: Comment[] } | null = null;
  const groups: Array<{ root: Comment; replies: Comment[] }> = [];

  for (const c of comments) {
    if (c.depth === 0) {
      if (current) groups.push(current);
      current = { root: c, replies: [] };
    } else if (current) {
      current.replies.push(c);
    }
  }
  if (current) groups.push(current);

  for (const { root, replies } of groups) {
    if (root.deleted || root.dead || !root.html.trim()) continue;
    const lines = extractLines(root.html);
    if (lines.length === 0) continue;

    const firstLine = lines[0]!;
    const fullText = lines.join('\n');
    const { company, headline, location: headerLoc } = parseHeaderLine(firstLine, kind, root.by);
    const workModes = detectWorkModes(firstLine, fullText);
    const visa = detectVisa(fullText);
    const sal = extractSalary(fullText);
    const stacks = extractStacks(fullText);
    const applyUrl = extractApplyUrl(root.html);
    const email = extractEmail(fullText);

    // For seeking posts, try extracting Location from any early line
    let location = headerLoc;
    if (!location && kind === 'seeking') {
      const lm = lines.slice(0, 5).find((l) => /^location\s*:/i.test(l));
      if (lm) location = lm.replace(/^location\s*:\s*/i, '').trim().slice(0, 48);
    }

    const bodyLines = lines.length > 1 ? lines.slice(1) : lines;
    const excerptRaw = bodyLines.join(' ');
    const excerpt = excerptRaw.length > 260 ? `${excerptRaw.slice(0, 257).trimEnd()}…` : excerptRaw;
    const ts = Date.parse(root.time);

    listings.push({
      id: root.id,
      comment: root,
      replies,
      company,
      headline,
      location,
      workModes,
      visa,
      salary: sal?.label ?? null,
      salaryScore: sal?.score ?? null,
      stacks,
      applyUrl,
      email,
      excerpt,
      searchText: `${root.by} ${company} ${headline} ${location ?? ''} ${stacks.join(' ')} ${fullText}`.toLowerCase(),
      timestamp: Number.isFinite(ts) ? ts : 0,
    });
  }

  return listings;
};

/** Most frequent tech stacks across the current thread, sorted by frequency. */
export const topStacks = (listings: readonly JobListing[], limit = 8): Array<{ name: string; count: number }> => {
  const counts = new Map<string, number>();
  for (const job of listings) {
    for (const s of job.stacks) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
};

/** Apply search query, work mode, salary, visa, stack, triage view, and sort order. */
export const filterAndSortJobs = (
  listings: readonly JobListing[],
  filter: JobFilter,
  savedIds: ReadonlySet<number>,
  appliedIds: ReadonlySet<number>,
  hiddenIds: ReadonlySet<number>,
): JobListing[] => {
  const tokens = filter.query
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);

  const out = listings.filter((job) => {
    const isHidden = hiddenIds.has(job.id);
    if (filter.triage === 'hidden') {
      if (!isHidden) return false;
    } else if (isHidden) {
      return false;
    }
    if (filter.triage === 'saved' && !savedIds.has(job.id)) return false;
    if (filter.triage === 'applied' && !appliedIds.has(job.id)) return false;

    if (filter.workMode !== 'all' && !job.workModes.includes(filter.workMode)) return false;
    if (filter.hasSalary && job.salary === null) return false;
    if (filter.visa && !job.visa) return false;
    if (filter.stack && !job.stacks.includes(filter.stack)) return false;

    if (tokens.length > 0) {
      for (const tok of tokens) {
        if (!job.searchText.includes(tok)) return false;
      }
    }
    return true;
  });

  if (filter.sort === 'hn') return out;
  const sorted = [...out];
  if (filter.sort === 'newest') {
    sorted.sort((a, b) => b.timestamp - a.timestamp);
  } else if (filter.sort === 'salary') {
    sorted.sort((a, b) => (b.salaryScore ?? -1) - (a.salaryScore ?? -1));
  } else if (filter.sort === 'replies') {
    sorted.sort((a, b) => b.replies.length - a.replies.length);
  }
  return sorted;
};

/** Export filtered or saved job listings as clean Markdown for Notion / Obsidian / notes. */
export const jobsToMarkdown = (listings: readonly JobListing[], storyTitle: string, storyId: number): string => {
  const header = `# ${storyTitle}\n\nSource: https://news.ycombinator.com/item?id=${storyId}\n`;
  const rows = listings.map((j) => {
    const tags = [
      ...j.workModes.map((m) => m[0]!.toUpperCase() + m.slice(1)),
      j.location,
      j.salary,
      j.visa ? 'Visa' : null,
    ].filter(Boolean);
    const meta = tags.length ? ` — ${tags.join(' · ')}` : '';
    const link = j.applyUrl ? ` · [Apply / Site](${j.applyUrl})` : j.email ? ` · \`${j.email}\`` : '';
    const stackLine = j.stacks.length ? `\n  Stack: ${j.stacks.slice(0, 8).join(', ')}` : '';
    return `- **${j.company}**${j.headline ? `: ${j.headline}` : ''}${meta} ([HN](https://news.ycombinator.com/item?id=${j.id})${link})${stackLine}`;
  });
  return `${header}\n${rows.join('\n')}\n`;
};
