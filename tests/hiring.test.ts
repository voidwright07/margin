import { describe, expect, it } from 'vitest';
import type { Comment, Href } from '../src/hn/types';
import { toggleJobApplied, toggleJobHidden, unhideJobs } from '../src/store/ops';
import { defaultState, parseState } from '../src/store/schema';
import {
  DEFAULT_JOB_FILTER,
  detectHiringThread,
  extractJobListings,
  extractSalary,
  extractStacks,
  filterAndSortJobs,
  jobsToMarkdown,
  topStacks,
} from '../src/ui/hiring';

const makeComment = (id: number, overrides: Partial<Comment> = {}): Comment => ({
  type: 'comment',
  id,
  by: `user${id}`,
  time: '2026-11-01T15:00:00Z',
  ageText: '2 hours ago',
  html: '',
  depth: 0,
  dead: false,
  deleted: false,
  story: { id: 100, title: 'Ask HN: Who is hiring? (November 2026)' },
  parentId: null,
  actions: {},
  ...overrides,
});

describe('detectHiringThread', () => {
  it('detects monthly hiring, seeking, and freelance threads', () => {
    expect(detectHiringThread({ title: 'Ask HN: Who is hiring? (November 2026)', by: 'whoishiring' })).toBe('hiring');
    expect(detectHiringThread({ title: 'Ask HN: Who wants to be hired? (November 2026)', by: 'whoishiring' })).toBe('seeking');
    expect(detectHiringThread({ title: 'Ask HN: Freelancer? Seeking freelancer? (November 2026)', by: 'whoishiring' })).toBe('freelance');
  });

  it('ignores normal HN stories and Ask HN threads', () => {
    expect(detectHiringThread({ title: 'Show HN: Margin for Hacker News', by: 'voidwright07' })).toBeNull();
    expect(detectHiringThread({ title: 'Ask HN: Best local-first note apps?', by: 'alice' })).toBeNull();
  });
});

describe('extractSalary', () => {
  it('parses USD/EUR/GBP ranges and single figures while ignoring funding rounds', () => {
    expect(extractSalary('Comp: $160k - $210k + equity')).toEqual({ label: '$160k–$210k', score: 210_000 });
    expect(extractSalary('$180,000–$220,000')).toEqual({ label: '$180k–$220k', score: 220_000 });
    expect(extractSalary('Salary €90k-€110k in Berlin')).toEqual({ label: '€90k–€110k', score: 118_800 });
    expect(extractSalary('We offer 140k-175k USD')).toEqual({ label: '140k–175k USD', score: 175_000 });
    expect(extractSalary('Raised $20M Series A with a $500 home office stipend')).toBeNull();
  });
});

describe('extractStacks', () => {
  it('matches languages accurately without false positives on Go/Java', () => {
    expect(extractStacks('We are going to make good JavaScript apps')).toEqual(['JavaScript']);
    expect(extractStacks('Stack: TypeScript, React, Rust, Go, Postgres, Kubernetes, PyTorch')).toEqual([
      'TypeScript',
      'React',
      'Rust',
      'Go',
      'Postgres',
      'Kubernetes',
      'AI / ML',
    ]);
  });
});

describe('extractJobListings & filtering', () => {
  const comments: Comment[] = [
    makeComment(1, {
      by: 'acme_eng',
      time: '2026-11-01T16:00:00Z',
      html:
        'Acme DB | Senior Systems Engineer | San Francisco, CA | REMOTE (US/EU) | $180k-$220k' +
        '<p>We build distributed storage in Rust and Go on Postgres. Visa sponsorship available.</p>' +
        '<p>Check our site <a href="https://acmedb.dev">acmedb.dev</a> or apply at ' +
        '<a href="https://jobs.ashbyhq.com/acmedb/123">jobs.ashbyhq.com/acmedb/123</a> or jobs [at] acmedb [dot] dev.</p>',
    }),
    makeComment(2, {
      by: 'curious_dev',
      depth: 1,
      html: 'Do you hire in Canada as well?',
    }),
    makeComment(3, {
      by: 'acme_eng',
      depth: 2,
      html: 'Yes! Canada is included.',
    }),
    makeComment(4, {
      by: 'beta_founder',
      time: '2026-11-01T18:00:00Z',
      html:
        'BetaLabs | Staff Frontend Engineer | London, UK | Hybrid | £110k' +
        '<p>No remote, no visa sponsorship at this stage. TypeScript, React, Next.js.</p>' +
        '<p>Email hiring@betalabs.co.uk</p>',
    }),
    makeComment(5, {
      by: 'deleted_user',
      deleted: true,
      html: '',
    }),
    makeComment(6, {
      by: 'gamma_ops',
      time: '2026-11-01T12:00:00Z',
      html:
        'Gamma Cloud — Infrastructure Engineer' +
        '<p>Onsite in NYC. Python, Kubernetes, AWS. Competitive comp.</p>',
    }),
  ];

  it('parses structured jobs, groups replies, prioritizes ATS links, and guards no-remote/no-visa', () => {
    const jobs = extractJobListings(comments, 'hiring');
    expect(jobs).toHaveLength(3);

    const acme = jobs[0]!;
    expect(acme.company).toBe('Acme DB');
    expect(acme.headline).toBe('Senior Systems Engineer');
    expect(acme.location).toBe('San Francisco, CA');
    expect(acme.workModes).toEqual(['remote']);
    expect(acme.visa).toBe(true);
    expect(acme.salary).toBe('$180k–$220k');
    expect(acme.applyUrl).toBe('https://jobs.ashbyhq.com/acmedb/123');
    expect(acme.email).toBe('jobs@acmedb.dev');
    expect(acme.replies).toHaveLength(2);
    expect(acme.stacks).toEqual(['Rust', 'Go', 'Postgres']);

    const beta = jobs[1]!;
    expect(beta.company).toBe('BetaLabs');
    expect(beta.workModes).toEqual(['hybrid']);
    expect(beta.visa).toBe(false);
    expect(beta.email).toBe('hiring@betalabs.co.uk');
    expect(beta.salary).toBe('£110k');

    const gamma = jobs[2]!;
    expect(gamma.company).toBe('Gamma Cloud');
    expect(gamma.headline).toBe('Infrastructure Engineer');
    expect(gamma.workModes).toEqual(['onsite']);
    expect(gamma.salary).toBeNull();
  });

  it('filters by query, workMode, salary, stack, triage and sorts properly', () => {
    const jobs = extractJobListings(comments, 'hiring');
    const saved = new Set([4]);
    const applied = new Set([1]);
    const hidden = new Set([6]);

    // Default active view hides id 6
    expect(filterAndSortJobs(jobs, DEFAULT_JOB_FILTER, saved, applied, hidden).map((j) => j.id)).toEqual([1, 4]);
    // Hidden view shows only id 6
    expect(filterAndSortJobs(jobs, { ...DEFAULT_JOB_FILTER, triage: 'hidden' }, saved, applied, hidden).map((j) => j.id)).toEqual([6]);
    // Remote + Rust multi-token query
    expect(filterAndSortJobs(jobs, { ...DEFAULT_JOB_FILTER, query: 'rust remote' }, saved, applied, hidden).map((j) => j.id)).toEqual([1]);
    // Sort newest first puts BetaLabs (18:00) ahead of Acme (16:00)
    expect(filterAndSortJobs(jobs, { ...DEFAULT_JOB_FILTER, sort: 'newest' }, saved, applied, hidden).map((j) => j.id)).toEqual([4, 1]);
    // Sort most replies puts Acme (2 replies) first
    expect(filterAndSortJobs(jobs, { ...DEFAULT_JOB_FILTER, sort: 'replies' }, saved, applied, hidden).map((j) => j.id)).toEqual([1, 4]);
    // Top stacks
    expect(topStacks(jobs, 3).length).toBe(3);

    const md = jobsToMarkdown([jobs[0]!], 'Ask HN: Who is hiring? (November 2026)', 100);
    expect(md).toContain('**Acme DB**');
    expect(md).toContain('$180k–$220k');
    expect(md).toContain('https://jobs.ashbyhq.com/acmedb/123');
  });
});

describe('jobs store persistence', () => {
  it('defaults missing jobs key on older backups and toggles applied/hidden cleanly', () => {
    const s0 = parseState({ version: 1, settings: {} });
    expect(s0.jobs).toEqual({ applied: [], hidden: [] });

    let s = toggleJobApplied(defaultState(), 42);
    expect(s.jobs.applied).toEqual([42]);
    s = toggleJobApplied(s, 42);
    expect(s.jobs.applied).toEqual([]);

    s = toggleJobHidden(s, 77);
    s = toggleJobHidden(s, 88);
    expect(s.jobs.hidden).toEqual([77, 88]);
    s = unhideJobs(s, [77]);
    expect(s.jobs.hidden).toEqual([88]);
  });
});

// Keep Href import used cleanly in type-check
const _hrefCheck: Href | null = null;
void _hrefCheck;
