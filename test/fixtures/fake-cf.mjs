// Stand-in for Cloudflare Workers AI in tests, preloaded with NODE_OPTIONS=--import. It never reaches the network, and
// Hugging Face is always down. FAKE_CF says how Cloudflare answers:
//   used       every call refused with the answer it gave when the free pool was used up (run log of 2026-12-01)
//   refused    every call refused as a bad key (401)
//   draws      every drawing comes back, and the reader reads the logo as FAKE_CF_NAME and finds no letters in a picture
//   misspells  every drawing comes back, and the reader reads every logo wrong and finds letters in every picture
//   runs-out   the first FAKE_CF_ALLOW calls answer as misspells, every one after as used
// FAKE_CF_LOG, when given, gets one line for every call it was sent: letters (a logo try), picture or read (a read-back)
import fs from "node:fs";
import sharp from "sharp";

const picture = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#000000" } })
  .composite([{ input: { create: { width: 420, height: 220, channels: 3, background: "#f2f2f2" } }, left: 302, top: 402 }]).png().toBuffer();
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const USED = { errors: [{ message: "AiError: AiError: you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage. (test)", code: 3036 }], success: false, result: null, messages: [] };
let calls = 0;

globalThis.fetch = async (url, { body } = {}) => {
  const u = new URL(url);
  if (u.hostname.endsWith(".hf.space")) return new Response("Hugging Face is down in tests", { status: 503 });
  if (u.hostname !== "api.cloudflare.com") throw new Error("a test tried to reach " + url);
  calls++;
  if (process.env.FAKE_CF_LOG) fs.appendFileSync(process.env.FAKE_CF_LOG, (u.pathname.includes("llama") ? "read" : u.pathname.includes("schnell") ? "letters" : "picture") + "\n");
  let mode = process.env.FAKE_CF;
  if (mode === "runs-out") mode = calls <= Number(process.env.FAKE_CF_ALLOW || 0) ? "misspells" : "used";
  if (mode === "used") return json(429, USED);
  if (mode === "refused") return json(401, { errors: [{ message: "Authentication error", code: 10000 }], success: false });
  if (u.pathname.includes("llama")) {
    const lettersAsked = String(body).includes("YES or NO");
    const said = mode === "draws" ? (lettersAsked ? "NO" : process.env.FAKE_CF_NAME) : (lettersAsked ? "YES" : "HARB0RLINE PLUMBlNG");
    return json(200, { result: { response: said }, success: true });
  }
  return json(200, { result: { image: picture.toString("base64") }, success: true });
};
