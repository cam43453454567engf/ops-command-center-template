// Reconstructed "calls shown" for a t05_eod_reports row.
//
// Pat 2026-05-26 switched the EOD bot to a new emoji/rich_text format
// (see src/lib/parsers/slack/eodRichText.ts). In that format the closer
// fills in Offers / Deals Closed / No-Shows but the "Showed" box is
// bot-auto-populated and frequently left blank — so calls_shown lands as 0
// even on days the closer gave offers and closed deals. That dragged every
// show-rate / close-rate surface to ~0% even after the EOD backfill.
//
// A closer CANNOT give an offer or close a deal without the prospect
// showing, so offers_given and calls_closed are hard LOWER BOUNDS on shows.
// max() returns the reported value whenever it's already correct
// (calls_shown >= offers >= closed, the normal case) and only corrects
// under-reported new-format rows upward. It can never overcount a
// well-formed row.
//
// Used by /week, /month, main-dashboard closer leaderboard, and the
// Closers tab so the show/close rate is consistent across every surface.
export function eodShows(r: {
  calls_shown?: number | null;
  calls_closed?: number | null;
  offers_given?: number | null;
}): number {
  return Math.max(
    Number(r.calls_shown ?? 0),
    Number(r.offers_given ?? 0),
    Number(r.calls_closed ?? 0),
  );
}

// Reconstructed "calls booked" for a t05_eod_reports row.
//
// Same root cause as eodShows: the new emoji EOD format (2026-05-26+) leaves
// the bot-auto-populated "Booked" box blank, so calls_booked lands as 0 even
// on days the closer clearly worked a full calendar. That zeroed CALLS BOOKED,
// TEAM CAPACITY, CANCEL RATE, and the hiring signal on the Sales Team page.
//
// In an EOD, "Calls Booked" = the day's scheduled load, which by definition
// equals every call that resolved that day: showed + no-shows + cancelled.
// Verified exact against old-format rows (e.g. 2026-05-25: Casey 2+2+1=5=booked,
// Riley 0+1+3=4=booked, Jordan 2+1+0=3=booked). max() returns the reported
// value whenever it's already >= the resolved load (the normal old-format case)
// and only fills in zeroed new-format rows. It can never undercount a day that
// had shows/no-shows/cancels, nor overcount a well-formed row.
export function eodBooked(r: {
  calls_booked?: number | null;
  calls_shown?: number | null;
  calls_closed?: number | null;
  offers_given?: number | null;
  no_shows?: number | null;
  calls_cancelled?: number | null;
}): number {
  const resolved = eodShows(r) + Number(r.no_shows ?? 0) + Number(r.calls_cancelled ?? 0);
  return Math.max(Number(r.calls_booked ?? 0), resolved);
}
