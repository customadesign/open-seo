import { describe, expect, it, vi } from "vitest";
import type { LocalBusinessProfile } from "@/types/schemas/local-seo";
import {
  buildGoogleBusinessEvidence,
  classifyCitationEvidence,
} from "./CitationAuditService";
vi.mock("cloudflare:workers", () => ({ env: {} }));
const business: LocalBusinessProfile = {
  id: "test-profile",
  projectId: "test-project",
  name: "Example Locator",
  addressLine1: "6227 Palo Pinto Ave",
  addressLine2: null,
  locality: "Dallas",
  region: "TX",
  postalCode: "75214",
  countryCode: "US",
  phone: "2145550100",
  websiteUrl: "https://example.test",
  latitude: 32.8202957,
  longitude: -96.7575692,
  googlePlaceId: "test-place",
  googleCid: "10001",
  isPrimary: true,
  verifiedAt: null,
  createdAt: "2026-11-19T00:00:00.000Z",
  updatedAt: "2026-11-19T00:00:00.000Z",
};

describe("NAP normalization edge cases", () => {
  const profile = { ...business, phone: "+1 214-555-0100" };
  const classify = (row: Record<string, unknown>) =>
    classifyCitationEvidence(
      profile,
      buildGoogleBusinessEvidence(
        profile,
        [{ place_id: business.googlePlaceId, ...row }],
        5,
      ),
    );

  it("address: DataForSEO-style address without trailing country", () => {
    // Business Listings `address` is typically "street, city, ST zip" with
    // the country only in address_info. Profile includes countryCode "US".
    expect(
      classify({ address: "6227 Palo Pinto Ave, Dallas, TX 75214" })
        .addressMatches,
    ).toBe(true);
  });
  it("address: with ', United States' suffix", () => {
    expect(
      classify({
        address: "6227 Palo Pinto Ave, Dallas, TX 75214, United States",
      }).addressMatches,
    ).toBe(true);
  });
  it("address: ZIP+4", () => {
    expect(
      classify({ address: "6227 Palo Pinto Ave, Dallas, TX 75214-1234, US" })
        .addressMatches,
    ).toBe(true);
  });
  it("address: full state name", () => {
    expect(
      classify({ address: "6227 Palo Pinto Avenue, Dallas, Texas 75214, US" })
        .addressMatches,
    ).toBe(true);
  });
  it("address: suite forms (#200 / Ste. 200 / Suite 200) on either side", () => {
    const p = { ...profile, addressLine2: "Suite 200" };
    for (const address of [
      "6227 Palo Pinto Ave #200, Dallas, TX 75214, US",
      "6227 Palo Pinto Ave Ste. 200, Dallas, TX 75214, US",
      "6227 Palo Pinto Ave, Dallas, TX 75214, US",
    ]) {
      const cls = classifyCitationEvidence(
        p,
        buildGoogleBusinessEvidence(
          p,
          [{ place_id: business.googlePlaceId, address }],
          5,
        ),
      );
      expect(cls.addressMatches, address).toBe(true);
    }
  });
  it("phone: +1 / dotted / parenthesised formats", () => {
    for (const phone of [
      "(214) 555-0100",
      "214.555.0100",
      "+12145550100",
      "1-214-555-0100",
    ])
      expect(classify({ phone }).phoneMatches, phone).toBe(true);
  });
  it("name: punctuation and LLC suffix", () => {
    const p = { ...profile, name: "Smith & Sons, LLC" };
    const cls = classifyCitationEvidence(
      p,
      buildGoogleBusinessEvidence(
        p,
        [{ place_id: business.googlePlaceId, title: "Smith and Sons" }],
        5,
      ),
    );
    expect(cls.nameMatches).toBe(true);
  });
  it("missing fields on the listing stay Unverified (null), never mismatch", () => {
    const cls = classify({});
    expect(cls).toMatchObject({
      nameMatches: null,
      addressMatches: null,
      phoneMatches: null,
      websiteMatches: null,
      status: "found_unverified",
    });
  });
  it("rating object missing / malformed does not crash evidence", () => {
    const e = buildGoogleBusinessEvidence(
      business,
      [{ place_id: business.googlePlaceId, rating: "4.5", cid: 123 }],
      5,
    );
    expect(e.evidenceNote).toContain("Rating: unavailable");
    expect(e.evidenceNote).toContain("CID: unavailable");
  });
});
