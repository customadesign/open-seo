import { expect, it, vi, afterEach } from "vitest";
vi.mock("@/server/lib/runtime-env", () => ({
  getRequiredEnvValue: vi.fn(async () => "test-api-key"),
}));

import { fetchGoogleMyBusinessInfo } from "./business";
afterEach(() => vi.unstubAllGlobals());
function parseDataforseoRequestBody(init: RequestInit | undefined): unknown {
  const body = init?.body;
  if (typeof body !== "string") {
    throw new Error("Expected DataForSEO request body to be a string");
  }
  return JSON.parse(body) as unknown;
}

it("sends the exact Place ID to My Business Info Live and preserves result-level verification and cost", async () => {
  const path = ["v3", "business_data", "google", "my_business_info", "live"];
  const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json({
      status_code: 20000,
      tasks: [
        {
          status_code: 20000,
          path,
          cost: 0.0054,
          result_count: 1,
          result: [
            {
              check_url: "https://maps.google.com/",
              items: [
                {
                  type: "google_business_info",
                  place_id: "test-id",
                  title: "Example Dallas",
                },
              ],
            },
          ],
        },
      ],
    }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const result = await fetchGoogleMyBusinessInfo({
    keyword: "place_id:test-id",
    locationCoordinate: "32,-96,5000",
  });
  const call = fetchMock.mock.calls[0];
  expect(call[0]).toBe("https://api.dataforseo.com/" + path.join("/"));
  expect(parseDataforseoRequestBody(call[1])).toEqual([
    {
      keyword: "place_id:test-id",
      location_coordinate: "32,-96,5000",
      language_code: "en",
    },
  ]);
  expect(result.data[0]).toMatchObject({
    place_id: "test-id",
    check_url: "https://maps.google.com/",
  });
  expect(result.billing).toEqual({ path, costUsd: 0.0054 });
});
