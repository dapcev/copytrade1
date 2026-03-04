import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { log } from "../config/logger.js";

const ALGORITHM = "aes-256-gcm";
const SCRYPT_N = 2 ** 17;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LEN = 32;
const SALT_LEN = 32;
const IV_LEN = 16;
const AUTH_TAG_LEN = 16;

interface KeystoreData {
  version: 1;
  salt: string;       // hex
  iv: string;         // hex
  authTag: string;    // hex
  ciphertext: string; // hex
}

interface StoredKeys {
  apiKey: string;
  apiSecret: string;
  passphrase: string;
  privateKey?: string;
}

function deriveKey(password: string, salt: Buffer): Buffer {
  return crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
}

export function createKeystore(
  keys: StoredKeys,
  password: string,
  filepath: string
): void {
  const dir = path.dirname(filepath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const derivedKey = deriveKey(password, salt);

  const cipher = crypto.createCipheriv(ALGORITHM, derivedKey, iv);
  const plaintext = JSON.stringify(keys);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  const data: KeystoreData = {
    version: 1,
    salt: salt.toString("hex"),
    iv: iv.toString("hex"),
    authTag: authTag.toString("hex"),
    ciphertext: encrypted.toString("hex"),
  };

  fs.writeFileSync(filepath, JSON.stringify(data, null, 2), { mode: 0o600 });
  log.info("Keystore created", { path: filepath });
}

export function unlockKeystore(password: string, filepath: string): StoredKeys {
  if (!fs.existsSync(filepath)) {
    throw new Error(`Keystore not found: ${filepath}`);
  }

  const raw = fs.readFileSync(filepath, "utf8");
  const data: KeystoreData = JSON.parse(raw);

  if (data.version !== 1) {
    throw new Error(`Unsupported keystore version: ${data.version}`);
  }

  const salt = Buffer.from(data.salt, "hex");
  const iv = Buffer.from(data.iv, "hex");
  const authTag = Buffer.from(data.authTag, "hex");
  const ciphertext = Buffer.from(data.ciphertext, "hex");

  const derivedKey = deriveKey(password, salt);

  const decipher = crypto.createDecipheriv(ALGORITHM, derivedKey, iv);
  decipher.setAuthTag(authTag);

  try {
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString("utf8"));
  } catch {
    throw new Error("Failed to decrypt keystore — wrong password?");
  }
}

export function keystoreExists(filepath: string): boolean {
  return fs.existsSync(filepath);
}
