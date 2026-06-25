import { SEOUL_CITY_HALL } from "./districts";
import { haversineMeters, round } from "./geo";
import type { DrainRisk, OptimizedRoute, RouteStop } from "./types";

type RoutePoint = { lat: number; lon: number };

type OsrmRoute = {
  code?: string;
  routes?: Array<{
    distance?: number;
    duration?: number;
    geometry?: { coordinates?: Array<[number, number]> };
    legs?: Array<{ distance?: number; duration?: number }>;
  }>;
};

const CLEANING_MINUTES = { critical: 8, high: 6, medium: 4, low: 3 } as const;

function cleaningMinutes(drain: DrainRisk) {
  return CLEANING_MINUTES[drain.riskLevel] ?? 4;
}

function orderByNearestRisk(drains: DrainRisk[], threshold = 65, maxStops = 18) {
  const stopLimit = Math.max(1, Math.min(Math.round(maxStops), 30));
  const thresholded = drains.filter((drain) => drain.riskIndex >= threshold);
  const rankedPool = thresholded.slice(0, Math.max(stopLimit * 2, stopLimit));
  const remaining = rankedPool.slice(0, Math.max(stopLimit, 1));
  const ordered: DrainRisk[] = [];
  let current: RoutePoint = { lat: SEOUL_CITY_HALL.lat, lon: SEOUL_CITY_HALL.lon };

  while (remaining.length && ordered.length < stopLimit) {
    let bestIndex = 0;
    let bestValue = Number.POSITIVE_INFINITY;
    for (let index = 0; index < remaining.length; index += 1) {
      const drain = remaining[index];
      const distance = haversineMeters(current, drain);
      const riskBias = 0.72 + drain.riskIndex / 110;
      const value = distance / riskBias;
      if (value < bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    }
    const [next] = remaining.splice(bestIndex, 1);
    ordered.push(next);
    current = next;
  }

  return ordered;
}

async function fetchRoadRoute(points: RoutePoint[]) {
  if (points.length < 2) return null;
  const coordinates = points.map((point) => `${point.lon.toFixed(6)},${point.lat.toFixed(6)}`).join(";");
  const params = new URLSearchParams({
    overview: "full",
    geometries: "geojson",
    steps: "false",
    continue_straight: "false",
  });
  const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${coordinates}?${params.toString()}`, {
    signal: AbortSignal.timeout(6500),
    next: { revalidate: 120 },
  });
  if (!response.ok) throw new Error(`OSRM ${response.status}`);
  const json = await response.json() as OsrmRoute;
  const route = json.routes?.[0];
  const coordinatesOut = route?.geometry?.coordinates;
  if (json.code !== "Ok" || !route || !coordinatesOut?.length) throw new Error(`OSRM ${json.code ?? "NO_ROUTE"}`);
  return {
    legs: route.legs ?? [],
    path: coordinatesOut.map(([lon, lat]) => ({ lat, lon })),
    distanceM: route.distance ?? 0,
    durationSec: route.duration ?? 0,
  };
}

function directRoute(stops: DrainRisk[]): OptimizedRoute {
  const routeStops: RouteStop[] = [];
  const path: RoutePoint[] = [SEOUL_CITY_HALL];
  let current: RoutePoint = SEOUL_CITY_HALL;
  let totalDistanceM = 0;
  let elapsedMin = 0;

  for (const stop of stops) {
    const legDistanceM = haversineMeters(current, stop);
    totalDistanceM += legDistanceM;
    elapsedMin += (legDistanceM / 1000 / 15) * 60 + cleaningMinutes(stop);
    routeStops.push({ ...stop, order: routeStops.length + 1, legDistanceM: Math.round(legDistanceM), etaMin: Math.round(elapsedMin) });
    path.push({ lat: stop.lat, lon: stop.lon });
    current = stop;
  }

  return {
    start: SEOUL_CITY_HALL,
    stops: routeStops,
    totalDistanceKm: round(totalDistanceM / 1000, 1),
    totalEtaMin: routeStops.at(-1)?.etaMin ?? 0,
    path,
    routeProvider: "direct-fallback",
  };
}

export async function optimizeRoute(drains: DrainRisk[], threshold = 65, maxStops = 18): Promise<OptimizedRoute> {
  const orderedStops = orderByNearestRisk(drains, threshold, maxStops);
  if (!orderedStops.length) {
    return {
      start: SEOUL_CITY_HALL,
      stops: [],
      totalDistanceKm: 0,
      totalEtaMin: 0,
      path: [SEOUL_CITY_HALL],
      routeProvider: "none",
    };
  }

  const direct = directRoute(orderedStops);
  try {
    const road = await fetchRoadRoute([SEOUL_CITY_HALL, ...orderedStops]);
    if (!road) return direct;

    let elapsedMin = 0;
    const stops = orderedStops.map((stop, index) => {
      const leg = road.legs[index];
      const legDistanceM = Math.round(leg?.distance ?? direct.stops[index]?.legDistanceM ?? 0);
      elapsedMin += ((leg?.duration ?? 0) / 60 || (legDistanceM / 1000 / 15) * 60) + cleaningMinutes(stop);
      return { ...stop, order: index + 1, legDistanceM, etaMin: Math.round(elapsedMin) };
    });

    return {
      start: SEOUL_CITY_HALL,
      stops,
      totalDistanceKm: round((road.distanceM || stops.reduce((sum, stop) => sum + stop.legDistanceM, 0)) / 1000, 1),
      totalEtaMin: stops.at(-1)?.etaMin ?? 0,
      path: road.path,
      routeProvider: "osrm-road",
    };
  } catch {
    return direct;
  }
}
