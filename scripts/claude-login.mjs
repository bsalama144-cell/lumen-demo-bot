// Which login pays for a demo's Claude requests (ask.mjs and stock.mjs).
// ANTHROPIC_API_KEY, when it is set, goes first: it is the API credit that comes with Baraa's Claude plan, kept apart from
// the plan's own limits, so a locked plan does not stop a demo. When the key cannot be used (not valid, credit gone, a
// limit), the plan login (CLAUDE_CODE_OAUTH_TOKEN) answers at once, and the log carries a warning. Without a key it is the
// plan login alone, as it always was. The command line uses the key whenever both are set, so a request is given one of them.
const KEY = (process.env.ANTHROPIC_API_KEY || "").trim(), PLAN = (process.env.CLAUDE_CODE_OAUTH_TOKEN || "").trim();
const WAIT = Number(process.env.CLAUDE_WAIT_MS) || 20000;

const rest = { ...process.env };
delete rest.ANTHROPIC_API_KEY;
delete rest.CLAUDE_CODE_OAUTH_TOKEN;
const LOGINS = [
  // two tries instead of the command line's ten when Claude is busy: the plan login is quicker than waiting them out
  KEY && { name: "API credit", env: { ...rest, ANTHROPIC_API_KEY: KEY, CLAUDE_CODE_MAX_RETRIES: "2" } },
  (PLAN || !KEY) && { name: "plan", env: PLAN ? { ...rest, CLAUDE_CODE_OAUTH_TOKEN: PLAN } : rest },
].filter(Boolean);

// turned away before Claude answered. An answer that broke the shape (error_max_...) or a request that ran out of time
// would do the same on the other login.
const refused = (r) => r.limited || (!r.timedOut && (!r.result || (r.result.is_error && !/^error_max/.test(r.result.subtype))));

// once(env) makes one request and resolves with { result, limited, timedOut, err }. Returns its answer, with the login used.
export async function askClaude(once, say = console.error) {
  let r;
  for (const [i, login] of LOGINS.entries()) {
    r = { ...(await once(login.env)), login: login.name };
    if (i === LOGINS.length - 1 || !refused(r)) break;
    const why = String((r.result && r.result.result) || r.err || "no answer").replaceAll(KEY, "***").replace(/\s+/g, " ").slice(0, 160);
    console.log(`::warning title=Claude API credit::The key could not be used (${why}), so the plan login answered instead.`);
  }
  if (r.limited) {
    say(`Claude hit a rate limit; one more try in ${Math.round(WAIT / 1000)} seconds`);
    await new Promise((s) => setTimeout(s, WAIT));
    r = { ...(await once(LOGINS[LOGINS.length - 1].env)), login: LOGINS[LOGINS.length - 1].name };
  }
  return r;
}
