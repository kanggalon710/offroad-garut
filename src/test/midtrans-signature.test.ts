import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  grossAmountMatchesTotal,
  verifyNotificationSignature,
  type MidtransNotification,
} from "@/lib/midtrans";
import nextConfig from "../../next.config";

const SERVER_KEY = process.env.MIDTRANS_SERVER_KEY ?? "";

function notif(signature: string): MidtransNotification {
  return {
    order_id: "GF-TEST-0001",
    transaction_id: "trx-1",
    transaction_status: "settlement",
    gross_amount: "150000.00",
    status_code: "200",
    signature_key: signature,
  };
}

describe("verifyNotificationSignature", () => {
  it("menerima signature sah", () => {
    const sig = createHash("sha512")
      .update(`GF-TEST-0001` + `200` + `150000.00` + SERVER_KEY)
      .digest("hex");
    expect(verifyNotificationSignature(notif(sig))).toBe(true);
  });

  it("menolak signature salah, kosong, dan beda panjang tanpa melempar error", () => {
    expect(verifyNotificationSignature(notif("a".repeat(128)))).toBe(false);
    expect(verifyNotificationSignature(notif(""))).toBe(false);
    expect(verifyNotificationSignature(notif("pendek"))).toBe(false);
  });
});

describe("grossAmountMatchesTotal", () => {
  it("cocok untuk format desimal Midtrans maupun bilangan bulat", () => {
    expect(grossAmountMatchesTotal("150000.00", 150000)).toBe(true);
    expect(grossAmountMatchesTotal("150000", 150000)).toBe(true);
  });

  it("menolak nominal berbeda atau format tidak wajar", () => {
    expect(grossAmountMatchesTotal("1000.00", 150000)).toBe(false);
    expect(grossAmountMatchesTotal("150000.50", 150000)).toBe(false);
    expect(grossAmountMatchesTotal("1e5", 100000)).toBe(false);
    expect(grossAmountMatchesTotal("-150000", 150000)).toBe(false);
    expect(grossAmountMatchesTotal("", 0)).toBe(false);
  });
});

describe("header keamanan next.config", () => {
  it("memasang HSTS, X-Frame-Options, nosniff, Referrer-Policy, Permissions-Policy tanpa CSP", async () => {
    const rules = await nextConfig.headers?.();
    const keys = (rules?.[0]?.headers ?? []).map((h) => h.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        "Strict-Transport-Security",
        "X-Frame-Options",
        "X-Content-Type-Options",
        "Referrer-Policy",
        "Permissions-Policy",
      ]),
    );
    expect(keys).not.toContain("Content-Security-Policy");
  });
});
