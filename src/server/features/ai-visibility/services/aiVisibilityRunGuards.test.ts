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

// --- Tester-added cases (uncommitted) ---
function assertStructurallyPlain(value: unknown, path = "params"): void {
  if (value === null || typeof value !== "object") {
    expect(typeof value, path).not.toBe("function");
    return;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (Array.isArray(value)) {
    expect(proto, path).toBe(Array.prototype);
  } else {
    expect(proto, path).toBe(Object.prototype);
  }
  for (const key of Reflect.ownKeys(value)) {
    const desc = Object.getOwnPropertyDescriptor(value, key);
    expect(desc?.get, `${path}.${String(key)} getter`).toBeUndefined();
    expect(typeof key, `${path} symbol key`).toBe("string");
    if (Array.isArray(value) && key === "length") continue;
    assertStructurallyPlain(desc?.value, `${path}.${String(key)}`);
  }
}

describe("beginAiVisibilityRun (tester extras)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.tryCreateRun.mockResolvedValue(true);
    mocks.getRunById.mockResolvedValue({ status: "pending" });
    mocks.get.mockRejectedValue(new Error("instance.not_found"));
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("sends a deeply plain params tree even when the context nests null-proto objects and getters", async () => {
    const nested = Object.create(null) as Record<string, unknown>;
    nested.role = "owner";
    const context = Object.create(null) as Record<string, unknown>;
    Object.assign(context, input.billingCustomer, {
      access: nested,
      project: nested,
    });
    Object.defineProperty(context, "lazy", {
      enumerable: true,
      get: () => ({ boom: true }),
    });
    let captured: unknown;
    mocks.create.mockImplementation(async ({ params }) => {
      captured = params;
    });
    const result = await beginAiVisibilityRun({
      ...input,
      billingCustomer: context as unknown as BillingCustomerContext,
    });
    expect(result.ok).toBe(true);
    assertStructurallyPlain(captured);
    expect(
      (captured as { billingCustomer: unknown }).billingCustomer,
    ).toStrictEqual(input.billingCustomer);
  });

  it("omits projectId when the billing context has none", async () => {
    let captured: { billingCustomer: Record<string, unknown> } | undefined;
    mocks.create.mockImplementation(async ({ params }) => {
      captured = params as unknown as typeof captured;
    });
    const { projectId: _omit, ...noProject } = input.billingCustomer;
    await beginAiVisibilityRun({ ...input, billingCustomer: noProject });
    expect(captured?.billingCustomer).not.toHaveProperty("projectId");
  });

  it("keeps the DataCloneError DOMException message", async () => {
    mocks.create.mockRejectedValue(
      new DOMException(
        'Could not serialize object of type "Object". This type does not support serialization.',
        "DataCloneError",
      ),
    );
    await expect(beginAiVisibilityRun(input)).rejects.toBeInstanceOf(
      DOMException,
    );
    expect(mocks.updateRun.mock.calls[0]?.[1]?.errorMessage).toBe(
      'Failed to start AI visibility workflow: Could not serialize object of type "Object". This type does not support serialization.',
    );
  });

  it("still releases the slot and rethrows the original when error.message is not a string", async () => {
    const weird = new Error("x");
    Object.defineProperty(weird, "message", { value: 42 });
    mocks.create.mockRejectedValue(weird);
    await expect(beginAiVisibilityRun(input)).rejects.toBe(weird);
    expect(mocks.updateRun).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ status: "failed" }),
    );
  });

  it("still releases the slot and rethrows the original when error.message getter throws", async () => {
    const weird = new Error("x");
    Object.defineProperty(weird, "message", {
      get() {
        throw new Error("getter boom");
      },
    });
    mocks.create.mockRejectedValue(weird);
    await expect(beginAiVisibilityRun(input)).rejects.toBe(weird);
    expect(mocks.updateRun).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ status: "failed" }),
    );
  });

  it("sanitizes adversarial ~1MB messages quickly and bounds the stored length", async () => {
    const payloads = [
      'token="'.repeat(150_000),
      `token${" ".repeat(1_000_000)}`,
      "token=".repeat(170_000),
      "a".repeat(1_000_000),
      "Bearer ".repeat(150_000),
      "https://".repeat(130_000),
      "api_key ".repeat(120_000) + ":",
    ];
    for (const payload of payloads) {
      vi.mocked(mocks.updateRun).mockClear();
      mocks.create.mockRejectedValue(new Error(payload));
      const started = performance.now();
      await expect(beginAiVisibilityRun(input)).rejects.toThrow();
      const elapsed = performance.now() - started;
      expect(elapsed, payload.slice(0, 12)).toBeLessThan(500);
      const stored = mocks.updateRun.mock.calls[0]?.[1]?.errorMessage ?? "";
      expect(stored.length).toBeLessThanOrEqual(
        "Failed to start AI visibility workflow: ".length + 500,
      );
    }
  });

  it("redacts underscore-prefixed secret keys (client_secret, access_token)", async () => {
    mocks.create.mockRejectedValue(
      new Error("bad config client_secret=abc123 access_token=xyz789"),
    );
    await expect(beginAiVisibilityRun(input)).rejects.toThrow();
    const stored = mocks.updateRun.mock.calls[0]?.[1]?.errorMessage ?? "";
    expect(stored).not.toContain("abc123");
    expect(stored).not.toContain("xyz789");
  });

  it("characterization: what non-secret text gets mangled", async () => {
    const msg =
      "Workflow instance 176b834b-d316-48c9-81c9-318f834bb4dc already exists; basic validation failed; Authorization: Bearer abc";
    mocks.create.mockRejectedValue(new Error(msg));
    await expect(beginAiVisibilityRun(input)).rejects.toThrow();
    const stored = mocks.updateRun.mock.calls[0]?.[1]?.errorMessage ?? "";
    console.info("[tester] mangled ->", stored);
    expect(stored).not.toContain("abc");
  });
});
