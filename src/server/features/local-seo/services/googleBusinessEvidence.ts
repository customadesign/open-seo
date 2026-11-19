import { googleBusinessIdentifier } from "@/shared/local-seo";
import { normalizeBusinessName } from "./citationNormalization";
import { z } from "zod";
import { findLocalBusinessResult } from "./GeoGridService";
import type {
  LocalBusinessProfile,
  recordCitationAuditSchema,
} from "@/types/schemas/local-seo";
type CitationEvidence = z.infer<
  typeof recordCitationAuditSchema
>["observations"][number];

function stringField(row: Record<string, unknown>, key: string) {
  const value = row[key];
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

export function buildGoogleBusinessEvidence(
  profile: LocalBusinessProfile,
  results: Record<string, unknown>[],
  radiusKm?: number,
): CitationEvidence {
  const identifier = googleBusinessIdentifier(profile);
  const search =
    radiusKm == null
      ? ""
      : identifier
        ? `Looked up ${identifier} for “${profile.name}” near ${profile.latitude}, ${profile.longitude}. `
        : `Searched for “${profile.name}” within ${radiusKm} km of ${profile.latitude}, ${profile.longitude}. `;
  let match = findLocalBusinessResult(profile, results);
  if (
    identifier &&
    match?.matchedBy !== "place_id" &&
    match?.matchedBy !== "cid"
  )
    match = null;
  if (!identifier && !match) {
    const name = normalizeBusinessName(profile.name);
    const result =
      name &&
      results.find((row) =>
        ` ${normalizeBusinessName(stringField(row, "title") ?? "")} `.includes(
          ` ${name} `,
        ),
      );
    if (result) match = { result, matchedBy: "name" };
  }
  if (!match) {
    return {
      directoryKey: "google_business",
      evidenceKind: "not_found",
      sourceUrl: null,
      evidenceNote: `${search}${results.length === 0 ? "The search returned no listings." : `None of the ${results.length} returned listings matched the business identifiers.`} Other directories were not checked.`,
      errorCode: null,
    };
  }

  const row = match.result;
  const structured = z
    .object({
      address: z.string().trim().min(1),
      city: z.string().trim().min(1),
      region: z.string().trim().min(1),
      zip: z.string().trim().min(1),
      country_code: z.string().nullish(),
    })
    .safeParse(row.address_info);
  const address = structured.success
    ? [
        structured.data.address,
        structured.data.city,
        structured.data.region,
        structured.data.zip,
        structured.data.country_code,
      ]
        .filter(Boolean)
        .join(", ")
    : stringField(row, "address");
  const domain = stringField(row, "domain");
  const rating = z
    .object({ value: z.number().nullish(), votes_count: z.number().nullish() })
    .safeParse(row.rating);
  const cid = stringField(row, "cid");
  const note = [
    `${search}Google Business result matched by ${match.matchedBy}.`,
    `Rating: ${rating.data?.value ?? "unavailable"}.`,
    `Reviews: ${rating.data?.votes_count ?? "unavailable"}.`,
    `CID: ${cid ?? "unavailable"}.`,
    "Other directories were not checked.",
  ].join(" ");
  return {
    directoryKey: "google_business",
    evidenceKind: "found",
    // `check_url` is DataForSEO's direct search-engine verification URL;
    // the listing `url` is normally the business website, not evidence origin.
    sourceUrl:
      stringField(row, "check_url") ??
      (cid && /^\d+$/.test(cid)
        ? `https://www.google.com/maps?cid=${cid}`
        : null),
    observedName: stringField(row, "title"),
    observedAddress: address,
    observedPhone: stringField(row, "phone"),
    observedWebsiteUrl:
      stringField(row, "url") ?? (domain ? `https://${domain}` : null),
    evidenceNote: note,
    errorCode: null,
  };
}
