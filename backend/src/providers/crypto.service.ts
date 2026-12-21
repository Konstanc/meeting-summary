import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { APP_CONFIG } from "../common/config/config.module";
import type { AppConfig } from "../common/config/config";
import { AppError } from "../common/errors/app-error";

export interface EncryptedKeyPayload {
  cipher: string;
  iv: string;
  tag: string;
}

export class KeyDecryptionError extends Error {
  constructor() {
    super("Stored key could not be decrypted");
    this.name = "KeyDecryptionError";
  }
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

/**
 * AES-256-GCM encryption for user provider keys. A fresh random 12-byte IV is
 * generated for every encryption and the 16-byte auth tag is stored separately
 * alongside base64 ciphertext. Errors never include key material.
 */
@Injectable()
export class CryptoService {
  private readonly key: Buffer | null;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.key = config.encryptionKey;
  }

  isAvailable(): boolean {
    return this.key !== null;
  }

  encrypt(plaintext: string): EncryptedKeyPayload {
    if (!this.key) {
      throw new AppError("KEY_STORAGE_UNAVAILABLE");
    }
    try {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv("aes-256-gcm", this.key, iv, { authTagLength: TAG_BYTES });
      const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      const tag = cipher.getAuthTag();
      return {
        cipher: encrypted.toString("base64"),
        iv: iv.toString("base64"),
        tag: tag.toString("base64"),
      };
    } catch {
      throw new AppError("KEY_STORAGE_UNAVAILABLE");
    }
  }

  decrypt(payload: EncryptedKeyPayload): string {
    if (!this.key) {
      throw new KeyDecryptionError();
    }
    try {
      const iv = Buffer.from(payload.iv, "base64");
      const tag = Buffer.from(payload.tag, "base64");
      const ciphertext = Buffer.from(payload.cipher, "base64");
      if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
        throw new KeyDecryptionError();
      }
      const decipher = createDecipheriv("aes-256-gcm", this.key, iv, { authTagLength: TAG_BYTES });
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return decrypted.toString("utf8");
    } catch {
      throw new KeyDecryptionError();
    }
  }
}
