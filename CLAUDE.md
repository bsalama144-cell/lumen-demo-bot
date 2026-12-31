# lumen-demo-bot

A headless build in GitHub Actions whose prompt names AGENT_BUILD.md follows that file alone and skips this page. Everyone else: this page is the map, and AGENT_BUILD.md is not for you.

This repo builds one demo site per lead with nobody watching, builds and launches paying clients' sites, writes the weekly client blog, and holds the checks every client site passes. PRODUCT.md says who a demo is for and what may go on it.

## It is public
Anyone can read the files, branches, commit messages, pull requests and run logs. Client notes, call notes, private emails and texts, and keys stay out of all of them. Client facts belong in lumen-clients, which is private.

## Where things are
- .github/workflows/build-demo.yml: the demo build. The fast build (scripts/ fills template/ from one Claude answer) makes nearly every demo. The agent build (AGENT_BUILD.md, on the old layout in reference/) runs only when the fast build fails.
- template/, scripts/fill.mjs, scripts/fast-schema.mjs, scripts/fast-rules.mjs: the template and the rules for its words and photos. Paying clients' sites start from the same template.
- scripts/budget.mjs, scripts/ai-used.mjs: who may draw from Cloudflare's free AI allowance, 10,000 a day for the whole account. The last 1,000 are for the chats on client sites, and the 3,500 before that for the logos of real demos. A dry run spends it too, so a batch of them ends with names in type instead of drawn logos.
- build-client.yml, client-go-live.yml: a paying client's draft and his go-live. pages/ then makes it a multi-page site (pages/README.md).
- scripts/check-phone.mjs, scripts/check-layout.mjs, pages/check-pages.mjs: the phone, layout and page checks.
- blog/, blog-worker/, blog-weekly.yml: the weekly client blog.
- worker/: lumen-demo-hook, the Worker GoHighLevel calls to start a build. Its 10 minute clock watches those builds and starts the call notes.
- call-notes.yml, scripts/call-notes.mjs, scripts/call-prompt.mjs, worker/src/calls.js, worker/src/call-rules.js: three lines on the contact after every sales call, and on the calendar entry of the next one. worker/src/call-switch.js switches everything that reaches a prospect (the next call's booking, the second try, the sentence in the text an hour before), on by Baraa's own yes only.
- worker/src/missed.js: moves a booked call nobody answered to another day, once. The Worker's KV keys miss:* say what it did with each one.
- bridge/, clients-bridge.yml: how client sites go live until 1 Jan 2027, while the private repos' Actions are off.
- transcribe-call.yml: turns a recorded call into text for the thread that asked.
- move-demos.yml, scripts/move-demos.mjs: room for new demos, run by hand. Demos nobody has changed for two weeks move to demos.lumennyc.studio, saved on the branch demos-2, and their old addresses forward there. A folder on the demos branch with only .contact and pics/ is a demo that moved. To change one, bring its folder back from demos-2 (`git checkout FETCH_HEAD -- SLUG`) with demo.lumennyc.studio in it again; the next deploy drops its forward.
- send-lock/: what the send lock reads, a Claude plugin that holds a client text or email with a site Baraa has not approved for sending. approved-sites.txt: add a client's address only after both his yeses (he approved the finished site, and he said the client gets it), the address and nothing else. ask-why.txt: `off` on the first line stops the lock from asking why a client text goes out. Under it: Baraa's rule on client texts in the words Claude reads, how to ask him, and the patterns for a second look at a text. When that rule changes in the project memory (csm.md, CLIENT TEXTS), change it here the same turn; it counts within minutes. card.txt: a check on the decision cards Claude puts in front of Baraa, and its words; it is off while the first line is `off`.
- reference/: Joe Towing's site as it was. Don't edit it.
- docs/superpowers/: the plans these were built from. History, not rules.

## Changing it
- Open a pull request; test.yml runs every test. Merging to main is going live: the next demo runs main's scripts, and a change under worker/ deploys the Worker.
- Tests in a cloud container: `npm i --no-save --no-audit --no-fund sharp@0.34.5`, link its own Playwright with `ln -s /opt/node22/lib/node_modules/playwright node_modules/playwright`, then `node --test "test/*.test.mjs"`.
- test/demo-guard.test.mjs holds the demo still: the files on its FROZEN list must match the commit that BASE_SHA names in test/helpers/fixture.mjs. When you mean to change one, put the change in one commit and point BASE_SHA at it in a second, then merge the pull request with a merge commit. A squash would drop the commit BASE_SHA names.
- To see a change on a real demo before it merges, run build-demo by hand on your branch with dry_run ticked. It puts up a preview, texts nobody and leaves GoHighLevel alone.
