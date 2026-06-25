export function clamp(value: number, min = 0, max = 100) {
  return Math.min(max, Math.max(min, value));
}

export function round(value: number, digits = 1) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

export function haversineMeters(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const radius = 6371000;
  const toRad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.sqrt(h));
}

export function riskLevel(score: number) {
  if (score >= 82) return "critical" as const;
  if (score >= 68) return "high" as const;
  if (score >= 50) return "medium" as const;
  return "low" as const;
}

export function levelKorean(level: ReturnType<typeof riskLevel>) {
  return { critical: "심각", high: "경계", medium: "주의", low: "관심" }[level];
}

export function colorForRisk(score: number) {
  if (score >= 82) return "#ff453a";
  if (score >= 68) return "#ff9f0a";
  if (score >= 50) return "#ffd60a";
  return "#30d158";
}
