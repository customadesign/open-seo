import { useState, useEffect } from "react";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { getGeoGridHistory, runGeoGrid } from "@/serverFunctions/local-seo";
import type {
  GeoGridConfig,
  LocalBusinessProfile,
} from "@/types/schemas/local-seo";
import {
  estimateGeoGridRunCost,
  GEO_GRID_STALE_RUN_MS,
} from "@/shared/local-seo";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  describeCell,
  rankColor,
  type GridCell,
  type Point,
} from "./grid-cell";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import { GridMap } from "./GridMap";
import { GridRunState } from "./GridRunState";

const active = (status?: string) =>
  status === "pending" || status === "running";

function isStuck(run?: { status: string; attemptStartedAt: string }) {
  if (!run || !active(run.status)) return false;
  const start = Date.parse(run.attemptStartedAt);
  return !Number.isFinite(start) || Date.now() - start >= GEO_GRID_STALE_RUN_MS;
}

function GridPoints({
  cells,
  business,
  size,
  runId,
  center,
  radiusMeters,
}: {
  cells: GridCell[];
  business: Point;
  size: number;
  runId: string;
  center: Point;
  radiusMeters: number;
}) {
  const [selected, setSelected] = useState<string>();
  const cell = cells.find((c) => c.id === selected);
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <GridMap
        cells={cells}
        business={business}
        runId={runId}
        center={center}
        radiusMeters={radiusMeters}
      />
      <div>
        <h3 className="mb-2 text-sm font-semibold">Rank grid · north at top</h3>
        <div
          className="grid max-w-80 gap-1"
          style={{ gridTemplateColumns: `repeat(${size},minmax(0,1fr))` }}
        >
          {cells.map((c) => (
            <button
              key={c.id}
              type="button"
              title={describeCell(c, business)}
              aria-label={describeCell(c, business)}
              className={`aspect-square rounded font-semibold ${rankColor(c.position)}`}
              style={{ gridRow: c.rowIndex + 1, gridColumn: c.columnIndex + 1 }}
              onMouseEnter={() => setSelected(c.id)}
              onFocus={() => setSelected(c.id)}
              onClick={() => setSelected(c.id)}
            >
              {c.position ?? "—"}
            </button>
          ))}
        </div>
        <p className="my-2 text-xs">
          Green 1–3 · Amber 4–10 · Blue 11–20 · Gray — unranked
        </p>
        <p className="text-sm">
          {cell
            ? describeCell(cell, business)
            : "Hover or tap a point for its location and rank. The ring marks the business."}
        </p>
        {cell && (
          <SafeExternalLink
            className="link inline-flex items-center gap-1 text-xs"
            label="Look up this area on OpenStreetMap"
            url={`https://www.openstreetmap.org/search?query=${cell.latitude}%2C${cell.longitude}`}
          />
        )}
      </div>
    </div>
  );
}

export function GridResults({
  projectId,
  config,
  profile,
  canManage,
}: {
  projectId: string;
  config: GeoGridConfig;
  profile: LocalBusinessProfile;
  canManage: boolean;
}) {
  const client = useQueryClient();
  const [selected, setSelected] = useState("");
  const historyKey = ["local-seo", "grid-history", projectId, config.id];
  const refresh = () => client.invalidateQueries({ queryKey: historyKey });
  const run = useMutation({
    mutationFn: () => runGeoGrid({ data: { projectId, configId: config.id } }),
    onSuccess: () => setSelected(""),
    onSettled: async () => {
      await Promise.all([
        refresh(),
        client.invalidateQueries({
          queryKey: ["local-seo", "grid-run", projectId],
        }),
        client.invalidateQueries({
          queryKey: ["local-seo", "grids", projectId],
        }),
      ]);
    },
  });
  const history = useQuery({
    queryKey: historyKey,
    queryFn: () =>
      getGeoGridHistory({
        data: { projectId, configId: config.id, limit: 100 },
      }),
    refetchInterval: (q) => {
      const latest = q.state.data?.runs[0];
      if (run.isPending && Date.now() - run.submittedAt < GEO_GRID_STALE_RUN_MS)
        return 3000;
      return active(latest?.status) && !isStuck(latest) ? 3000 : false;
    },
  });
  const runs = history.data?.runs ?? [];
  const recent = runs[0];
  const [, tick] = useState(0);
  useEffect(() => {
    if (!recent || !active(recent.status)) return;
    const remaining =
      Date.parse(recent.attemptStartedAt) + GEO_GRID_STALE_RUN_MS - Date.now();
    if (!(remaining > 0)) return;
    const timer = window.setTimeout(
      () => tick((value) => value + 1),
      remaining,
    );
    return () => window.clearTimeout(timer);
  }, [recent]);
  const stuck = isStuck(recent);
  const inProgress =
    (run.isPending && Date.now() - run.submittedAt < GEO_GRID_STALE_RUN_MS) ||
    (!stuck && active(recent?.status));
  const viewed = runs.find((r) => r.id === selected) ?? recent;
  const detail = useQuery({
    queryKey: ["local-seo", "grid-run", projectId, viewed?.id],
    enabled: !!viewed,
    queryFn: () =>
      getGeoGridHistory({ data: { projectId, runId: viewed.id, limit: 1 } }),
  });
  useEffect(() => {
    if (viewed)
      void client.invalidateQueries({
        queryKey: ["local-seo", "grid-run", projectId, viewed.id],
      });
  }, [client, projectId, viewed]);
  const cells = detail.data?.cells ?? [];
  const found = cells.filter((c) => c.position != null).length;
  const hosted = isHostedClientAuthMode();
  const cost = estimateGeoGridRunCost(config.gridSize, hosted);
  return (
    <article className="space-y-4 border-t border-base-300 pt-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="font-semibold">{config.keyword}</h3>
          <p className="text-sm">
            Last run{" "}
            {recent ? new Date(recent.startedAt).toLocaleString() : "—"}
          </p>
        </div>
        <div>
          <p className="mb-1 text-xs">
            {cost.cells} lookups · estimated ${cost.costUsd.toFixed(3)}{" "}
            {hosted && `(${cost.costCredits} credits)`}
          </p>
          <button
            className="btn btn-primary btn-sm"
            disabled={!canManage || inProgress}
            onClick={() => run.mutate()}
          >
            {inProgress ? "Checking Maps…" : stuck ? "Retry grid" : "Run grid"}
          </button>
        </div>
      </div>
      {run.error && <p role="alert">{getStandardErrorMessage(run.error)}</p>}
      {history.error ? (
        <p role="alert">{getStandardErrorMessage(history.error)}</p>
      ) : history.isPending ? (
        <p>Loading runs…</p>
      ) : !viewed ? (
        <p>Run the first grid to see ranks on the map.</p>
      ) : (
        <>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Run history
            <select
              className="select select-bordered max-w-full"
              value={viewed.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {new Date(r.startedAt).toLocaleString()} · {r.status}
                </option>
              ))}
            </select>
          </label>
          <GridRunState
            stuck={isStuck(viewed)}
            status={viewed.status}
            completed={
              viewed.status === "completed" && detail.isSuccess
                ? cells.length
                : viewed.cellsCompleted
            }
            total={viewed.cellsTotal}
            error={viewed.errorMessage}
          />
          {detail.error ? (
            <p role="alert">{getStandardErrorMessage(detail.error)}</p>
          ) : detail.isPending ? (
            <p>Loading grid points…</p>
          ) : (
            cells.length > 0 && (
              <>
                {viewed.status === "completed" && (
                  <div className="flex flex-wrap gap-x-8 gap-y-2 rounded-lg bg-base-200 p-4 text-sm">
                    <p>
                      Average rank (found points){" "}
                      <strong>{viewed.averageRank?.toFixed(1) ?? "—"}</strong>
                    </p>
                    <p>
                      Top 3 coverage{" "}
                      <strong>
                        {Math.round((viewed.topThreeCoverage ?? 0) * 100)}%
                      </strong>
                    </p>
                    <p>
                      Found{" "}
                      <strong>
                        {found}/{viewed.cellsTotal} (
                        {Math.round((found / viewed.cellsTotal) * 100)}%)
                      </strong>
                    </p>
                  </div>
                )}
                {!found && (
                  <p>
                    The business was not found in the top 20 at any saved point
                    for this keyword.
                  </p>
                )}
                <GridPoints
                  runId={viewed.id}
                  center={{
                    latitude: config.centerLatitude,
                    longitude: config.centerLongitude,
                  }}
                  radiusMeters={viewed.radiusMeters}
                  cells={cells}
                  size={viewed.gridSize}
                  business={profile}
                />
              </>
            )
          )}
        </>
      )}
    </article>
  );
}
