import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import {
  describeCell,
  rankColor,
  type GridCell,
  type Point,
} from "./grid-cell";

type MapView = {
  L: typeof Leaflet;
  map: Leaflet.Map;
  pin: Leaflet.CircleMarker;
  markers: Map<
    string,
    { marker: Leaflet.Marker; label: string; position: number | null }
  >;
};

function labelElement(text: string) {
  const el = document.createElement("span");
  el.textContent = text;
  return el;
}

export function GridMap({
  cells,
  business,
  runId,
  center = business,
  radiusMeters,
}: {
  cells: GridCell[];
  business: Point;
  runId: string;
  center?: Point;
  radiusMeters: number;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<MapView>();
  const fittedRun = useRef<string | undefined>(undefined);
  const [error, setError] = useState(false);
  useEffect(() => {
    let map: Leaflet.Map | undefined;
    let resize: ResizeObserver | undefined;
    let cancelled = false;
    void Promise.all([import("leaflet"), import("leaflet/dist/leaflet.css")])
      .then(([L]) => {
        if (cancelled || !container.current) return;
        const instance = L.map(container.current, { scrollWheelZoom: false });
        map = instance;
        L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
          maxZoom: 19,
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
        })
          .on("tileerror", () => setError(true))
          .addTo(instance);
        const pin = L.circleMarker([0, 0], {
          radius: 19,
          color: "#18263c",
          weight: 4,
          fillOpacity: 0,
        }).bindTooltip("Business location");
        resize = new ResizeObserver(() =>
          instance.invalidateSize({ pan: false }),
        );
        resize.observe(container.current);
        fittedRun.current = undefined;
        setView({ L, map: instance, pin, markers: new Map() });
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => {
      cancelled = true;
      resize?.disconnect();
      map?.remove();
    };
  }, []);

  useEffect(() => {
    if (!view) return;
    const { L, map, markers, pin } = view;
    const point = L.latLng(business.latitude, business.longitude);
    if (fittedRun.current !== runId) {
      // Frame the whole planned grid even if only its first cell has arrived.
      const bounds = L.latLng(center.latitude, center.longitude)
        .toBounds(2 * radiusMeters)
        .extend(point);
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
      fittedRun.current = runId;
    }
    pin.setLatLng(point).addTo(map);
    const present = new Set(cells.map((c) => c.id));
    for (const [id, entry] of markers) {
      if (!present.has(id)) {
        entry.marker.remove();
        markers.delete(id);
      }
    }
    for (const cell of cells) {
      const label = describeCell(cell, business);
      const current = markers.get(cell.id);
      if (current?.label === label && current.position === cell.position)
        continue;
      const badge = labelElement(String(cell.position ?? "—"));
      badge.className = `grid size-7 place-items-center rounded-full border border-black/30 font-bold shadow ${rankColor(cell.position)}`;
      const coords = L.latLng(cell.latitude, cell.longitude);
      const marker = current?.marker ?? L.marker(coords);
      marker.options.title = label;
      marker.options.alt = label;
      marker
        .setLatLng(coords)
        .setIcon(L.divIcon({ html: badge, className: "", iconSize: [28, 28] }))
        .bindTooltip(labelElement(label))
        .bindPopup(labelElement(label))
        .addTo(map);
      markers.set(cell.id, { marker, label, position: cell.position });
    }
  }, [
    view,
    cells,
    business,
    runId,
    center.latitude,
    center.longitude,
    radiusMeters,
  ]);
  return (
    <div>
      <div
        ref={container}
        className="relative isolate h-80 w-full rounded-xl bg-base-200"
        aria-label="Map of stored rank points"
      />
      {error && (
        <p role="status">
          Map tiles are unavailable. The rank grid below uses the same stored
          points.
        </p>
      )}
    </div>
  );
}
