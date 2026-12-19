// Seals a run's handoff files to the public key of the Claude thread that started the run, so the files can sit in a
// public repository's artifacts and only that thread can read them (Baraa, 2026-12-19, when lumen-demo-bot went public
// to keep its runs free). The thread makes a key pair for the run, passes the public half as the run's seal_to input,
// and keeps the private half in its own container: nothing secret is stored anywhere else.
//
//   node scripts/seal.mjs keys DIR          writes DIR/seal.key (private, stays in the thread) and DIR/seal.pub
//   node scripts/seal.mjs check             (SEAL_TO in env) fails unless SEAL_TO is a usable public key
//   node scripts/seal.mjs seal DIR          (SEAL_TO in env) replaces every file in DIR with FILE.sealed
//   node scripts/seal.mjs open KEY DIR      replaces every FILE.sealed in DIR with FILE
//
// A sealed file is JSON: a fresh AES-256-GCM key for that file, wrapped with RSA-OAEP (SHA-256), then the file itself.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SUFFIX = ".sealed";

// The public key as the thread passes it: PEM, or PEM in base64 on one line (easier in a workflow input).
export function readPublicKey(text) {
  const raw = String(text || "").trim();
  if (!raw) throw new Error("no seal_to key: the run refuses to hand over anything unsealed");
  const pem = raw.includes("-----BEGIN") ? raw : Buffer.from(raw, "base64").toString("utf8");
  const key = crypto.createPublicKey(pem);
  if (key.asymmetricKeyType !== "rsa" || key.asymmetricKeyDetails.modulusLength < 2048) {
    throw new Error("seal_to must be an RSA public key of 2048 bits or more");
  }
  return key;
}

export function makeKeys() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 3072 });
  return {
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }),
    publicPem: publicKey.export({ type: "spki", format: "pem" }),
  };
}

export function seal(publicKey, data) {
  const fileKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", fileKey, iv);
  const body = Buffer.concat([cipher.update(data), cipher.final()]);
  const wrapped = crypto.publicEncrypt({ key: publicKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, fileKey);
  return JSON.stringify({ v: 1, key: wrapped.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: body.toString("base64") });
}

export function open(privateKey, sealed) {
  const s = JSON.parse(sealed);
  if (s.v !== 1) throw new Error(`unknown sealed format ${s.v}`);
  const fileKey = crypto.privateDecrypt({ key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(s.key, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", fileKey, Buffer.from(s.iv, "base64"));
  decipher.setAuthTag(Buffer.from(s.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(s.data, "base64")), decipher.final()]);
}

function filesIn(dir) {
  return fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile());
}

// Every file in dir is sealed and its plain copy deleted; afterwards nothing unsealed is left, or this throws.
export function sealDir(publicKey, dir) {
  const files = filesIn(dir).filter((f) => !f.endsWith(SUFFIX));
  if (!files.length) throw new Error(`nothing to seal in ${dir}`);
  for (const f of files) {
    fs.writeFileSync(f + SUFFIX, seal(publicKey, fs.readFileSync(f)));
    fs.rmSync(f);
  }
  const left = filesIn(dir).filter((f) => !f.endsWith(SUFFIX));
  if (left.length) throw new Error(`unsealed files left: ${left.join(", ")}`);
  return files.length;
}

export function openDir(privateKey, dir) {
  const files = filesIn(dir).filter((f) => f.endsWith(SUFFIX));
  for (const f of files) {
    fs.writeFileSync(f.slice(0, -SUFFIX.length), open(privateKey, fs.readFileSync(f, "utf8")));
    fs.rmSync(f);
  }
  return files.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [cmd, a, b] = process.argv.slice(2);
  if (cmd === "keys" && a) {
    fs.mkdirSync(a, { recursive: true });
    const k = makeKeys();
    fs.writeFileSync(path.join(a, "seal.key"), k.privatePem, { mode: 0o600 });
    fs.writeFileSync(path.join(a, "seal.pub"), k.publicPem);
    console.log(`keys: ${path.join(a, "seal.pub")} (pass it in base64 as seal_to), private key stays in ${path.join(a, "seal.key")}`);
  } else if (cmd === "check") {
    readPublicKey(process.env.SEAL_TO);
    console.log("seal key: ok");
  } else if (cmd === "seal" && a) {
    console.log(`sealed ${sealDir(readPublicKey(process.env.SEAL_TO), a)} files`);
  } else if (cmd === "open" && a && b) {
    console.log(`opened ${openDir(crypto.createPrivateKey(fs.readFileSync(a, "utf8")), b)} files`);
  } else {
    console.error("usage: seal.mjs keys DIR | check (SEAL_TO in env) | seal DIR (SEAL_TO in env) | open KEY DIR");
    process.exit(2);
  }
}
