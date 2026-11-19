import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalBusinessProfile } from "@/types/schemas/local-seo";
import { CitationAuditService } from "./CitationAuditService";

// "Check Google Business" end to end at the service entry point, with the
// DataForSEO Business Listings provider mocked (no paid calls).

const mocks = vi.hoisted(() => ({
  getProfileById: vi.fn(),
  createCitationAuditRun: vi.fn(),
  updateCitationAuditRun: vi.fn(),
  insertCitationObservations: vi.fn(),
  myBusinessInfo: vi.fn(),
}));

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/server/features/local-seo/repositories/LocalSeoRepository", () => ({
  LocalSeoRepository: {
    getProfileById: mocks.getProfileById,
    createCitationAuditRun: mocks.createCitationAuditRun,
    updateCitationAuditRun: mocks.updateCitationAuditRun,
    insertCitationObservations: mocks.insertCitationObservations,
  },
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({
    business: { myBusinessInfo: mocks.myBusinessInfo },
  }),
}));

const profile: LocalBusinessProfile = {
  id: "22222222-2222-4222-8222-222222222222",
  projectId: "11111111-1111-4111-8111-111111111111",
  name: "Example Electric LLC",
  addressLine1: "123 Main Street",
  addressLine2: null,
  locality: "Dallas",
  region: "TX",
  postalCode: "75201",
  countryCode: "US",
  phone: "+1 214-555-0100",
  websiteUrl: "https://example-electric.test",
  latitude: 32.7767,
  longitude: -96.797,
  googlePlaceId: "place-1",
  googleCid: "1234567890123456789",
  isPrimary: true,
  verifiedAt: null,
  createdAt: "2026-08-13T00:00:00.000Z",
  updatedAt: "2026-08-13T00:00:00.000Z",
};

// A Business Listings Search item that agrees with the profile on every field.
// `address` follows the provider's documented shape, which omits the country
// (it lives in `address_info.country_code`).
function listing(overrides: Record<string, unknown> = {}) {
  return {
    place_id: "place-1",
    cid: "1234567890123456789",
    title: "Example Electric",
    address: "123 Main St, Dallas, TX 75201",
    address_info: {
      address: "123 Main St",
      city: "Dallas",
      zip: "75201",
      region: "Texas",
      country_code: "US",
    },
    phone: "(214) 555-0100",
    url: "https://example-electric.test/",
    check_url: "https://www.google.com/maps?cid=1234567890123456789",
    rating: {
      rating_type: "Max5",
      value: 4.7,
      votes_count: 128,
      rating_max: 5,
    },
    ...overrides,
  };
}

function runAudit() {
  return CitationAuditService.runProviderAudit({
    projectId: profile.projectId,
    profileId: profile.id,
    radiusKm: 5,
    resultLimit: 20,
    billingCustomer: {
      organizationId: "org-1",
      userId: "user-1",
      userEmail: "user@example.com",
      projectId: profile.projectId,
    },
  });
}

describe("Check Google Business (citation provider audit)", () => {
  beforeEach(() => {
    mocks.getProfileById.mockResolvedValue(profile);
    mocks.createCitationAuditRun.mockResolvedValue({
      id: "run-1",
      projectId: profile.projectId,
      profileId: profile.id,
      status: "running",
    });
    mocks.updateCitationAuditRun.mockImplementation(
      async (_id: string, _projectId: string, patch: object) => ({
        id: "run-1",
        ...patch,
      }),
    );
    mocks.insertCitationObservations.mockResolvedValue(undefined);
  });

  it.each([
    ["place-1", "place_id:place-1"],
    [null, "cid:1234567890123456789"],
  ])(
    "uses the saved identifier %s even when Google adds a city to the name",
    async (place, keyword) => {
      mocks.getProfileById.mockResolvedValue({
        ...profile,
        googlePlaceId: place,
      });
      mocks.myBusinessInfo.mockResolvedValue([
        listing({ title: "Example Electric Dallas" }),
      ]);
      const result = await runAudit();
      expect(mocks.myBusinessInfo).toHaveBeenCalledWith(
        expect.objectContaining({ keyword }),
      );
      expect(result.observations[0]).toMatchObject({
        status: "confirmed_mismatch",
        nameMatches: false,
        addressMatches: true,
      });
      expect(result.observations[0]?.evidenceNote).toContain(
        "Other directories were not checked.",
      );
    },
  );

  it("confirms a complete NAP match and counts it on the run", async () => {
    mocks.myBusinessInfo.mockResolvedValue([listing()]);

    const result = await runAudit();

    expect(mocks.getProfileById).toHaveBeenCalledWith(
      profile.id,
      profile.projectId,
    );
    expect(result.observations[0]).toMatchObject({
      status: "confirmed_match",
      nameMatches: true,
      addressMatches: true,
      phoneMatches: true,
      websiteMatches: true,
      observedName: "Example Electric",
      sourceUrl: "https://www.google.com/maps?cid=1234567890123456789",
    });
    expect(result.run).toMatchObject({
      status: "completed",
      confirmedMatches: 1,
      confirmedMismatches: 0,
    });
  });

  it("flags each mismatched field when the listing disagrees with the profile", async () => {
    mocks.myBusinessInfo.mockResolvedValue([
      listing({
        address_info: undefined,
        address: "900 Elm St, Fort Worth, TX 76102",
        phone: "(817) 555-0199",
      }),
    ]);

    const result = await runAudit();

    expect(result.observations[0]).toMatchObject({
      status: "confirmed_mismatch",
      nameMatches: true,
      addressMatches: false,
      phoneMatches: false,
      websiteMatches: true,
      observedAddress: "900 Elm St, Fort Worth, TX 76102",
      observedPhone: "(817) 555-0199",
    });
    expect(result.run).toMatchObject({ confirmedMismatches: 1 });
  });

  it("puts rating, review count and CID from the listing in the evidence note", async () => {
    mocks.myBusinessInfo.mockResolvedValue([listing()]);

    const [observation] = (await runAudit()).observations;

    expect(observation?.evidenceNote).toContain("4.7");
    expect(observation?.evidenceNote).toContain("128");
    expect(observation?.evidenceNote).toContain("1234567890123456789");
  });

  it("records not_found with what was searched when no listing matches", async () => {
    mocks.myBusinessInfo.mockResolvedValue([
      listing({
        place_id: "other-place",
        cid: "999",
        title: "Different Business",
        phone: "214-555-9999",
        url: "https://different.test",
      }),
    ]);

    const result = await runAudit();

    expect(result.observations[0]).toMatchObject({
      status: "not_found",
      nameMatches: null,
      sourceUrl: null,
    });
    expect(result.run).toMatchObject({ notFound: 1 });
    // The user must be able to see what was searched: business name, the
    // coordinates and the radius sent to Business Listings Search.
    const note = result.observations[0]?.evidenceNote ?? "";
    expect(note).toContain(profile.name);
    expect(note).toMatch(/32\.7767/);
    expect(note).toMatch(/-96\.797/);
    expect(note).toContain("place_id:place-1");
  });

  it("treats an empty provider response as not_found, not as an error", async () => {
    mocks.myBusinessInfo.mockResolvedValue([]);

    const result = await runAudit();

    expect(result.observations[0]).toMatchObject({ status: "not_found" });
    expect(result.run).toMatchObject({ status: "completed", notFound: 1 });
  });

  it("marks the run failed and rethrows when the provider times out", async () => {
    const timeout = new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
    mocks.myBusinessInfo.mockRejectedValue(timeout);

    await expect(runAudit()).rejects.toThrow();

    expect(mocks.insertCitationObservations).not.toHaveBeenCalled();
    expect(mocks.updateCitationAuditRun).toHaveBeenCalledWith(
      "run-1",
      profile.projectId,
      expect.objectContaining({
        status: "failed",
        errorMessage: timeout.message,
      }),
    );
  });

  it("rejects incomplete saved search details before the metered request", async () => {
    mocks.getProfileById.mockResolvedValue({ ...profile, name: "   " });
    await expect(runAudit()).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
    expect(mocks.createCitationAuditRun).not.toHaveBeenCalled();
    expect(mocks.myBusinessInfo).not.toHaveBeenCalled();
  });

  it("fails fast without a provider call when the project has no business profile", async () => {
    mocks.getProfileById.mockResolvedValue(null);

    await expect(runAudit()).rejects.toMatchObject({ code: "NOT_FOUND" });

    expect(mocks.myBusinessInfo).not.toHaveBeenCalled();
    expect(mocks.createCitationAuditRun).not.toHaveBeenCalled();
  });
});
