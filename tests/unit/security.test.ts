import { beforeAll, describe, expect, it } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { parseAdminToken } from "@/server/admin/auth";
import { signValue, verifySignedValue } from "@/server/security/signing";
import { LocalStorageProvider } from "@/server/storage/local";
import { canView } from "@/server/artworks/service";

beforeAll(() => resetEnvCache());

describe("signed values", () => {
  it("round-trips and rejects tampering", () => {
    const t = signValue("profile-123");
    expect(verifySignedValue(t)).toBe("profile-123");
    expect(verifySignedValue(t.replace("profile-123", "profile-124"))).toBeNull();
    expect(verifySignedValue("garbage")).toBeNull();
    expect(verifySignedValue(undefined)).toBeNull();
  });
  it("admin tokens expire and must be signed", () => {
    expect(parseAdminToken(signValue(`admin|a@b.c|${Date.now() + 60_000}`))).toEqual({ email: "a@b.c" });
    expect(parseAdminToken(signValue(`admin|a@b.c|${Date.now() - 1}`))).toBeNull();
    expect(parseAdminToken(signValue(`user|a@b.c|${Date.now() + 60_000}`))).toBeNull();
    expect(parseAdminToken(`admin|a@b.c|${Date.now() + 60_000}.forged`)).toBeNull();
  });
  it("local storage URLs are signed and expire", () => {
    const exp = Math.floor(Date.now() / 1000) + 60;
    const sig = LocalStorageProvider.sign("get", "artworks/a/preview.webp", exp);
    expect(LocalStorageProvider.verify("get", "artworks/a/preview.webp", exp, sig)).toBe(true);
    expect(LocalStorageProvider.verify("get", "artworks/b/preview.webp", exp, sig)).toBe(false);
    expect(LocalStorageProvider.verify("put", "artworks/a/preview.webp", exp, sig)).toBe(false);
    expect(LocalStorageProvider.verify("get", "artworks/a/preview.webp", Math.floor(Date.now() / 1000) - 1, sig)).toBe(false);
  });
});

describe("artwork authorization", () => {
  const art = { profileId: "owner", shareToken: "tok_abc" };
  it("owner or share-token holder only", () => {
    expect(canView(art, { profileId: "owner" })).toBe(true);
    expect(canView(art, { profileId: "other" })).toBe(false);
    expect(canView(art, { profileId: "other", token: "tok_abc" })).toBe(true);
    expect(canView(art, { token: "tok_abX" })).toBe(false);
    expect(canView(art, {})).toBe(false);
  });
});
