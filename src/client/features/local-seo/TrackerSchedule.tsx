import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { GeoGridConfig } from "@/types/schemas/local-seo";
import { updateGeoGridSchedule } from "@/serverFunctions/local-seo";
import { estimateScheduledGeoGridCost } from "@/shared/local-seo";
import { isHostedClientAuthMode } from "@/lib/auth-mode";
import { getStandardErrorMessage } from "@/client/lib/error-messages";

export function TrackerSchedule({
  config,
  canManage,
}: {
  config: GeoGridConfig;
  canManage: boolean;
}) {
  const [interval, setInterval] = useState(config.scheduleInterval);
  const client = useQueryClient();
  const hosted = isHostedClientAuthMode();
  const estimate =
    interval === "weekly" || interval === "monthly"
      ? estimateScheduledGeoGridCost(config.gridSize, interval, hosted)
      : null;
  const save = useMutation({
    mutationFn: () => {
      if (interval === "daily") throw new Error("Choose a new schedule");
      return updateGeoGridSchedule({
        data: {
          projectId: config.projectId,
          configId: config.id,
          scheduleInterval: interval,
          maxEstimatedScheduledCheckCredits: estimate?.costCredits,
        },
      });
    },
    onSuccess: () =>
      client.invalidateQueries({
        queryKey: ["local-seo", "grids", config.projectId],
      }),
  });
  return (
    <div className="space-y-2 border-t border-base-300 py-3">
      <label className="flex flex-wrap items-center gap-3 text-sm font-medium">
        {config.keyword}
        <select
          className="select select-bordered"
          disabled={!canManage}
          value={interval}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "manual" || v === "weekly" || v === "monthly")
              setInterval(v);
          }}
        >
          {config.scheduleInterval === "daily" && (
            <option value="daily">Daily</option>
          )}
          <option value="manual">Manual only</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
      </label>
      {estimate && (
        <p className="text-sm">
          Estimated ${estimate.costUsd.toFixed(3)} per run · $
          {estimate.monthlyCostUsd.toFixed(3)} per month{" "}
          {hosted &&
            `(${estimate.costCredits} credits per run · ${estimate.monthlyCostCredits} per month)`}
        </p>
      )}
      {interval !== config.scheduleInterval && (
        <button
          disabled={!canManage || save.isPending}
          className="btn btn-outline btn-sm"
          onClick={() => save.mutate()}
        >
          {estimate ? "Approve schedule" : "Stop scheduled checks"}
        </button>
      )}
      {config.nextRunAt && (
        <p className="text-xs">
          Next scheduled check {new Date(config.nextRunAt).toLocaleString()}
        </p>
      )}
      {save.error && <p role="alert">{getStandardErrorMessage(save.error)}</p>}
    </div>
  );
}
