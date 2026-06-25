import { readFile } from "node:fs/promises";
import path from "node:path";
import type { DrainFeatureCollection, FloodZoneProperties } from "./types";
import type { FeatureCollection, MultiPolygon, Polygon } from "geojson";

let cached: Promise<{
  floodZones: FeatureCollection<Polygon | MultiPolygon, FloodZoneProperties>;
  drains: DrainFeatureCollection;
  sources: Record<string, unknown>;
}> | null = null;

async function readJson<T>(relative: string): Promise<T> {
  const file = path.join(process.cwd(), "public", "data", relative);
  const text = await readFile(file, "utf8");
  return JSON.parse(text) as T;
}

export function getStaticData() {
  cached ??= Promise.all([
    readJson<FeatureCollection<Polygon | MultiPolygon, FloodZoneProperties>>("flood_zones.geojson"),
    readJson<DrainFeatureCollection>("storm_drains.geojson"),
    readJson<Record<string, unknown>>("sources.json")
  ]).then(([floodZones, drains, sources]) => ({ floodZones, drains, sources }));
  return cached;
}
