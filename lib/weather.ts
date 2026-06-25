import { DISTRICTS } from "./districts";
import { clamp, round } from "./geo";
import type { DistrictForecast, WeatherSource } from "./types";

type OpenMeteoBlock = {
  hourly?: {
    time?: string[];
    precipitation?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
  };
};

function scoreWeather(maxHourlyMm: number, total24hMm: number, popMax: number) {
  return clamp((maxHourlyMm / 35) * 52 + (total24hMm / 100) * 32 + (popMax / 100) * 16);
}

function rainClass(score: number): DistrictForecast["rainClass"] {
  if (score >= 82) return "심각";
  if (score >= 65) return "경계";
  if (score >= 42) return "주의";
  return "관심";
}

function summarize(block: OpenMeteoBlock, district: (typeof DISTRICTS)[number], model: string): DistrictForecast {
  const precipitation = block.hourly?.precipitation ?? [];
  const probability = block.hourly?.precipitation_probability ?? [];
  const first24 = precipitation.slice(0, 24).map((value) => value ?? 0);
  const prob24 = probability.slice(0, 24).map((value) => value ?? 0);
  const maxHourlyMm = Math.max(0, ...first24);
  const total24hMm = first24.reduce((sum, value) => sum + value, 0);
  const popMax = Math.max(0, ...prob24);
  const weatherScore = scoreWeather(maxHourlyMm, total24hMm, popMax);
  return {
    district: district.name,
    lat: district.lat,
    lon: district.lon,
    source: "live",
    model,
    updatedAt: new Date().toISOString(),
    maxHourlyMm: round(maxHourlyMm, 1),
    total24hMm: round(total24hMm, 1),
    popMax: Math.round(popMax),
    weatherScore: Math.round(weatherScore),
    rainClass: rainClass(weatherScore)
  };
}

function fallbackForecasts(model: string): DistrictForecast[] {
  return DISTRICTS.map((district, index) => {
    const maxHourlyMm = 8 + (index % 5) * 2.4;
    const total24hMm = 18 + (index % 7) * 5.2;
    const popMax = 55 + (index % 4) * 10;
    const weatherScore = scoreWeather(maxHourlyMm, total24hMm, popMax);
    return {
      district: district.name,
      lat: district.lat,
      lon: district.lon,
      source: "fallback",
      model: `${model}-fallback`,
      updatedAt: new Date().toISOString(),
      maxHourlyMm: round(maxHourlyMm, 1),
      total24hMm: round(total24hMm, 1),
      popMax: Math.round(popMax),
      weatherScore: Math.round(weatherScore),
      rainClass: rainClass(weatherScore)
    };
  });
}

function scenarioForecasts(): DistrictForecast[] {
  const focus: Record<string, { maxHourlyMm: number; total24hMm: number; popMax: number }> = {
    강남구: { maxHourlyMm: 48, total24hMm: 126, popMax: 99 },
    서초구: { maxHourlyMm: 44, total24hMm: 112, popMax: 98 },
    송파구: { maxHourlyMm: 41, total24hMm: 105, popMax: 97 },
    영등포구: { maxHourlyMm: 38, total24hMm: 94, popMax: 96 },
    관악구: { maxHourlyMm: 35, total24hMm: 88, popMax: 95 },
    동작구: { maxHourlyMm: 32, total24hMm: 76, popMax: 92 }
  };

  return DISTRICTS.map((district, index) => {
    const preset = focus[district.name];
    const maxHourlyMm = preset?.maxHourlyMm ?? 17 + (index % 5) * 3.6;
    const total24hMm = preset?.total24hMm ?? 36 + (index % 7) * 6.8;
    const popMax = preset?.popMax ?? 72 + (index % 4) * 6;
    const weatherScore = scoreWeather(maxHourlyMm, total24hMm, popMax);
    return {
      district: district.name,
      lat: district.lat,
      lon: district.lon,
      source: "scenario",
      model: "virtual-cloudburst-scenario",
      updatedAt: new Date().toISOString(),
      maxHourlyMm: round(maxHourlyMm, 1),
      total24hMm: round(total24hMm, 1),
      popMax: Math.round(popMax),
      weatherScore: Math.round(weatherScore),
      rainClass: rainClass(weatherScore)
    };
  });
}

export async function fetchDistrictForecasts(source: WeatherSource = "live"): Promise<{ forecasts: DistrictForecast[]; notice: string }> {
  if (source === "scenario") {
    return {
      forecasts: scenarioForecasts(),
      notice: "가상 폭우 시나리오: 강남·서초·송파·영등포·관악권에 뚜렷한 시간당 35~48mm 집중호우를 넣어 위험 변화가 눈에 보이도록 계산합니다."
    };
  }

  const model = process.env.OPEN_METEO_MODEL || "best_match";
  const latitude = DISTRICTS.map((district) => district.lat.toFixed(5)).join(",");
  const longitude = DISTRICTS.map((district) => district.lon.toFixed(5)).join(",");
  const params = new URLSearchParams({
    latitude,
    longitude,
    hourly: "precipitation,precipitation_probability",
    forecast_hours: "48",
    timezone: "Asia/Seoul",
    cell_selection: "land"
  });
  if (model !== "best_match" && model !== "auto") params.set("models", model);

  const url = `https://api.open-meteo.com/v1/forecast?${params.toString()}`;
  try {
    const response = await fetch(url, { next: { revalidate: 900 } });
    if (!response.ok) throw new Error(`Open-Meteo ${response.status}`);
    const json = await response.json();
    const blocks = Array.isArray(json) ? (json as OpenMeteoBlock[]) : [json as OpenMeteoBlock];
    const forecasts = DISTRICTS.map((district, index) => summarize(blocks[index] ?? blocks[0], district, model));
    return {
      forecasts,
      notice: model === "best_match" || model === "auto"
        ? "실제 Open-Meteo best_match: 서울 좌표별 최신 강수 예보로 위험지수를 계산합니다. 필요하면 OPEN_METEO_MODEL=ecmwf_ifs로 ECMWF 고정 가능."
        : `실제 Open-Meteo ${model} 모델 예보로 위험지수를 계산했습니다.`
    };
  } catch (error) {
    return {
      forecasts: fallbackForecasts(model),
      notice: `실제 기상 API 호출 실패로 내장 예비값을 사용했습니다: ${(error as Error).message}`
    };
  }
}
