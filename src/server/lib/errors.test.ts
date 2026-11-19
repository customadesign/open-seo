import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { describe, expect, it } from "vitest";
import { AppError, toClientError } from "@/server/lib/errors";

describe("toClientError", () => {
  it("sanitizes detailed internal error messages", () => {
    const error = toClientError(
      new AppError(
        "INTERNAL_ERROR",
        "DataForSEO task missing billing metadata (path: Invalid input). Response: {...}",
      ),
    );

    expect(error.message).toBe("INTERNAL_ERROR");
  });

  it("keeps public error codes unchanged", () => {
    const error = toClientError(new AppError("PAYMENT_REQUIRED"));

    expect(error.message).toBe("PAYMENT_REQUIRED");
  });

  it("passes setup-error detail through as CODE: detail", () => {
    const error = toClientError(
      new AppError(
        "AUTH_CONFIG_MISSING",
        "TEAM_DOMAIN must be a full https URL like https://your-team.cloudflareaccess.com",
      ),
    );

    expect(error.message).toBe(
      "AUTH_CONFIG_MISSING: TEAM_DOMAIN must be a full https URL like https://your-team.cloudflareaccess.com",
    );
  });

  it("keeps a detail-less setup error as its bare code", () => {
    const error = toClientError(new AppError("AUTH_CONFIG_MISSING"));

    expect(error.message).toBe("AUTH_CONFIG_MISSING");
  });
});

it.each([
  "Save a business name and valid coordinates in step 1 before checking Google Business.",
  "GEO_GRID_MAPS_ZOOM must be an integer from 3 to 21",
])("shows approved validation guidance: %s", (message) => {
  expect(
    getStandardErrorMessage(
      toClientError(new AppError("VALIDATION_ERROR", message)),
    ),
  ).toBe(message);
});
it("redacts all other validation details", () => {
  expect(
    toClientError(new AppError("VALIDATION_ERROR", "internal detail")).message,
  ).toBe("VALIDATION_ERROR");
});
