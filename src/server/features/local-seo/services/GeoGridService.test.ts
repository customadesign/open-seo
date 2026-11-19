import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  aggregateGeoGridRanks,
  computeNextGeoGridRun,
  GeoGridService,
  matchLocalBusinessResult,
  nextFutureGeoGridRun,
  planGeoGrid,
} from "./GeoGridService";

const repositoryMocks = vi.hoisted(() => ({
  getGeoGridConfig: vi.fn(),
  getActiveGeoGridRun: vi.fn(),
  failStaleGeoGridRun: vi.fn(),
  getProfileById: vi.fn(),
  getLatestFailedGeoGridRun: vi.fn(),
  claimFailedGeoGridRun: vi.fn(),
  getGeoGridRun: vi.fn(),
  getGeoGridCells: vi.fn(),
  createGeoGridRun: vi.fn(),
  insertGeoGridCellClaimed: vi.fn(),
  updateGeoGridRun: vi.fn(),
  markGeoGridConfigRun: vi.fn(),
  createGeoGridConfig: vi.fn(),
  updateSchedule: vi.fn(),
  isHostedServerAuthMode: vi.fn(),
}));
const localSearchMock = vi.hoisted(() => vi.fn());

vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/db/runBatch", () => ({
  executeInBatches: vi.fn(),
  runBatch: vi.fn(),
}));
vi.mock("@/server/features/local-seo/repositories/LocalSeoRepository", () => ({
  LocalSeoRepository: repositoryMocks,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({ serp: { local: localSearchMock } }),
}));
vi.mock("@/server/lib/runtime-env", () => ({
  getOptionalEnvValue: vi.fn(),
  isHostedServerAuthMode: repositoryMocks.isHostedServerAuthMode,
}));

describe("geo-grid recurring cost approval", () => {
  const input = {
    projectId: "075aafad-fd80-4e2d-9dde-5c6b46af40c5",
    profileId: "48e817f8-9b75-48c0-9854-9357668854b4",
    keyword: "sign shop",
    centerLatitude: 33.1294592,
    centerLongitude: -117.1201598,
    gridSize: 5,
    radiusMeters: 1_500,
    languageCode: "en",
    device: "mobile" as const,
    scheduleInterval: "weekly" as const,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    repositoryMocks.getProfileById.mockResolvedValue({ id: input.profileId });
    repositoryMocks.isHostedServerAuthMode.mockResolvedValue(true);
    repositoryMocks.createGeoGridConfig.mockResolvedValue({ id: "config-1" });
  });

  it("rejects a stale recurring approval below the fresh estimate", async () => {
    await expect(
      GeoGridService.createConfig({
        ...input,
        maxEstimatedScheduledCheckCredits: 74,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(repositoryMocks.createGeoGridConfig).not.toHaveBeenCalled();
  });

  it("checks the stored grid size before approving a new schedule", async () => {
    repositoryMocks.getGeoGridConfig.mockResolvedValue({
      id: "tracker",
      gridSize: 5,
    });
    await expect(
      GeoGridService.updateSchedule({
        configId: "tracker",
        projectId: input.projectId,
        scheduleInterval: "weekly",
        maxEstimatedScheduledCheckCredits: 74,
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
    expect(repositoryMocks.updateSchedule).not.toHaveBeenCalled();
  });

  it("clears the next scheduled run when switched back to manual", async () => {
    repositoryMocks.getGeoGridConfig.mockResolvedValue({
      id: "tracker",
      gridSize: 5,
    });
    repositoryMocks.updateSchedule.mockResolvedValue({ id: "tracker" });
    await GeoGridService.updateSchedule({
      configId: "tracker",
      projectId: input.projectId,
      scheduleInterval: "manual",
    });
    expect(repositoryMocks.updateSchedule).toHaveBeenCalledWith(
      "tracker",
      input.projectId,
      "manual",
      null,
    );
  });

  it("persists a recurring config after the current estimate is approved", async () => {
    await GeoGridService.createConfig({
      ...input,
      maxEstimatedScheduledCheckCredits: 75,
    });

    expect(repositoryMocks.createGeoGridConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        scheduleInterval: "weekly",
        gridSize: 5,
      }),
    );
    expect(
      repositoryMocks.createGeoGridConfig.mock.calls[0]?.[0],
    ).not.toHaveProperty("maxEstimatedScheduledCheckCredits");
  });
});

describe("computeNextGeoGridRun", () => {
  it("keeps daily and weekly schedules on their UTC anchor", () => {
    expect(computeNextGeoGridRun("daily", "2026-08-13T04:30:00.000Z")).toBe(
      "2026-08-14T04:30:00.000Z",
    );
    expect(computeNextGeoGridRun("weekly", "2026-08-13T04:30:00.000Z")).toBe(
      "2026-08-20T04:30:00.000Z",
    );
  });

  it("clamps month-end schedules instead of skipping February", () => {
    expect(computeNextGeoGridRun("monthly", "2027-01-31T04:30:00.000Z")).toBe(
      "2027-02-28T04:30:00.000Z",
    );
  });

  it("skips the occurrences a stopped deployment missed", () => {
    // A week of missed daily runs must land in the future in one step —
    // advancing a single day would leave the config due on every tick, and
    // each tick starts another metered grid.
    expect(
      nextFutureGeoGridRun(
        "daily",
        "2026-08-06T04:30:00.000Z",
        new Date("2026-08-13T10:00:00.000Z"),
      ),
    ).toBe("2026-08-14T04:30:00.000Z");
  });
});

describe("stale geo-grid recovery", () => {
  const config = {
    id: "config-1",
    projectId: "project-1",
    profileId: "profile-1",
  };
  const billingCustomer = {
    organizationId: "organization-1",
    userEmail: "owner@example.com",
    userId: "user-1",
    projectId: config.projectId,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    repositoryMocks.getGeoGridConfig.mockResolvedValue(config);
  });

  it("returns a recent active run without releasing it", async () => {
    const startedAt = new Date(Date.now() - 5 * 60 * 1_000).toISOString();
    const activeRun = {
      id: "run-1",
      status: "running",
      attemptToken: "attempt-1",
      startedAt,
      attemptStartedAt: startedAt,
    };
    repositoryMocks.getActiveGeoGridRun.mockResolvedValue(activeRun);

    await expect(
      GeoGridService.runGrid({
        configId: config.id,
        projectId: config.projectId,
        billingCustomer,
      }),
    ).resolves.toEqual({ started: false, run: activeRun });
    expect(repositoryMocks.failStaleGeoGridRun).not.toHaveBeenCalled();
  });

  it("keeps a resumed attempt active when the original run is old", async () => {
    const activeRun = {
      id: "run-resumed",
      status: "running",
      attemptToken: "attempt-new",
      startedAt: new Date(Date.now() - 31 * 60 * 1_000).toISOString(),
      attemptStartedAt: new Date(Date.now() - 60_000).toISOString(),
    };
    repositoryMocks.getActiveGeoGridRun.mockResolvedValue(activeRun);

    await expect(
      GeoGridService.runGrid({
        configId: config.id,
        projectId: config.projectId,
        billingCustomer,
      }),
    ).resolves.toEqual({ started: false, run: activeRun });
    expect(repositoryMocks.failStaleGeoGridRun).not.toHaveBeenCalled();
  });

  it("releases an active run after the recovery window before retrying", async () => {
    const startedAt = new Date(Date.now() - 31 * 60 * 1_000).toISOString();
    const activeRun = {
      id: "run-stale",
      status: "running",
      attemptToken: "attempt-1",
      startedAt,
      attemptStartedAt: startedAt,
    };
    repositoryMocks.getActiveGeoGridRun.mockResolvedValue(activeRun);
    repositoryMocks.failStaleGeoGridRun.mockResolvedValue({
      ...activeRun,
      status: "failed",
    });
    repositoryMocks.getProfileById.mockResolvedValue(null);

    await expect(
      GeoGridService.runGrid({
        configId: config.id,
        projectId: config.projectId,
        billingCustomer,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(repositoryMocks.failStaleGeoGridRun).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: activeRun.id,
        projectId: config.projectId,
        observedStartedAt: activeRun.startedAt,
      }),
    );
  });

  it("does not release a newer attempt from a stale active-run snapshot", async () => {
    const activeRun = {
      id: "run-stale",
      status: "running",
      attemptToken: "attempt-old",
      startedAt: new Date(Date.now() - 31 * 60 * 1_000).toISOString(),
      attemptStartedAt: new Date(Date.now() - 31 * 60 * 1_000).toISOString(),
    };
    const currentRun = {
      ...activeRun,
      status: "completed",
      attemptToken: "attempt-new",
    };
    repositoryMocks.getActiveGeoGridRun.mockResolvedValue(activeRun);
    repositoryMocks.failStaleGeoGridRun.mockResolvedValue(null);
    repositoryMocks.getGeoGridRun.mockResolvedValue(currentRun);

    await expect(
      GeoGridService.runGrid({
        configId: config.id,
        projectId: config.projectId,
        billingCustomer,
      }),
    ).resolves.toEqual({ started: false, run: currentRun });
    expect(repositoryMocks.failStaleGeoGridRun).toHaveBeenCalledWith(
      expect.objectContaining({ observedAttemptToken: "attempt-old" }),
    );
  });
});

const target = {
  name: "Murphy Consulting LLC",
  phone: "+1 (214) 555-0100",
  websiteUrl: "https://www.murphy.example/services",
  googlePlaceId: "ChIJ-place",
  googleCid: "123456789",
};

describe("planGeoGrid", () => {
  it("creates a stable odd square centered exactly on the configured point", () => {
    const cells = planGeoGrid({
      centerLatitude: 32.7767,
      centerLongitude: -96.797,
      gridSize: 5,
      radiusMeters: 5_000,
    });

    expect(cells).toHaveLength(25);
    expect(cells[12]).toEqual({
      rowIndex: 2,
      columnIndex: 2,
      latitude: 32.7767,
      longitude: -96.797,
    });
    expect(cells[0].latitude).toBeGreaterThan(cells[20].latitude);
    expect(cells[0].longitude).toBeLessThan(cells[4].longitude);
    expect(new Set(cells.map((cell) => cell.latitude))).toHaveLength(5);
    expect(new Set(cells.map((cell) => cell.longitude))).toHaveLength(5);
  });
});

describe("aggregateGeoGridRanks", () => {
  it("uses every checked cell as the coverage denominator and ranked cells for average rank", () => {
    expect(
      aggregateGeoGridRanks([
        { position: 1 },
        { position: 3 },
        { position: 9 },
        { position: 18 },
        { position: null },
      ]),
    ).toEqual({
      cellsTotal: 5,
      cellsRanked: 4,
      averageRank: 7.75,
      topThreeCoverage: 0.4,
      topTenCoverage: 0.6,
      topTwentyCoverage: 0.8,
    });
  });

  it("reports honest null rank and zero coverage for an empty or unranked grid", () => {
    expect(aggregateGeoGridRanks([])).toEqual({
      cellsTotal: 0,
      cellsRanked: 0,
      averageRank: null,
      topThreeCoverage: 0,
      topTenCoverage: 0,
      topTwentyCoverage: 0,
    });
    expect(aggregateGeoGridRanks([{ position: null }]).averageRank).toBeNull();
  });
});

describe("matchLocalBusinessResult", () => {
  it("uses the strongest identifier even when a weaker match appears first", () => {
    const match = matchLocalBusinessResult(target, [
      {
        title: "Murphy Consulting LLC",
        domain: "murphy.example",
        phone: "+1 (214) 555-0100",
        rank_group: 1,
      },
      {
        title: "Murphy Consulting",
        place_id: "ChIJ-place",
        cid: "123456789",
        rank_group: 7,
        url: "https://maps.google.test/place",
      },
    ]);

    expect(match).toMatchObject({ matchedBy: "place_id", position: 7 });
  });

  it.each([
    [{ googlePlaceId: null }, { cid: "123456789", rank_absolute: 2 }, "cid"],
    [
      { googlePlaceId: null, googleCid: null },
      { phone: "214.555.0100", rank_absolute: 3 },
      "phone",
    ],
    [
      { googlePlaceId: null, googleCid: null, phone: "999" },
      { domain: "www.murphy.example", rank_absolute: 4 },
      "domain",
    ],
    [
      {
        googlePlaceId: null,
        googleCid: null,
        phone: "999",
        websiteUrl: "https://other.example",
      },
      { title: "Murphy Consulting, Inc.", rank_absolute: 5 },
      "name",
    ],
  ] as const)(
    "falls back through the identifier hierarchy",
    (override, row, expected) => {
      expect(
        matchLocalBusinessResult({ ...target, ...override }, [row]).matchedBy,
      ).toBe(expected);
    },
  );

  it("does not infer a ranking when no supported evidence matches", () => {
    expect(
      matchLocalBusinessResult(target, [
        { title: "Different Business", rank_group: 1 },
      ]),
    ).toEqual({
      matchedBy: "none",
      position: null,
      resultTitle: null,
      resultUrl: null,
      providerResultId: null,
    });
  });
});
