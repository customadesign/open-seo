import {
  normalizeAddress,
  normalizeBusinessName,
  normalizePhone,
  normalizeWebsite,
} from "./citationNormalization";
export {
  normalizeAddress,
  normalizeBusinessName,
  normalizePhone,
  normalizeWebsite,
} from "./citationNormalization";
import type { z } from "zod";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { LocalSeoRepository } from "@/server/features/local-seo/repositories/LocalSeoRepository";
import { buildGoogleBusinessEvidence } from "./googleBusinessEvidence";
export { buildGoogleBusinessEvidence } from "./googleBusinessEvidence";
import { createDataforseoClient } from "@/server/lib/dataforseo";
import { googleBusinessIdentifier } from "@/shared/local-seo";
import { AppError, localSeoValidationMessages } from "@/server/lib/errors";
import type {
  LocalBusinessProfile,
  recordCitationAuditSchema,
  runCitationAuditSchema,
} from "@/types/schemas/local-seo";
import {
  citationClassificationResultSchema,
  saveLocalBusinessProfileSchema,
} from "@/types/schemas/local-seo";

type CitationEvidence = z.infer<
  typeof recordCitationAuditSchema
>["observations"][number];
type RunCitationAuditInput = z.infer<typeof runCitationAuditSchema>;

const CITATION_PROVIDER_COVERAGE = {
  provider: "dataforseo_business_listings",
  checkedDirectoryKeys: ["google_business"],
  multiDirectoryCoverage: false,
  limitation:
    "This provider run checks Google Business evidence only. Other directories require manual or agent-supplied evidence and are not classified by this run.",
} as const;

function knownComparison(
  observed: string | null | undefined,
  expected: string,
  normalize: (value: string) => string,
) {
  if (observed == null || observed.trim() === "") return null;
  const observedValue = normalize(observed);
  const expectedValue = normalize(expected);
  return observedValue !== "" && expectedValue !== ""
    ? observedValue === expectedValue
    : null;
}

function expectedAddress(profile: LocalBusinessProfile) {
  return [
    profile.addressLine1,
    profile.addressLine2,
    profile.locality,
    profile.region,
    profile.postalCode,
    profile.countryCode,
  ]
    .filter((value): value is string => value != null && value !== "")
    .join(" ");
}

/**
 * Classifications are evidence based: absent observations stay null and a
 * partial row is found_unverified, never silently counted as a confirmed match.
 */
export function classifyCitationEvidence(
  profile: LocalBusinessProfile,
  evidence: CitationEvidence,
) {
  if (evidence.evidenceKind === "blocked") {
    return citationClassificationResultSchema.parse({
      status: "blocked",
      nameMatches: null,
      addressMatches: null,
      phoneMatches: null,
      websiteMatches: null,
    });
  }
  if (evidence.evidenceKind === "not_found") {
    return citationClassificationResultSchema.parse({
      status: "not_found",
      nameMatches: null,
      addressMatches: null,
      phoneMatches: null,
      websiteMatches: null,
    });
  }

  const comparisons = {
    nameMatches: knownComparison(
      evidence.observedName,
      profile.name,
      normalizeBusinessName,
    ),
    addressMatches: knownComparison(
      evidence.observedAddress,
      expectedAddress(profile),
      (value) => normalizeAddress(value, profile.countryCode),
    ),
    phoneMatches: knownComparison(
      evidence.observedPhone,
      profile.phone,
      normalizePhone,
    ),
    websiteMatches: knownComparison(
      evidence.observedWebsiteUrl,
      profile.websiteUrl,
      normalizeWebsite,
    ),
  };
  const values = Object.values(comparisons);
  const hasMismatch = values.some((value) => value === false);
  const hasUnknown =
    values.some((value) => value === null) || evidence.sourceUrl == null;
  return citationClassificationResultSchema.parse({
    status: hasMismatch
      ? "confirmed_mismatch"
      : hasUnknown
        ? "found_unverified"
        : "confirmed_match",
    ...comparisons,
  });
}

async function createAuditRun(projectId: string, profileId: string) {
  return LocalSeoRepository.createCitationAuditRun({
    id: crypto.randomUUID(),
    projectId,
    profileId,
    status: "running",
  });
}

async function failAuditRun(runId: string, projectId: string, error: unknown) {
  await LocalSeoRepository.updateCitationAuditRun(runId, projectId, {
    status: "failed",
    errorMessage:
      error instanceof Error ? error.message : "Citation audit failed",
    completedAt: new Date().toISOString(),
  });
}

async function completeAuditRun(input: {
  run: Awaited<ReturnType<typeof createAuditRun>>;
  projectId: string;
  profile: LocalBusinessProfile;
  evidence: CitationEvidence[];
}) {
  const observations = input.evidence.map((evidence) => ({
    id: crypto.randomUUID(),
    auditRunId: input.run.id,
    directoryKey: evidence.directoryKey,
    sourceUrl: evidence.sourceUrl ?? null,
    ...classifyCitationEvidence(input.profile, evidence),
    observedName: evidence.observedName ?? null,
    observedAddress: evidence.observedAddress ?? null,
    observedPhone: evidence.observedPhone ?? null,
    observedWebsiteUrl: evidence.observedWebsiteUrl ?? null,
    evidenceNote: evidence.evidenceNote ?? null,
    errorCode: evidence.errorCode ?? null,
    checkedAt: new Date().toISOString(),
  }));
  await LocalSeoRepository.insertCitationObservations(observations);

  const count = (status: (typeof observations)[number]["status"]) =>
    observations.filter((observation) => observation.status === status).length;
  const completed = await LocalSeoRepository.updateCitationAuditRun(
    input.run.id,
    input.projectId,
    {
      status: "completed",
      observationsTotal: observations.length,
      confirmedMatches: count("confirmed_match"),
      confirmedMismatches: count("confirmed_mismatch"),
      foundUnverified: count("found_unverified"),
      notFound: count("not_found"),
      blocked: count("blocked"),
      completedAt: new Date().toISOString(),
    },
  );
  return { run: completed ?? input.run, observations };
}

async function recordAudit(input: z.infer<typeof recordCitationAuditSchema>) {
  const profile = await LocalSeoRepository.getProfileById(
    input.profileId,
    input.projectId,
  );
  if (!profile) {
    throw new AppError("NOT_FOUND", "Local business profile not found");
  }

  const run = await createAuditRun(input.projectId, input.profileId);
  try {
    return await completeAuditRun({
      run,
      projectId: input.projectId,
      profile,
      evidence: input.observations,
    });
  } catch (error) {
    await failAuditRun(run.id, input.projectId, error);
    throw error;
  }
}

async function runProviderAudit(
  input: RunCitationAuditInput & {
    billingCustomer: BillingCustomerContext;
  },
) {
  const profile = input.profileId
    ? await LocalSeoRepository.getProfileById(input.profileId, input.projectId)
    : await LocalSeoRepository.getPrimaryProfile(input.projectId);
  if (!profile) {
    throw new AppError("NOT_FOUND", "Local business profile not found");
  }

  const searchProfile = saveLocalBusinessProfileSchema
    .pick({ name: true, latitude: true, longitude: true })
    .safeParse(profile);
  if (!searchProfile.success) {
    throw new AppError("VALIDATION_ERROR", localSeoValidationMessages.profile);
  }
  const run = await createAuditRun(input.projectId, profile.id);
  try {
    const client = createDataforseoClient(input.billingCustomer);
    const identifier = googleBusinessIdentifier(profile);
    const center = `${profile.latitude},${profile.longitude}`;
    const results = identifier
      ? await client.business.myBusinessInfo({
          keyword: identifier,
          locationCoordinate: `${center},${input.radiusKm * 1000}`,
          creditFeature: "local_seo",
        })
      : await client.business.businessListings({
          titleContains: normalizeBusinessName(profile.name) || profile.name,
          locationCoordinate: `${center},${input.radiusKm}`,
          limit: input.resultLimit,
          creditFeature: "local_seo",
        });
    const completed = await completeAuditRun({
      run,
      projectId: input.projectId,
      profile,
      evidence: [buildGoogleBusinessEvidence(profile, results, input.radiusKm)],
    });
    return {
      ...completed,
      coverage: {
        ...CITATION_PROVIDER_COVERAGE,
        provider: identifier
          ? ("dataforseo_my_business_info" as const)
          : CITATION_PROVIDER_COVERAGE.provider,
      },
    };
  } catch (error) {
    await failAuditRun(run.id, input.projectId, error);
    throw error;
  }
}

async function getAudits(input: {
  projectId: string;
  profileId?: string;
  auditRunId?: string;
  limit: number;
}) {
  if (input.auditRunId) {
    const run = await LocalSeoRepository.getCitationAuditRun(
      input.auditRunId,
      input.projectId,
    );
    if (!run) throw new AppError("NOT_FOUND", "Citation audit not found");
    return {
      runs: [run],
      observations: await LocalSeoRepository.getCitationObservations(
        run.id,
        input.projectId,
      ),
    };
  }
  if (input.profileId) {
    const profile = await LocalSeoRepository.getProfileById(
      input.profileId,
      input.projectId,
    );
    if (!profile) {
      throw new AppError("NOT_FOUND", "Local business profile not found");
    }
  }
  return {
    runs: await LocalSeoRepository.getCitationAuditRuns(input.projectId, input),
    observations: [],
  };
}

export const CitationAuditService = {
  recordAudit,
  runProviderAudit,
  getAudits,
} as const;
