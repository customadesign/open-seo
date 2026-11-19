import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GeoGridService,
  aggregateGeoGridRanks,
  planGeoGrid,
} from "./GeoGridService";
import { describeCell } from "@/client/features/local-seo/grid-cell";

const repo = vi.hoisted(() => ({
  getGeoGridConfig: vi.fn(),
  getActiveGeoGridRun: vi.fn(),
  getProfileById: vi.fn(),
  getLatestFailedGeoGridRun: vi.fn(),
  createGeoGridRun: vi.fn(),
  insertGeoGridCellClaimed: vi.fn(),
  updateGeoGridRun: vi.fn(),
  getGeoGridRun: vi.fn(),
  markGeoGridConfigRun: vi.fn(),
}));
const local = vi.hoisted(() =>
  vi.fn<(input: { locationCoordinate: string }) => Promise<unknown[]>>(),
);
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", () => ({ db: {} }));
vi.mock("@/db/runBatch", () => ({
  executeInBatches: vi.fn(),
  runBatch: vi.fn(),
}));
vi.mock("@/server/features/local-seo/repositories/LocalSeoRepository", () => ({
  LocalSeoRepository: repo,
}));
vi.mock("@/server/lib/dataforseo", () => ({
  createDataforseoClient: () => ({ serp: { local } }),
}));

const config = {
  id: "cfg",
  projectId: "p",
  profileId: "prof",
  keyword: "k",
  centerLatitude: 32.8202957,
  centerLongitude: -96.7575692,
  gridSize: 3,
  radiusMeters: 1000,
  languageCode: "en",
  device: "mobile" as const,
  updatedAt: new Date().toISOString(),
};
const run = {
  id: "run",
  attemptToken: "t",
  status: "running",
  startedAt: new Date().toISOString(),
  attemptStartedAt: new Date().toISOString(),
};

describe("GEO_GRID_MAPS_ZOOM parsing", () => {
  const original = process.env.GEO_GRID_MAPS_ZOOM;
  beforeEach(() => {
    vi.clearAllMocks();
    repo.getGeoGridConfig.mockResolvedValue(config);
    repo.getActiveGeoGridRun.mockResolvedValue(null);
    repo.getProfileById.mockResolvedValue({
      name: "X",
      phone: "",
      websiteUrl: "",
    });
    repo.getLatestFailedGeoGridRun.mockResolvedValue(null);
    repo.createGeoGridRun.mockResolvedValue(run);
    repo.insertGeoGridCellClaimed.mockResolvedValue({ id: "c" });
    repo.updateGeoGridRun.mockResolvedValue(run);
    repo.getGeoGridRun.mockResolvedValue(run);
    local.mockResolvedValue([]);
  });
  afterEach(() => {
    if (original === undefined) delete process.env.GEO_GRID_MAPS_ZOOM;
    else process.env.GEO_GRID_MAPS_ZOOM = original;
  });
  const go = () =>
    GeoGridService.runGrid({
      configId: "cfg",
      projectId: "p",
      billingCustomer: {
        organizationId: "o",
        userId: "u",
        userEmail: "e",
        projectId: "p",
      },
      skipFailedRunResume: true,
    });
  const zoomSent = () =>
    local.mock.calls[0]?.[0].locationCoordinate.split(",")[2];

  it.each([
    [undefined, "13z"],
    ["", "13z"],
    ["13", "13z"],
    [" 15 ", "15z"],
    ["3", "3z"],
    ["21", "21z"],
  ])("env %j -> %s", async (value, expected) => {
    if (value === undefined) delete process.env.GEO_GRID_MAPS_ZOOM;
    else process.env.GEO_GRID_MAPS_ZOOM = value;
    await go();
    expect(zoomSent()).toBe(expected);
  });

  it.each(["2", "22", "13.5", "abc", "-1"])(
    "invalid %j records a failed run without a provider call",
    async (value) => {
      process.env.GEO_GRID_MAPS_ZOOM = value;
      await expect(go()).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
      expect(repo.updateGeoGridRun).toHaveBeenCalledWith(
        run.id,
        config.projectId,
        run.attemptToken,
        expect.objectContaining({
          status: "failed",
          errorMessage: "GEO_GRID_MAPS_ZOOM must be an integer from 3 to 21",
        }),
      );
      expect(local).not.toHaveBeenCalled();
    },
  );

  it('"13z" (the natural way to write a Maps zoom) is accepted', async () => {
    process.env.GEO_GRID_MAPS_ZOOM = "13z";
    await go();
    expect(zoomSent()).toBe("13z");
  });
});

const R = 6_371_008.8; // check against haversine independently
const radians = (degrees: number) => (degrees * Math.PI) / 180;
function haversineKm(
  a: { latitude: number; longitude: number },
  b: { latitude: number; longitude: number },
) {
  const dLat = radians(b.latitude - a.latitude);
  const dLon = radians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(radians(a.latitude)) *
      Math.cos(radians(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return (2 * R * Math.asin(Math.sqrt(h))) / 1000;
}

describe("grid geometry and hover labels", () => {
  const center = {
    latitude: 32.8202957,
    longitude: -96.7575692,
    locality: "Dallas",
  };
  it.each([
    [3, 500],
    [5, 5000],
    [7, 10000],
    [9, 2000],
  ])(
    "size %i radius %i m: spacing even, center exact, edges at radius",
    (size, radius) => {
      const cells = planGeoGrid({
        centerLatitude: center.latitude,
        centerLongitude: center.longitude,
        gridSize: size,
        radiusMeters: radius,
      });
      expect(cells).toHaveLength(size * size);
      const mid = (size - 1) / 2;
      const c = cells.find((x) => x.rowIndex === mid && x.columnIndex === mid)!;
      expect(c.latitude).toBeCloseTo(center.latitude, 6);
      expect(c.longitude).toBeCloseTo(center.longitude, 6);
      const north = cells.find(
        (x) => x.rowIndex === 0 && x.columnIndex === mid,
      )!;
      const east = cells.find(
        (x) => x.rowIndex === mid && x.columnIndex === size - 1,
      )!;
      expect(haversineKm(center, north) * 1000).toBeCloseTo(radius, -1);
      expect(haversineKm(center, east) * 1000).toBeCloseTo(radius, -1);
      expect(north.latitude).toBeGreaterThan(center.latitude); // row 0 = north
      expect(east.longitude).toBeGreaterThan(center.longitude);
    },
  );

  it("hover labels: distance and 8-point bearing match hand calculation", () => {
    const cells = planGeoGrid({
      centerLatitude: center.latitude,
      centerLongitude: center.longitude,
      gridSize: 5,
      radiusMeters: 5000,
    });
    const label = (r: number, c: number) =>
      describeCell(
        {
          ...cells.find((x) => x.rowIndex === r && x.columnIndex === c)!,
          id: "x",
          position: null,
          resultTitle: null,
          runId: "run",
          matchedBy: "none",
          resultUrl: null,
          providerResultId: null,
          checkedAt: "2026-11-19T00:00:00Z",
        },
        center,
      );
    expect(label(2, 2)).toMatch(/^Business location, Dallas/);
    expect(label(0, 2)).toMatch(/^5\.0 km N of/);
    expect(label(4, 2)).toMatch(/^5\.0 km S of/);
    expect(label(2, 4)).toMatch(/^5\.0 km E of/);
    expect(label(2, 0)).toMatch(/^5\.0 km W of/);
    expect(label(0, 4)).toMatch(/^7\.1 km NE of/); // 5*sqrt2
    expect(label(4, 0)).toMatch(/^7\.1 km SW of/);
    expect(label(1, 3)).toMatch(/^3\.5 km NE of/); // 2.5*sqrt2
    expect(label(0, 3)).toMatch(/^5\.6 km NE of/); // 26.6deg from N -> NE sector (22.5-67.5)
    expect(label(1, 0)).toMatch(/^5\.6 km NW of/); // -63.4deg -> NW sector
  });

  it("aggregates: average over found cells, coverage over ALL cells", () => {
    const cells = Array.from({ length: 25 }, (_, i) => ({
      position: i === 12 ? 2 : null,
    }));
    const a = aggregateGeoGridRanks(cells);
    expect(a.averageRank).toBe(2);
    expect(a.topThreeCoverage).toBeCloseTo(0.04);
  });
});

describe("delete while a run is in progress", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GEO_GRID_MAPS_ZOOM;
    repo.getGeoGridConfig.mockResolvedValue(config);
    repo.getActiveGeoGridRun.mockResolvedValue(null);
    repo.getProfileById.mockResolvedValue({
      name: "X",
      phone: "",
      websiteUrl: "",
    });
    repo.getLatestFailedGeoGridRun.mockResolvedValue(null);
    repo.createGeoGridRun.mockResolvedValue(run);
    repo.updateGeoGridRun.mockResolvedValue(run);
  });
  it("stops after at most the in-flight paid call once the run row vanishes", async () => {
    let deleted = false;
    repo.getGeoGridRun.mockImplementation(async () => (deleted ? null : run));
    local.mockImplementation(async () => {
      if (local.mock.calls.length === 3) deleted = true; // tracker deleted during call #3
      return [];
    });
    repo.insertGeoGridCellClaimed.mockImplementation(async () =>
      deleted ? null : { id: "c" },
    );
    await expect(
      GeoGridService.runGrid({
        configId: "cfg",
        projectId: "p",
        billingCustomer: {
          organizationId: "o",
          userId: "u",
          userEmail: "e",
          projectId: "p",
        },
        skipFailedRunResume: true,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(local).toHaveBeenCalledTimes(3); // of 9 cells
    expect(repo.markGeoGridConfigRun).not.toHaveBeenCalled();
  });
});
