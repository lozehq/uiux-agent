import { createHmac, timingSafeEqual } from "node:crypto";
import {
  type PreviewTicketPayload,
  PreviewTicketPayloadSchema,
} from "@uiux-agent/schema";

/**
 * Signs and verifies short-lived HMAC-SHA256 preview URL tickets so Level-1
 * hosted bundles can only be viewed by the authorized tenant before expiry.
 */
export class PreviewTicketSigner {
  private readonly secret: string;

  constructor(secret: string) {
    if (secret.length < 16) {
      throw new Error("Signing secret must be at least 16 characters long.");
    }
    this.secret = secret;
  }

  sign(payload: PreviewTicketPayload): string {
    const validated = PreviewTicketPayloadSchema.parse(payload);
    const bodyB64 = Buffer.from(JSON.stringify(validated), "utf8").toString(
      "base64url",
    );
    const sig = createHmac("sha256", this.secret)
      .update(bodyB64)
      .digest("base64url");
    return `${bodyB64}.${sig}`;
  }

  verify(
    token: string,
    expectedArtifactId?: string,
    nowSec: number = Math.floor(Date.now() / 1000),
  ): PreviewTicketPayload | null {
    const parts = token.split(".");
    if (parts.length !== 2) return null;
    const [bodyB64, providedSig] = parts;
    if (!bodyB64 || !providedSig) return null;

    const expectedSig = createHmac("sha256", this.secret)
      .update(bodyB64)
      .digest("base64url");

    const a = Buffer.from(providedSig, "utf8");
    const b = Buffer.from(expectedSig, "utf8");
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      return null;
    }

    try {
      const json = JSON.parse(
        Buffer.from(bodyB64, "base64url").toString("utf8"),
      );
      const parsed = PreviewTicketPayloadSchema.parse(json);
      if (parsed.exp < nowSec) return null;
      if (expectedArtifactId && parsed.artifactId !== expectedArtifactId) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }
}
