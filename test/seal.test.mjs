// The seal on a run's handoff files (scripts/seal.mjs): since 2026-12-19 lumen-demo-bot is public, so a call transcript
// may only leave its run sealed to the key of the thread that asked for it.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { makeKeys, readPublicKey, seal, open, sealDir, openDir } from "../scripts/seal.mjs";

const SCRIPT = new URL("../scripts/seal.mjs", import.meta.url).pathname;
const keys = makeKeys();
const b64 = Buffer.from(keys.publicPem).toString("base64");

test("a sealed file opens with the thread's private key and shows none of the words", () => {
  const words = "[00:03] Hi, this is Baraa from Lumen. [00:09] My card ends in 4242.";
  const sealed = seal(readPublicKey(b64), Buffer.from(words));
  assert.doesNotMatch(sealed, /Baraa|Lumen|4242/);
  assert.equal(open(crypto.createPrivateKey(keys.privatePem), sealed).toString(), words);
});

test("another key cannot open it, and a changed file is refused", () => {
  const sealed = seal(readPublicKey(keys.publicPem), Buffer.from("secret call"));
  const other = makeKeys();
  assert.throws(() => open(crypto.createPrivateKey(other.privatePem), sealed));
  const s = JSON.parse(sealed);
  const data = Buffer.from(s.data, "base64");
  data[0] ^= 1;
  assert.throws(() => open(crypto.createPrivateKey(keys.privatePem), JSON.stringify({ ...s, data: data.toString("base64") })));
});

test("no key, a broken key or a small key stops the run before anything is handed over", () => {
  assert.throws(() => readPublicKey(""), /no seal_to key/);
  assert.throws(() => readPublicKey("bm90IGEga2V5"));
  const small = crypto.generateKeyPairSync("rsa", { modulusLength: 1024 }).publicKey.export({ type: "spki", format: "pem" });
  assert.throws(() => readPublicKey(small), /2048/);
  assert.throws(() => execFileSync("node", [SCRIPT, "check"], { env: { ...process.env, SEAL_TO: "" }, stdio: "pipe" }));
  assert.match(execFileSync("node", [SCRIPT, "check"], { env: { ...process.env, SEAL_TO: b64 }, encoding: "utf8" }), /seal key: ok/);
});

test("sealing a folder leaves only sealed files, and opening it gives back the same files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seal-"));
  fs.writeFileSync(path.join(dir, "transcript.txt"), "[00:00] hello");
  fs.writeFileSync(path.join(dir, "meta.json"), '{"call":{"duration":125}}');
  execFileSync("node", [SCRIPT, "seal", dir], { env: { ...process.env, SEAL_TO: b64 }, stdio: "pipe" });
  assert.deepEqual(fs.readdirSync(dir).sort(), ["meta.json.sealed", "transcript.txt.sealed"]);
  assert.equal(openDir(crypto.createPrivateKey(keys.privatePem), dir), 2);
  assert.equal(fs.readFileSync(path.join(dir, "transcript.txt"), "utf8"), "[00:00] hello");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["meta.json", "transcript.txt"]);
  assert.throws(() => sealDir(readPublicKey(b64), fs.mkdtempSync(path.join(os.tmpdir(), "seal-empty-"))), /nothing to seal/);
});

test("the transcribe workflow checks the key first and uploads only after sealing", () => {
  const y = fs.readFileSync(new URL("../.github/workflows/transcribe-call.yml", import.meta.url), "utf8");
  assert.match(y, /^      seal_to: \{ description: "[^"\n]*", required: true \}$/m);
  const check = y.indexOf("run: node scripts/seal.mjs check");
  const fetch = y.indexOf("run: node scripts/transcribe-call.mjs");
  const sealStep = y.indexOf("run: node scripts/seal.mjs seal out");
  const upload = y.indexOf("actions/upload-artifact");
  assert.ok(check > 0 && check < fetch && fetch < sealStep && sealStep < upload, "check, transcribe, seal, upload, in that order");
  assert.doesNotMatch(y.slice(sealStep, upload), /continue-on-error|if:/);
  assert.equal((y.match(/SEAL_TO: \$\{\{ inputs\.seal_to \}\}/g) || []).length, 2);
});
