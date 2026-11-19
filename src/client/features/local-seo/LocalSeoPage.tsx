import { BusinessProfileEditor } from "./BusinessProfileEditor";
import { ListingsConnection } from "./ListingsConnection";
import { Field } from "./Field";
import { CitationCheck } from "./CitationCheck";
import { GridResults } from "./GridResults";
import { TrackerSchedule } from "./TrackerSchedule";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, MapPinned } from "lucide-react";
import { toast } from "sonner";
import { useWorkspaceAccess } from "@/client/features/auth/useWorkspaceAccess";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { estimateGeoGridRunCost } from "@/shared/local-seo";
import {
  createGeoGridConfig,
  deleteGeoGridConfig,
  getGeoGridConfigs,
  getLocalBusinessProfiles,
  getLocalListingStatus,
} from "@/serverFunctions/local-seo";
import type {
  GeoGridConfig,
  LocalBusinessProfile,
} from "@/types/schemas/local-seo";

function GeoGridPanel({
  projectId,
  profile,
  configs,
  canManage,
}: {
  projectId: string;
  profile: LocalBusinessProfile;
  canManage: boolean;
  configs: GeoGridConfig[];
}) {
  const queryClient = useQueryClient();
  const [keyword, setKeyword] = useState("");
  const [gridSize, setGridSize] = useState(5);
  const [radiusMeters, setRadiusMeters] = useState(5000);
  const hosted = isHostedClientAuthMode();
  const runEstimate = estimateGeoGridRunCost(gridSize, hosted);
  const create = useMutation({
    mutationFn: () =>
      createGeoGridConfig({
        data: {
          projectId,
          profileId: profile.id,
          keyword,
          centerLatitude: profile.latitude,
          centerLongitude: profile.longitude,
          gridSize,
          radiusMeters,
          languageCode: "en",
          device: "mobile",
          scheduleInterval: "manual",
        },
      }),
    onSuccess: async () => {
      setKeyword("");
      await queryClient.invalidateQueries({
        queryKey: ["local-seo", "grids", projectId],
      });
      toast.success("Geo-grid tracker created");
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  const remove = useMutation({
    mutationFn: (configId: string) =>
      deleteGeoGridConfig({ data: { projectId, configId } }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["local-seo", "grids", projectId],
      }),
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  return (
    <section className="rounded-xl border border-base-300 bg-base-100 p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
          <MapPinned className="size-5" />
        </span>
        <div>
          <h2 className="font-semibold">
            3. Add keywords · {configs.length} tracked
          </h2>
          <p className="text-sm text-base-content/60">
            Choose a phrase customers search for and how far from your business
            to check.
          </p>
        </div>
      </div>
      <form
        className="grid gap-4 md:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <fieldset className="contents" disabled={!canManage}>
          <div className="md:col-span-2">
            <Field
              label="Keyword"
              value={keyword}
              onChange={setKeyword}
              placeholder="commercial electrician"
            />
          </div>
          <label className="form-control">
            <span className="label-text mb-1 text-sm font-medium">Grid</span>
            <select
              className="select select-bordered"
              value={gridSize}
              onChange={(event) => setGridSize(Number(event.target.value))}
            >
              <option value={3}>3 × 3 (9 lookups)</option>
              <option value={5}>5 × 5 (25 lookups)</option>
              <option value={7}>7 × 7 (49 lookups)</option>
            </select>
          </label>
          <Field
            label="Radius in meters"
            type="number"
            value={String(radiusMeters)}
            onChange={(value) => setRadiusMeters(Number(value))}
          />
          <div className="rounded-lg bg-base-200/50 px-3 py-2.5 text-xs text-base-content/70 md:col-span-2">
            <div>
              One {gridSize} × {gridSize} check uses {runEstimate.cells} live
              Maps lookups and is estimated at ${runEstimate.costUsd.toFixed(3)}
              {hosted ? ` (${runEstimate.costCredits} credits)` : ""}.
            </div>
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              className="btn btn-primary"
              type="submit"
              disabled={create.isPending}
            >
              {create.isPending && <Loader2 className="size-4 animate-spin" />}
              Add tracker
            </button>
          </div>
        </fieldset>
      </form>
      <ul className="mt-4 divide-y divide-base-300">
        {configs.map((config) => (
          <li
            key={config.id}
            className="flex flex-wrap items-center justify-between gap-2 py-2"
          >
            <div>
              <strong>{config.keyword}</strong>
              <p className="text-xs">
                {config.gridSize} × {config.gridSize} ·{" "}
                {config.radiusMeters / 1000} km · {config.scheduleInterval} ·
                Last completed{" "}
                {config.lastRunAt
                  ? new Date(config.lastRunAt).toLocaleString()
                  : "—"}
              </p>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              disabled={!canManage || remove.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete “${config.keyword}”, all its saved runs and its schedule?`,
                  )
                )
                  remove.mutate(config.id);
              }}
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LocalSeoPage({ projectId }: { projectId: string }) {
  const [selectedTracker, setSelectedTracker] = useState("");
  const profiles = useQuery({
    queryKey: ["local-seo", "profiles", projectId],
    queryFn: () => getLocalBusinessProfiles({ data: { projectId } }),
  });
  const listing = useQuery({
    queryKey: ["local-seo", "listing", projectId],
    queryFn: () => getLocalListingStatus({ data: { projectId } }),
  });
  const grids = useQuery({
    queryKey: ["local-seo", "grids", projectId],
    queryFn: () => getGeoGridConfigs({ data: { projectId } }),
  });
  // Client accounts can read Local SEO but never trigger metered work; the
  // server enforces the same split (requireProjectContext vs requireProjectUse).
  const accessQuery = useWorkspaceAccess();
  const canManage = accessQuery.data?.canUseProjectTools === true;
  const profile =
    profiles.data?.find((candidate) => candidate.isPrimary) ??
    profiles.data?.[0] ??
    null;
  const pending = profiles.isPending || listing.isPending || grids.isPending;
  const error = profiles.error ?? listing.error ?? grids.error;
  const configs = (grids.data ?? []).filter((c) => c.profileId === profile?.id);
  const tracker =
    configs.find((c) => c.id === selectedTracker) ??
    configs.find((c) => c.lastRunAt) ??
    configs[0];
  if (pending) {
    return (
      <div className="grid min-h-64 place-items-center">
        <Loader2 className="size-6 animate-spin text-base-content/40" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="p-6">
        <div className="alert alert-error">
          {getStandardErrorMessage(error)}
        </div>
      </div>
    );
  }
  return (
    <div className="overflow-auto px-4 py-4 pb-24 md:px-6 md:py-6 md:pb-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <header>
          <h1 className="text-2xl font-semibold">Local SEO</h1>
          <p className="text-sm text-base-content/70">
            Set up your business, check its listing, then measure how it ranks
            across your area.
          </p>
          {!canManage && accessQuery.isSuccess ? (
            <p className="mt-2 text-xs text-base-content/55">
              This is a read-only client view. Your SEO team manages profiles,
              trackers, and paid checks.
            </p>
          ) : null}
        </header>
        <BusinessProfileEditor
          key={profile?.id ?? "new-profile"}
          projectId={projectId}
          profile={profile}
          canManage={canManage}
        />
        {profile ? (
          <>
            <CitationCheck
              projectId={projectId}
              profile={profile}
              canManage={canManage}
            />
            <GeoGridPanel
              projectId={projectId}
              profile={profile}
              configs={configs}
              canManage={canManage}
            />
            <section className="space-y-4 rounded-xl border border-base-300 bg-base-100 p-5 sm:p-6">
              <h2 className="font-semibold">4. Run a grid and view results</h2>
              <p className="text-sm">
                {configs.length
                  ? "Run a keyword check or explore its saved ranks by location."
                  : "Complete step 3 first by adding a keyword."}
              </p>
              {tracker && (
                <>
                  {configs.length > 1 && (
                    <label className="flex flex-wrap items-center gap-2 text-sm">
                      Keyword
                      <select
                        className="select select-bordered max-w-full"
                        value={tracker.id}
                        onChange={(e) => setSelectedTracker(e.target.value)}
                      >
                        {configs.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.keyword}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <GridResults
                    key={tracker.id}
                    projectId={projectId}
                    config={tracker}
                    profile={profile}
                    canManage={canManage}
                  />
                </>
              )}
            </section>
            <details className="rounded-xl border border-base-300 bg-base-100 p-5 sm:p-6">
              <summary className="cursor-pointer font-semibold">
                5. Schedules and listing connection · Optional
              </summary>
              <p className="my-3 text-sm">
                Schedule recurring keyword checks or record your GoHighLevel
                listing connection.
              </p>
              {configs.length === 0 && (
                <p className="text-sm">
                  Complete step 3 to schedule a keyword.
                </p>
              )}
              {configs.map((config) => (
                <TrackerSchedule
                  key={config.id + config.scheduleInterval}
                  config={config}
                  canManage={canManage}
                />
              ))}
              <ListingsConnection
                key={listing.data?.connection?.id ?? "new-listing"}
                projectId={projectId}
                profile={profile}
                connection={listing.data?.connection ?? null}
                canManage={canManage}
              />
            </details>
          </>
        ) : (
          [
            "2. Check Google Business",
            "3. Add keywords",
            "4. Run a grid and view results",
            "5. Schedules and listing connection · Optional",
          ].map((title) => (
            <section
              key={title}
              className="rounded-xl border border-base-300 p-5"
            >
              <h2 className="font-semibold">{title}</h2>
              <p className="text-sm">
                Complete step 1 first by saving your business profile.
              </p>
            </section>
          ))
        )}
      </div>
    </div>
  );
}
