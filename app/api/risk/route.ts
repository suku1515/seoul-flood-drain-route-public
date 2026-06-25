import { NextResponse } from "next/server";
import { getStaticData } from "@/lib/serverData";
import { fetchDistrictForecasts } from "@/lib/weather";
import { computeDrainRisks } from "@/lib/risk";
import { optimizeRoute } from "@/lib/optimizer";
import { DISTRICTS } from "@/lib/districts";
import type { WeatherSource } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function clampNumber(value: number, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const threshold = clampNumber(Number(url.searchParams.get("threshold") ?? 68), 45, 90, 68);
  const maxStops = clampNumber(Number(url.searchParams.get("maxStops") ?? 18), 1, 30, 18);
  const rawDistrict = url.searchParams.get("district") ?? "전체";
  const district = DISTRICTS.some((item) => item.name === rawDistrict) ? rawDistrict : "전체";
  const weatherSource: WeatherSource = url.searchParams.get("weatherSource") === "scenario" ? "scenario" : "live";

  const [{ floodZones, drains, sources }, { forecasts, notice }] = await Promise.all([
    getStaticData(),
    fetchDistrictForecasts(weatherSource)
  ]);

  const risked = computeDrainRisks(drains, forecasts);
  const scopedDrains = district === "전체" ? risked : risked.filter((drain) => drain.district === district);
  const route = await optimizeRoute(scopedDrains, threshold, maxStops);

  return NextResponse.json({
    generatedAt: new Date().toISOString(),
    modelNotice: notice,
    weatherSource: forecasts[0]?.source ?? weatherSource,
    selectedDistrict: district,
    threshold,
    maxStops,
    districts: DISTRICTS,
    forecasts: district === "전체" ? forecasts : forecasts.filter((forecast) => forecast.district === district),
    drains: scopedDrains,
    floodZones,
    route,
    sources
  });
}
