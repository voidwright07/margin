/** A link exactly as HN wrote it: absolute, or relative to news.ycombinator.com. */
export type Href = string & { readonly __brand: 'Href' };

export const SECTIONS = [
  'news',
  'newest',
  'front',
  'newcomments',
  'ask',
  'show',
  'jobs',
  'best',
  'active',
  'bestcomments',
  'threads',
  'submitted',
  'favorites',
  'from',
  'item',
  'user',
  'lists',
] as const;
export type Section = (typeof SECTIONS)[number];

export type Viewer = { name: string; karma: number; logout: Href } | null;

export type PageMeta = {
  /** 'unknown' on replies outside HN's page frame (search's "Unknown.", the login page): they have no top bar. */
  viewer: Viewer | 'unknown';
  url: URL;
  section: Section | null;
  notice: string | null;
};

export type StoryAction =
  | 'upvote'
  | 'unvote'
  | 'downvote'
  | 'hide'
  | 'unhide'
  | 'fave'
  | 'unfave'
  | 'flag'
  | 'unflag'
  | 'past'
  | 'edit'
  | 'delete';

export type CommentAction =
  | 'upvote'
  | 'unvote'
  | 'downvote'
  | 'reply'
  | 'edit'
  | 'delete'
  | 'flag'
  | 'unflag'
  | 'fave'
  | 'unfave'
  | 'context';

export type Story = {
  type: 'story';
  id: number;
  rank: number | null;
  title: string;
  url: Href;
  site: string | null;
  score: number | null;
  by: string | null;
  /** ISO timestamp (UTC) from span.age[title]. */
  time: string;
  ageText: string;
  /** null for jobs and when there is no discuss link. */
  comments: number | null;
  /** toptext HTML (Ask HN / item page only). */
  text: string | null;
  dead: boolean;
  flagged: boolean;
  actions: Partial<Record<StoryAction, Href>>;
};

export type Comment = {
  type: 'comment';
  id: number;
  /** Empty string for [deleted] comments. */
  by: string;
  time: string;
  ageText: string;
  /** innerHTML of .commtext; HN already sanitizes it. */
  html: string;
  depth: number;
  dead: boolean;
  deleted: boolean;
  story: { id: number; title: string } | null;
  parentId: number | null;
  actions: Partial<Record<CommentAction, Href>>;
};

export type ReplyForm = {
  action: Href;
  /** Hidden inputs: parent, goto, hmac. */
  fields: Record<string, string>;
  textName: 'text';
};

export type EditForm = {
  action: Href;
  /** Hidden inputs: id, hmac. */
  fields: Record<string, string>;
  textName: 'text';
  /** Raw editable text from HN's textarea. */
  text: string;
};

export type DeleteForm = {
  action: Href;
  /** Hidden inputs: id, goto, hmac. */
  fields: Record<string, string>;
};

export type UserProfile = {
  id: string;
  /** Unix seconds, from td[timestamp]. */
  created: number;
  createdText: string;
  karma: number;
  /** About HTML, null when empty. */
  about: string | null;
  /** True on your own profile, where HN renders the settings form. */
  editable: boolean;
};

export const SEARCH_TYPES = ['story', 'comment', 'ask_hn', 'show_hn', 'job', 'all'] as const;
export const SEARCH_SORTS = ['popularity', 'date'] as const;
export const SEARCH_RANGES = ['all', 'day', 'week', 'month', 'year'] as const;
export type SearchType = (typeof SEARCH_TYPES)[number];
export type SearchSort = (typeof SEARCH_SORTS)[number];
export type SearchRange = (typeof SEARCH_RANGES)[number];

/** Everything the search page shows, as Margin's own `search?…` URL carries it. */
export type SearchQuery = {
  q: string;
  type: SearchType;
  sort: SearchSort;
  range: SearchRange;
  /** 1-based, like HN's own `?p=`. Only the Algolia boundary counts from 0. */
  page: number;
  author: string | null;
  site: string | null;
};

export type StoryHit = {
  type: 'story';
  id: number;
  title: string;
  /** null for Ask HN and other text posts. */
  url: string | null;
  /** Host of `url` without "www.", as HN shows it beside a title. */
  site: string | null;
  author: string;
  points: number | null;
  comments: number | null;
  /** Unix seconds. */
  created: number;
  /** story_text as plain text, null when the story has none. */
  text: string | null;
};

export type CommentHit = {
  type: 'comment';
  id: number;
  author: string;
  created: number;
  /** comment_text as plain text. */
  text: string;
  storyId: number;
  storyTitle: string | null;
};

export type SearchResult = {
  hits: Array<StoryHit | CommentHit>;
  total: number;
  /** 1-based. */
  page: number;
  pages: number;
};

export type HeadingPart = { text: string; href?: Href };

export type Page =
  | { kind: 'stories'; meta: PageMeta; stories: Story[]; more: Href | null; heading: HeadingPart[] | null }
  /** Results are not in HN's DOM; the page carries only the query and the UI loads results from Algolia. */
  | { kind: 'search'; meta: PageMeta; query: SearchQuery }
  | { kind: 'comments'; meta: PageMeta; comments: Comment[]; more: Href | null; heading: HeadingPart[] | null }
  | {
      kind: 'item';
      meta: PageMeta;
      root: Story | Comment;
      form: ReplyForm | null;
      comments: Comment[];
      more: Href | null;
    }
  | { kind: 'user'; meta: PageMeta; user: UserProfile }
  | { kind: 'passthrough'; meta: PageMeta };

export type PageKind = Page['kind'];
