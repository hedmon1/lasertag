// What the clips page and its server (functions/) agree on: the limits, the requests, and the
// shape of what's in the database. Pure, because both sides use it.

export const COMMENT_MAX = 140;
export const NICKNAME = { min: 2, max: 16 };
/** Goes up when the rules people accept change, so everyone is asked again. */
export const RULES_VERSION = 1;

export const LIMITS = {
  postsADay: 10,
  commentEveryMs: 10_000,
  commentsADay: 200,
  reportsADay: 10,
  /** People on the same Wi-Fi share an address, so it gets more. */
  reportsADayFromOneAddress: 30,
  namesADay: 5,
  /** This many reports hide something until the owner has looked at it. */
  reportsToHide: 3,
  /** Only a kill from the last day can be posted. */
  killAgeMs: 24 * 3600_000,
};

export const UPLOAD = {
  /** The game's own clips are up to about 7 MB. */
  maxBytes: 10 * 1024 * 1024,
  minS: 3,
  maxS: 12,
};

// ---------- the list ----------

const DAY = 24 * 3600_000;
/** Above any number of upvotes, so this week's clips always come before last week's, and today's before yesterday's. */
const ABOVE_VOTES = 1_000_000;
/** A day of clips starts at 10:00 UTC, when it's night in North America: an evening of games stays together. */
const DAY_STARTS = 10 * 3600_000;

/** Weeks start on Monday, UTC. The first Monday of 1970 was the 5th. */
export function weekOf(at: number): number {
  return Math.floor((at / DAY - 4) / 7);
}

/** One number to sort by: the newest week first, and in it the most upvotes. */
export function rankOf(at: number, votes: number): number {
  return weekOf(at) * ABOVE_VOTES + votes;
}

export function dayOf(at: number): number {
  return Math.floor((at - DAY_STARTS) / DAY);
}

/** The same for the top clips of the day, on the home page. */
export function dayRankOf(at: number, votes: number): number {
  return dayOf(at) * ABOVE_VOTES + votes;
}

// ---------- in the database ----------

/** A clip on the page: clips/public/{id}. The id is the shot's. */
export interface ClipCard {
  /** Whose account it is, and their nickname. */
  by: string;
  name: string;
  caption: string;
  at: number;
  /** How long it is (s). */
  secs: number;
  votes: number;
  comments: number;
  /** What the week's list and the day's are sorted by. */
  rank: number;
  day: number;
  /** Its files in Storage: clips/{file}.mp4, .jpg and -wide.jpg. A new one each time it's hidden, so old links stop working. */
  file: string;
}

/** clips/comments/{clip}/{id} */
export interface ClipComment {
  by: string;
  name: string;
  text: string;
  at: number;
}

/** checking: being posted. waiting: the owner has to look first. hidden: it was up, and was reported. */
export type ClipState = 'checking' | 'live' | 'waiting' | 'hidden' | 'removed' | 'refused';

/** Your own account: clips/people/{uid} */
export interface ClipsPerson {
  name: string;
  joinedAt: number;
  /** The RULES_VERSION they accepted. */
  rules: number;
  banned?: boolean;
  lastCommentAt?: number;
  posts?: Record<string, ClipState>;
  /** Where they commented: clip, then comment. */
  said?: Record<string, Record<string, true>>;
}

/** Someone posted a clip of you: clips/starring/{your game id}/{clip} */
export interface Starring {
  /** Who posted it. */
  name: string;
  at: number;
  seen?: boolean;
}

/** Something for the owner to look at: clips/review/{clip or comment} */
export interface ReviewItem {
  kind: 'clip' | 'comment';
  clip: string;
  /** unsure: the picture check wasn't sure. me: someone says they're in it. */
  why: 'unsure' | 'me' | 'reports';
  /** It's still up: the owner approved it before. */
  live: boolean;
  at: number;
  /** Whose it is. */
  by: string;
  name: string;
  /** The caption or the comment. */
  text: string;
  file?: string;
}

// ---------- requests ----------

export const REPORT_REASONS = ['me', 'sexual', 'hate', 'bullying', 'danger', 'other'] as const;
/** me: "I'm in this clip". */
export type ReportReason = (typeof REPORT_REASONS)[number];

/** What the `clips` function does. */
export type ClipsRequest =
  | { do: 'join'; name: string; over13: boolean; rules: number }
  | { do: 'vote'; id: string; up: boolean }
  | { do: 'comment'; id: string; text: string }
  | { do: 'report'; id: string; comment?: string; why: ReportReason }
  | { do: 'remove'; id: string; comment?: string }
  | { do: 'leave' }
  // Only the owner:
  | { do: 'review'; key: string; verdict: 'approve' | 'delete' }
  | { do: 'ban'; uid: string }
  | { do: 'open'; open: boolean };

/** Goes with the video to the `postClip` function, as JSON in the X-Clip header (encodeURIComponent). */
export interface PostRequest {
  code: string;
  /** The shot that made the kill. */
  shot: string;
  caption: string;
  /** The names in the video. */
  names: [by: string, target: string];
}

export interface PostReply {
  id: string;
  state: 'live' | 'waiting';
}

/** What a refusal says needs doing first. */
export type Need = 'signin' | 'join';
