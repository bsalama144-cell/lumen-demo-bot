// Turns one recorded call in a GoHighLevel sub-account into text, so a thread gets every client call as a transcript
// with nothing for Baraa to download or pay for (Baraa, 2026-12-07). Usage:
//   node scripts/transcribe-call.mjs <messageId> <outDir>
// env GHL_TOKEN; GHL_LOCATION_ID (default: the Lumen sub-account); LANGUAGE (optional, such as en or es); ENGINE;
// CF_AI_TOKEN (Workers AI only) and CLOUDFLARE_ACCOUNT_ID, needed only when ENGINE is auto or workers-ai; AI_USED, what the
// whole account has used of the free allowance (ai-used.mjs).
// Writes <outDir>/transcript.txt, one "[mm:ss] words" line per stretch of speech, times from the start of the
// recording, and <outDir>/meta.json. The log shows only sizes, lengths and errors, never the words.
// ENGINE picks who listens:
//   local (the default, and what an empty ENGINE means): Whisper on this machine's own processor
//     (scripts/transcribe-local.sh, faster-whisper). It costs nothing and sends the audio nowhere. Measured on
//     2026-12-16: a 54 minute call took 15 minutes, a 14 minute call 8. With no LANGUAGE it uses the English model.
//   workers-ai: Workers AI Whisper, a few minutes for any call, at 46.63 neurons per audio minute (Cloudflare's Workers
//     AI pricing page, 7 Dec 2026). The recording is cut into pieces of about 10 minutes at a pause (ffmpeg), so no
//     piece is too big to send and a cut rarely falls inside a word.
//   auto: Workers AI, then this machine when Cloudflare answers that the free allowance is used up (429, code 4006).
// Why local is the default: Workers AI's free 10,000 neurons are one pool for the whole account, and the demo logos
// are drawn from it (aiart.mjs, budget.mjs). It comes back about a day after it was spent, not at midnight UTC. On
// 2026-12-15, 13 calls went through Workers AI in 17 minutes: 215 minutes of sound, 10,044 neurons, the whole pool.
// The demo built 24 hours later was refused its logo and went out with the name in plain type. So name workers-ai or
// auto only for one call that cannot wait, never for a batch: a 60 minute call is 2,800 neurons, about 14 logo tries.
// The chats on client sites answer from that pool too. A call that would draw on their share (budget.mjs) is not sent:
// auto turns to this machine, and workers-ai stops and says so.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { fail } from "./lib.mjs";
import { POOL, CHAT_RESERVE } from "./budget.mjs";

export const MODEL = "@cf/openai/whisper-large-v3-turbo";
const PER_MINUTE = 46.63; // neurons, on Workers AI
export const MAX_MINUTES = 180; // a longer one is not a call; on Workers AI it would also be most of the free pool

// ffmpeg silencedetect log -> [{ start, end }] in seconds. A pause still open at the end closes at total.
export function parseSilences(log, total) {
  const out = [];
  let start = null;
  for (const line of String(log).split("\n")) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    if (s) { start = Math.max(0, Number(s[1])); continue; }
    const e = line.match(/silence_end:\s*([\d.]+)/);
    if (e && start !== null) { out.push({ start, end: Number(e[1]) }); start = null; }
  }
  if (start !== null && Number.isFinite(total)) out.push({ start, end: total });
  return out.filter((p) => Number.isFinite(p.start) && Number.isFinite(p.end) && p.end > p.start);
}

// Where to cut: [0, ..., total]. Each cut aims at every seconds after the one before and moves to the middle of the
// nearest pause within window seconds. No piece is shorter than minPiece; the last is at most every + minPiece.
export function pickCuts(total, silences, { every = 600, window = 90, minPiece = 120 } = {}) {
  const mids = (silences || []).map((p) => (p.start + p.end) / 2);
  const cuts = [0];
  while (total - cuts[cuts.length - 1] > every + minPiece) {
    const prev = cuts[cuts.length - 1];
    const aim = prev + every;
    let best = null;
    for (const m of mids) {
      if (Math.abs(m - aim) > window || m - prev < minPiece || total - m < minPiece) continue;
      if (best === null || Math.abs(m - aim) < Math.abs(best - aim)) best = m;
    }
    cuts.push(best ?? aim);
  }
  cuts.push(total);
  return cuts;
}

export const clock = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

// Whisper's answer for one piece -> "[mm:ss] words" lines, times moved by the piece's start.
export function linesFrom(result, offset) {
  const segs = Array.isArray(result?.segments) && result.segments.length ? result.segments : [{ start: 0, text: result?.text }];
  return segs
    .map((s) => ({ at: offset + (Number(s.start) || 0), text: String(s.text || "").replace(/\s+/g, " ").trim() }))
    .filter((l) => l.text)
    .map((l) => `[${clock(l.at)}] ${l.text}`);
}

// Workers AI's "the free day is used up" answer: 429 with code 4006.
export const freeDayUsedUp = (msg) => /\b4006\b|daily free allocation/i.test(String(msg || ""));

// Which engine a run uses: local unless another is named (workers-ai, or auto: Workers AI, then local when the free
// allowance is used up). Local is the default so that no call spends the neurons the demo logos are drawn from.
export function pickEngine(value) {
  const v = String(value || "").trim().toLowerCase();
  if (!v || v === "local") return "local";
  if (v === "auto" || v === "workers-ai") return v;
  fail(`ENGINE must be local, auto or workers-ai, not "${v}"`);
}

function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (r.error || r.status !== 0) fail(`${cmd} failed: ${String(r.error || r.stderr || "").slice(-300)}`);
  return r;
}

async function recording(id, token, location) {
  const url = `https://services.leadconnectorhq.com/conversations/messages/${id}/locations/${location}/recording`;
  const errs = [];
  for (const version of ["2021-04-15", "2021-07-28"]) {
    let r;
    try { r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Version: version, Accept: "*/*" } }); }
    catch (e) { errs.push(`Version ${version}: ${e.message}`); continue; }
    const type = r.headers.get("content-type") || "";
    if (r.ok && !/json|html/i.test(type)) return { buf: Buffer.from(await r.arrayBuffer()), type };
    const t = await r.text().catch(() => "");
    if (r.ok) { // a JSON answer that points at the file
      let link = null;
      try { const j = JSON.parse(t); link = j.url || j.recordingUrl || j.data?.url || null; } catch {}
      if (link && /^https:\/\//.test(link)) {
        const a = await fetch(link).catch((e) => ({ ok: false, status: e.message }));
        if (a.ok) return { buf: Buffer.from(await a.arrayBuffer()), type: a.headers.get("content-type") || "" };
        errs.push(`Version ${version}: the file link answered ${a.status}`);
      } else errs.push(`Version ${version}: 200 ${type} with no file`);
      continue;
    }
    errs.push(`Version ${version}: ${r.status} ${t.slice(0, 200)}`);
  }
  fail("could not download the recording: " + errs.join("; "));
}

async function whisper({ account, token, audio, language }, attempt = 1) {
  const body = { audio, vad_filter: true, ...(language ? { language } : {}) };
  let r, j;
  try {
    r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${MODEL}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    j = await r.json().catch(() => null);
  } catch (e) { r = { ok: false, status: 0 }; j = { errors: [e.message] }; }
  if (r.ok && j?.success && j.result) return j.result;
  const why = `${r.status} ${JSON.stringify(j?.errors ?? j ?? "").slice(0, 300)}`;
  if (attempt < 4 && (r.status === 0 || r.status === 429 || r.status >= 500)) {
    await new Promise((res) => setTimeout(res, 5000 * attempt));
    return whisper({ account, token, audio, language }, attempt + 1);
  }
  throw new Error(why);
}

// Whisper on this machine's own processor. Returns the same lines as the Workers AI path.
// from: start at that second, for a second reading of one stretch (LOCAL_WHISPER_MODEL names the other model).
function localWhisper(src, dir, language, from = 0) {
  const wav = path.join(dir, "whole.wav");
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...(from ? ["-ss", String(from)] : []), "-i", src, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
  const out = path.join(dir, "local.json");
  const here = path.dirname(fileURLToPath(import.meta.url));
  const r = spawnSync("bash", [path.join(here, "transcribe-local.sh"), wav, out, language], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) fail(`local Whisper failed: ${String(r.error || r.stderr || "").slice(-400)}`);
  let j;
  try { j = JSON.parse(fs.readFileSync(out, "utf8")); } catch (e) { fail(`local Whisper wrote no result: ${e.message}`); }
  return { lines: linesFrom({ segments: j.segments }, from), model: `faster-whisper ${j.model} (this machine)`, language: j.language || "" };
}

// may a call this long go to Workers AI and leave the chats their share? With no count of what is used, Cloudflare decides
export const leavesTheChats = (used, seconds) => !/^\d+$/.test(String(used ?? "").trim()) || Number(used) + (seconds / 60) * PER_MINUTE + CHAT_RESERVE <= POOL;

async function main() {
  const [id, outDir] = process.argv.slice(2);
  if (!/^[A-Za-z0-9]{8,40}$/.test(id || "")) fail("usage: node transcribe-call.mjs <GoHighLevel message id> <outDir>");
  if (!outDir) fail("usage: node transcribe-call.mjs <GoHighLevel message id> <outDir>");
  const ghl = String(process.env.GHL_TOKEN || "").replace(/\s+/g, "");
  const cf = String(process.env.CF_AI_TOKEN || "").trim();
  const account = String(process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const location = String(process.env.GHL_LOCATION_ID || "bPeNoF2IkR5JPolb6ofW").trim();
  const language = String(process.env.LANGUAGE || "").trim();
  const engine = pickEngine(process.env.ENGINE);
  const from = Math.max(0, Math.floor(Number(process.env.FROM_SECOND) || 0));
  if (!ghl) fail("GHL_TOKEN not set");
  if (engine !== "local" && (!cf || !account)) fail("CF_AI_TOKEN or CLOUDFLARE_ACCOUNT_ID not set");
  if (language && !/^[a-z]{2,3}$/.test(language)) fail("LANGUAGE must be a code such as en or es");

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "call-"));
  const { buf, type } = await recording(id, ghl, location);
  const src = path.join(dir, "recording");
  fs.writeFileSync(src, buf);
  console.log(`recording: ${(buf.length / 1048576).toFixed(1)} MB, ${type || "no type"}`);

  const probe = JSON.parse(run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_name,channels,sample_rate", "-of", "json", src]).stdout);
  const total = Number(probe.format?.duration);
  if (!(total > 0)) fail("the recording has no length");
  console.log(`audio: ${(total / 60).toFixed(1)} min, ${(probe.streams || []).map((s) => `${s.codec_name} ${s.channels}ch ${s.sample_rate}Hz`).join(", ")}`);
  if (total / 60 > MAX_MINUTES) fail(`the recording is ${(total / 60).toFixed(0)} minutes, over ${MAX_MINUTES}`);

  const log = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", src, "-af", "silencedetect=noise=-35dB:d=0.5", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).stderr;
  const cuts = pickCuts(total, parseSilences(log, total));
  console.log(`pieces: ${cuts.length - 1}`);

  let lines = [];
  let languages = [];
  let words = 0;
  let model = MODEL;
  let local = engine === "local";
  if (!local && !leavesTheChats(process.env.AI_USED, total)) {
    const why = `${Number(process.env.AI_USED)} of ${POOL} free neurons are used, this call needs ${Math.ceil((total / 60) * PER_MINUTE)}, and the last ${CHAT_RESERVE} are kept for the chats on client sites`;
    if (engine !== "auto") fail(`not sent to Workers AI: ${why}. Run it again with engine local, or once more of the allowance is back`);
    console.log(`${why}: the whole call goes through this machine's Whisper`);
    local = true;
  }
  for (let i = 0; !local && i < cuts.length - 1; i++) {
    const piece = path.join(dir, `piece-${i}.mp3`);
    run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", "-ss", String(cuts[i]), "-t", String(cuts[i + 1] - cuts[i]), "-i", src, "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame", "-b:a", "32k", piece]);
    const audio = fs.readFileSync(piece).toString("base64");
    let result;
    try { result = await whisper({ account, token: cf, audio, language }); }
    catch (e) {
      if (engine === "auto" && freeDayUsedUp(e.message)) {
        console.log(`Workers AI's free day is used up at piece ${i + 1} of ${cuts.length - 1}: the whole call goes through this machine's Whisper`);
        local = true;
        break;
      }
      fail(`Workers AI, piece ${i + 1} of ${cuts.length - 1}: ${e.message}`);
    }
    const got = linesFrom(result, cuts[i]);
    lines.push(...got);
    words += Number(result.word_count) || 0;
    const lang = result.transcription_info?.language || "";
    languages.push(lang);
    console.log(`piece ${i + 1}: ${clock(cuts[i])} to ${clock(cuts[i + 1])}, ${(audio.length / 1048576).toFixed(1)} MB sent, ${got.length} lines, language ${lang || "not given"}`);
  }
  if (local) {
    const got = localWhisper(src, dir, language, from);
    lines = got.lines;
    languages = [got.language];
    words = lines.reduce((n, l) => n + l.replace(/^\[\d+:\d+\] /, "").split(/\s+/).filter(Boolean).length, 0);
    model = got.model;
    console.log(`this machine's Whisper: ${lines.length} lines, language ${got.language || "not given"}`);
  }
  if (!lines.length) fail("Whisper heard no words in the recording");

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "transcript.txt"), lines.join("\n") + "\n");
  fs.writeFileSync(path.join(outDir, "meta.json"), JSON.stringify({
    messageId: id, seconds: Math.round(total), pieces: cuts.length - 1, cuts: cuts.map((c) => Math.round(c)),
    model, vad_filter: true, language: language || "detected", languages, lines: lines.length, words,
    ranAt: new Date().toISOString(),
  }, null, 2) + "\n");
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`transcript: ${lines.length} lines, ${words} words`);
}

// run as a command, not when the tests import it
const isMain = (() => { try { return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url); } catch { return false; } })();
if (isMain) await main();
