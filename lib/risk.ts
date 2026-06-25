import { getDistrict } from "./districts";
import { clamp, riskLevel } from "./geo";
import type { DistrictForecast, DrainFeatureCollection, DrainRisk } from "./types";

export function computeDrainRisks(drains: DrainFeatureCollection, forecasts: DistrictForecast[]): DrainRisk[] {
  const forecastByDistrict = new Map(forecasts.map((forecast) => [forecast.district, forecast]));

  return drains.features.map((feature) => {
    const [lon, lat] = feature.geometry.coordinates;
    const district = getDistrict(feature.properties.district);
    const forecast = forecastByDistrict.get(feature.properties.district) ?? forecasts[0];
    const maintenanceScore = clamp((feature.properties.lastCleanedDays / 45) * 100);
    const exposureScore = district.imperviousScore;
    const riskIndex = Math.round(
      forecast.weatherScore * 0.42 +
      feature.properties.historicalScore * 0.28 +
      feature.properties.blockageScore * 0.16 +
      maintenanceScore * 0.08 +
      exposureScore * 0.06
    );
    const level = riskLevel(riskIndex);
    const reasonText = [
      `24시간 예상 ${forecast.total24hMm}mm / 최대시우량 ${forecast.maxHourlyMm}mm`,
      `침수흔적 ${Math.round(feature.properties.nearestFloodDistanceM)}m`,
      `막힘추정 ${Math.round(feature.properties.blockageScore)}점`,
      `최근청소 ${feature.properties.lastCleanedDays}일 전`
    ].join(" · ");

    return {
      ...feature.properties,
      lat,
      lon,
      riskIndex,
      riskLevel: level,
      weatherScore: forecast.weatherScore,
      maintenanceScore: Math.round(maintenanceScore),
      exposureScore,
      reasonText
    } satisfies DrainRisk;
  }).sort((a, b) => b.riskIndex - a.riskIndex);
}
