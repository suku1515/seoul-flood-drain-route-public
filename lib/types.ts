import type { Feature, FeatureCollection, Point, Polygon, MultiPolygon } from "geojson";

export type RiskLevel = "critical" | "high" | "medium" | "low";
export type WeatherSource = "live" | "scenario";
export type WeatherDataMode = WeatherSource | "fallback";

export type FloodZoneProperties = {
  id: string;
  year: number;
  district: string;
  address: string;
  depthM: number;
  areaM2: number;
  reason: string;
  centroid: [number, number];
};

export type DrainProperties = {
  id: string;
  district: string;
  name: string;
  source: "derived-demo" | "uploaded" | "official";
  nearestFloodZoneId: string;
  nearestFloodDistanceM: number;
  historicalScore: number;
  blockageScore: number;
  lastCleanedDays: number;
  capacityClass: "A" | "B" | "C";
  note: string;
};

export type DrainRisk = DrainProperties & {
  lat: number;
  lon: number;
  riskIndex: number;
  riskLevel: RiskLevel;
  weatherScore: number;
  maintenanceScore: number;
  exposureScore: number;
  reasonText: string;
};

export type District = {
  name: string;
  lat: number;
  lon: number;
  drainCountEstimate: number;
  imperviousScore: number;
};

export type DistrictForecast = {
  district: string;
  lat: number;
  lon: number;
  source: WeatherDataMode;
  model: string;
  updatedAt: string;
  maxHourlyMm: number;
  total24hMm: number;
  popMax: number;
  weatherScore: number;
  rainClass: "관심" | "주의" | "경계" | "심각";
};

export type RouteStop = DrainRisk & { order: number; legDistanceM: number; etaMin: number };

export type OptimizedRoute = {
  start: { name: string; lat: number; lon: number };
  stops: RouteStop[];
  totalDistanceKm: number;
  totalEtaMin: number;
  path: Array<{ lat: number; lon: number }>;
  routeProvider: "osrm-road" | "direct-fallback" | "none";
};

export type RiskApiResponse = {
  generatedAt: string;
  modelNotice: string;
  weatherSource: WeatherDataMode;
  selectedDistrict?: string;
  threshold?: number;
  maxStops?: number;
  districts: District[];
  forecasts: DistrictForecast[];
  drains: DrainRisk[];
  floodZones: FeatureCollection<Polygon | MultiPolygon, FloodZoneProperties>;
  route: OptimizedRoute;
  sources: Record<string, unknown>;
};

export type DrainFeatureCollection = FeatureCollection<Point, DrainProperties>;
export type DrainFeature = Feature<Point, DrainProperties>;
