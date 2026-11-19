import type { getGeoGridHistory } from "@/serverFunctions/local-seo";

export type GridCell = Awaited<
  ReturnType<typeof getGeoGridHistory>
>["cells"][number];
export type Point = { latitude: number; longitude: number; locality?: string };

export function rankColor(position: number | null) {
  if (position == null) return "bg-base-300 text-base-content";
  if (position <= 3) return "bg-success text-success-content";
  if (position <= 10) return "bg-warning text-warning-content";
  return "bg-info text-info-content";
}

export function describeCell(cell: GridCell, business: Point) {
  const north = (cell.latitude - business.latitude) * 111.195;
  const east =
    (cell.longitude - business.longitude) *
    111.195 *
    Math.cos((business.latitude * Math.PI) / 180);
  const distance = Math.hypot(north, east);
  const bearings = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const direction =
    bearings[(Math.round((Math.atan2(east, north) * 4) / Math.PI) + 8) % 8];
  const area =
    distance < 0.01
      ? ["Business location", business.locality].filter(Boolean).join(", ")
      : `${distance.toFixed(1)} km ${direction} of the business`;
  return [
    area,
    `${cell.latitude.toFixed(5)}, ${cell.longitude.toFixed(5)}`,
    cell.position == null
      ? "Not found in the top 20"
      : `Rank ${cell.position} · ${cell.resultTitle ?? "Business listing"}`,
  ].join(" · ");
}
