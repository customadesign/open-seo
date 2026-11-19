import { parseDbTimestampMs } from "@/shared/db-timestamps";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCitationAudits,
  runCitationAudit,
} from "@/serverFunctions/local-seo";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import {
  estimateCitationAuditCost,
  googleBusinessIdentifier,
} from "@/shared/local-seo";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import type { LocalBusinessProfile } from "@/types/schemas/local-seo";

const outcomes = {
  confirmed_match: "Listing matches",
  confirmed_mismatch: "Listing details differ",
  found_unverified: "Listing found · incomplete evidence",
  not_found: "No matching listing found",
  blocked: "Check blocked",
};
function explainError(error: Error) {
  if (/timed?\s*out|timeout/i.test(error.message))
    return "The listing provider took too long to respond. Try the check again in a moment.";
  return getStandardErrorMessage(error);
}

export function CitationCheck({
  projectId,
  profile,
  canManage,
}: {
  projectId: string;
  profile: LocalBusinessProfile;
  canManage: boolean;
}) {
  const client = useQueryClient();
  const [selected, setSelected] = useState("");
  const key = ["local-seo", "citations", projectId, profile.id];
  const history = useQuery({
    queryKey: key,
    queryFn: () =>
      getCitationAudits({
        data: { projectId, profileId: profile.id, limit: 100 },
      }),
  });
  const check = useMutation({
    mutationFn: () =>
      runCitationAudit({
        data: {
          projectId,
          profileId: profile.id,
          radiusKm: 5,
          resultLimit: 20,
        },
      }),
    onSuccess: (r) => setSelected(r.run.id),
    onError: () => setSelected(""),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const runs = history.data?.runs ?? [];
  const run = runs.find((r) => r.id === selected) ?? runs[0];
  const detail = useQuery({
    queryKey: ["local-seo", "citation-detail", projectId, run?.id, run?.status],
    enabled: !!run,
    queryFn: () =>
      getCitationAudits({ data: { projectId, auditRunId: run.id, limit: 1 } }),
  });
  const hosted = isHostedClientAuthMode();
  const identifier = googleBusinessIdentifier(profile);
  const cost = estimateCitationAuditCost(20, hosted, identifier);
  const observation = detail.data?.observations.find(
    (o) => o.directoryKey === "google_business",
  );
  return (
    <section className="space-y-3 rounded-xl border border-base-300 bg-base-100 p-5 sm:p-6">
      <h2 className="font-semibold">2. Check Google Business</h2>
      <p className="text-sm">
        {identifier ? (
          <>
            Check <strong>{profile.name}</strong> using its saved Google{" "}
            {identifier.startsWith("cid:") ? "CID" : "Place ID"}.
          </>
        ) : (
          <>
            Search for <strong>{profile.name}</strong> within 5 km of{" "}
            {profile.latitude}, {profile.longitude}.
          </>
        )}
      </p>
      <p className="text-xs">
        {identifier ? "One business profile" : "Up to 20 listings"} · estimated
        maximum ${cost.costUsd.toFixed(4)}{" "}
        {hosted && `(${cost.costCredits} credits)`}
      </p>
      <button
        className="btn btn-outline btn-sm"
        disabled={!canManage || check.isPending}
        onClick={() => check.mutate()}
      >
        {check.isPending ? "Checking…" : "Check Google Business"}
      </button>
      {(check.error || history.error || detail.error) && (
        <p role="alert" className="text-error">
          {explainError(
            check.error ??
              history.error ??
              detail.error ??
              new Error("Check failed"),
          )}
        </p>
      )}
      {run ? (
        <div className="space-y-2 border-t border-base-300 pt-3">
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Check history
            <select
              className="select select-bordered max-w-full"
              value={run.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(
                    parseDbTimestampMs(r.startedAt) ?? NaN,
                  ).toLocaleString()}{" "}
                  · {r.status}
                </option>
              ))}
            </select>
          </label>
          {run.status === "failed" ? (
            <p role="alert">
              Check failed.{" "}
              {explainError(
                new Error(
                  run.errorMessage ??
                    "The provider could not complete this check.",
                ),
              )}
            </p>
          ) : observation ? (
            <>
              <h3 className="font-semibold">{outcomes[observation.status]}</h3>
              <p className="text-sm">{observation.evidenceNote}</p>
              {observation.observedName ||
              observation.status.startsWith("confirmed") ||
              observation.status === "found_unverified" ? (
                <dl className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      [
                        "Name",
                        observation.observedName,
                        observation.nameMatches,
                      ],
                      [
                        "Address",
                        observation.observedAddress,
                        observation.addressMatches,
                      ],
                      [
                        "Phone",
                        observation.observedPhone,
                        observation.phoneMatches,
                      ],
                      [
                        "Website",
                        observation.observedWebsiteUrl,
                        observation.websiteMatches,
                      ],
                    ] as const
                  ).map(([label, value, matches]) => (
                    <div
                      key={label}
                      className="rounded bg-base-200 p-2 text-sm"
                    >
                      <dt className="font-semibold">
                        {label} ·{" "}
                        {matches === null
                          ? "Unverified"
                          : matches
                            ? "Match"
                            : "Mismatch"}
                      </dt>
                      <dd className="break-words">{value ?? "Unavailable"}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
              {observation.sourceUrl && (
                <SafeExternalLink
                  url={observation.sourceUrl}
                  className="link text-sm"
                  label="View listing evidence"
                />
              )}
            </>
          ) : (
            <p>
              {detail.isPending
                ? "Loading listing evidence…"
                : run.status === "running"
                  ? "Check in progress."
                  : "No Google Business observation in this audit."}
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm">
          {history.isPending
            ? "Loading checks…"
            : "No checks yet. Run a check to compare listing details."}
        </p>
      )}
    </section>
  );
}
