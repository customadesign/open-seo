import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { beginAiVisibilityRun } from "./aiVisibilityRunGuards";

const mocks = vi.hoisted(() => ({
  tryCreateRun: vi.fn(),
  getActiveRunForConfig: vi.fn(),
  getRunById: vi.fn(),
  updateRun:
    vi.fn<
      (
        id: string,
        patch: { status?: string; errorMessage?: string | null },
      ) => Promise<void>
    >(),
  create:
    vi.fn<
      (options: {
        id: string;
        params: { billingCustomer: BillingCustomerContext };
      }) => Promise<void>
    >(),
  get: vi.fn(),
}));
vi.mock("cloudflare:workers", () => ({
  env: { AI_VISIBILITY_WORKFLOW: { create: mocks.create, get: mocks.get } },
}));
vi.mock(
  "@/server/features/ai-visibility/repositories/AiVisibilityRepository",
  () => ({ AiVisibilityRepository: mocks }),
);
const input = {
  configId: "config",
  projectId: "project",
  billingCustomer: {
    userId: "user",
    userEmail: "user@example.test",
    organizationId: "org",
    projectId: "project",
  },
  brandName: "Example",
  domain: "example.test",
  locationCode: 2840,
  languageCode: "en",
  providers: ["chatgpt_search" as const],
  observationsTotal: 1,
  maxCostCredits: 100,
  trigger: "manual" as const,
};

describe("beginAiVisibilityRun", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.tryCreateRun.mockResolvedValue(true);
    mocks.getRunById.mockResolvedValue({ status: "pending" });
    mocks.get.mockRejectedValue(new Error("instance.not_found"));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  it("passes a plain billing DTO instead of TanStack's null-prototype context to workflow RPC", async () => {
    // TanStack safeObjectMerge() creates the context with Object.create(null).
    // workerd RPC rejects this even though Node structuredClone accepts it.
    const context = {
      ...input.billingCustomer,
      access: { role: "owner" },
      project: { id: "project" },
    };
    Object.setPrototypeOf(context, null);
    mocks.create.mockImplementation(async ({ params }) => {
      expect(Object.getPrototypeOf(params.billingCustomer)).toBe(
        Object.prototype,
      );
      expect(params.billingCustomer).toEqual(input.billingCustomer);
    });
    const result = await beginAiVisibilityRun({
      ...input,
      billingCustomer: context,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error("Expected workflow startup to succeed");
    expect(result.runId).toEqual(expect.any(String));
  });
  it("stores and logs the underlying startup error and rethrows it", async () => {
    const error = new Error("Workflow binding unavailable");
    mocks.create.mockRejectedValue(error);
    await expect(beginAiVisibilityRun(input)).rejects.toBe(error);
    expect(mocks.updateRun).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        status: "failed",
        errorMessage:
          "Failed to start AI visibility workflow: Workflow binding unavailable",
      }),
    );
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("Workflow binding unavailable"),
    );
  });
  it("redacts credentials and URLs before storing or logging the cause", async () => {
    mocks.create.mockRejectedValue(
      new Error(
        "Request https://user:pass@example.test/?key=hidden failed: token=private-token Bearer private-auth sk-secretkey",
      ),
    );
    await expect(beginAiVisibilityRun(input)).rejects.toThrow();
    const stored = mocks.updateRun.mock.calls[0]?.[1]?.errorMessage;
    expect(stored).toContain("Request [redacted URL] failed");
    for (const secret of [
      "user:pass",
      "hidden",
      "private-token",
      "private-auth",
      "sk-secretkey",
    ]) {
      expect(stored).not.toContain(secret);
      expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(
        secret,
      );
    }
  });
});
