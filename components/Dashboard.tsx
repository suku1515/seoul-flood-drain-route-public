"use client";

import { useEffect, useMemo, useState } from "react";
import { colorForRisk, levelKorean } from "@/lib/geo";
import type { DrainRisk, RiskApiResponse, WeatherSource } from "@/lib/types";

type CodexConnection = {
  status: "checking" | "disconnected" | "pending" | "connected" | "unavailable";
  userCode?: string;
  authUrl?: string;
  expiresAt?: string;
  message?: string;
};

type DockKey = "top" | "controls" | "queue" | "bottom";

const SEOUL_BOUNDS = { minLon: 126.74, maxLon: 127.2, minLat: 37.41, maxLat: 37.72 };

function formatNumber(value: number) {
  return new Intl.NumberFormat("ko-KR").format(value);
}

function project(lon: number, lat: number) {
  const x = ((lon - SEOUL_BOUNDS.minLon) / (SEOUL_BOUNDS.maxLon - SEOUL_BOUNDS.minLon)) * 100;
  const y = (1 - (lat - SEOUL_BOUNDS.minLat) / (SEOUL_BOUNDS.maxLat - SEOUL_BOUNDS.minLat)) * 100;
  return { x: Math.max(0, Math.min(100, x)), y: Math.max(0, Math.min(100, y)) };
}


function districtOfTopDrain(drains: DrainRisk[]) {
  return drains[0]?.district ?? "-";
}

function weatherSourceLabel(source?: string) {
  if (source === "scenario") return "가상 폭우";
  if (source === "fallback") return "예비 데이터";
  return "실제 기상";
}

function weatherSourceDescription(source?: string) {
  if (source === "scenario") return "가상: 시간당 35~48mm 집중호우";
  if (source === "fallback") return "API 실패 예비값";
  return "Open-Meteo 실시간 예보";
}

function routePolyline(points: Array<{ lat: number; lon: number }>) {
  return points.map((point) => {
    const p = project(point.lon, point.lat);
    return `${p.x},${p.y}`;
  }).join(" ");
}

function aiModeLabel(mode: string) {
  if (mode === "user-codex-oauth") return "내 계정 예측";
  if (mode === "codex-user-login-required") return "연결 필요";
  if (mode.includes("error")) return "점검 필요";
  return "AI 브리핑";
}

function aiLines(text: string) {
  return text.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 6);
}

function FallbackMap({ data, drains }: { data: RiskApiResponse; drains: DrainRisk[] }) {
  const topDrains = drains.slice(0, 150);
  const floodDots = data.floodZones.features.slice(0, 140);
  const routePoints = routePolyline(data.route.path?.length ? data.route.path : [data.route.start, ...data.route.stops]);
  return (
    <div className="fallback-map" aria-label="외부 지도 키 없이 표시되는 자체 위험 지도">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs>
          <filter id="glow"><feGaussianBlur stdDeviation="1.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
        </defs>
        {floodDots.map((feature) => {
          const [lon, lat] = feature.properties.centroid;
          const p = project(lon, lat);
          const radius = Math.max(0.24, Math.min(1.1, Math.sqrt(feature.properties.areaM2 || 20) / 54));
          return <circle key={feature.properties.id} cx={p.x} cy={p.y} r={radius} fill="rgba(56,189,248,.16)" stroke="rgba(56,189,248,.33)" strokeWidth=".08" />;
        })}
        {routePoints && <polyline points={routePoints} fill="none" stroke="#22d3ee" strokeWidth=".42" strokeLinecap="round" strokeLinejoin="round" opacity=".95" filter="url(#glow)" />}
        {topDrains.map((drain) => {
          const p = project(drain.lon, drain.lat);
          return <circle key={drain.id} cx={p.x} cy={p.y} r={drain.riskIndex >= 82 ? .42 : .28} fill={colorForRisk(drain.riskIndex)} opacity=".9" />;
        })}
      </svg>
    </div>
  );
}

export function Dashboard() {
  const [data, setData] = useState<RiskApiResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(68);
  const [maxStops, setMaxStops] = useState(18);
  const [district, setDistrict] = useState("전체");
  const [weatherSource, setWeatherSource] = useState<WeatherSource>("live");
  const [onlyCritical, setOnlyCritical] = useState(false);
  const [aiText, setAiText] = useState("");
  const [aiMode, setAiMode] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [codexConnection, setCodexConnection] = useState<CodexConnection>({ status: "checking" });
  const [codexAuthLoading, setCodexAuthLoading] = useState(false);
  const [collapsedDocks, setCollapsedDocks] = useState<Record<DockKey, boolean>>({
    top: false,
    controls: false,
    queue: false,
    bottom: true,
  });

  const toggleDock = (dock: DockKey) => {
    setCollapsedDocks((current) => ({ ...current, [dock]: !current[dock] }));
  };

  const setEveryDock = (collapsed: boolean) => {
    setCollapsedDocks({ top: collapsed, controls: collapsed, queue: collapsed, bottom: collapsed });
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.innerWidth >= 760 && window.innerHeight >= 680) return;
    setCollapsedDocks({ top: true, controls: true, queue: true, bottom: true });
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setError(null);
    const params = new URLSearchParams({
      threshold: String(threshold),
      maxStops: String(maxStops),
      weatherSource,
      district,
    });
    const timer = window.setTimeout(() => {
      fetch(`/api/risk?${params.toString()}`, { cache: "no-store", signal: controller.signal })
        .then((response) => {
          if (!response.ok) throw new Error(`위험 API ${response.status}`);
          return response.json() as Promise<RiskApiResponse>;
        })
        .then((json) => { if (active) setData(json); })
        .catch((err: Error) => {
          if (active && err.name !== "AbortError") setError(err.message);
        });
    }, 240);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [threshold, maxStops, weatherSource, district]);

  useEffect(() => {
    updateCodexConnection("status", true);
  }, []);

  useEffect(() => {
    if (codexConnection.status !== "pending") return;
    const timer = window.setInterval(() => updateCodexConnection("status", true), 3500);
    return () => window.clearInterval(timer);
  }, [codexConnection.status]);

  useEffect(() => {
    if (codexConnection.status !== "pending") return;
    setCollapsedDocks((current) => ({ ...current, queue: false }));
  }, [codexConnection.status]);

  const scopedDrains = useMemo(() => data?.drains ?? [], [data]);

  const visibleDrains = useMemo(() => {
    return scopedDrains.filter((drain) => {
      if (district !== "전체" && drain.district !== district) return false;
      if (onlyCritical && drain.riskIndex < 82) return false;
      return drain.riskIndex >= threshold;
    });
  }, [scopedDrains, district, onlyCritical, threshold]);

  const topWeather = useMemo(() => [...(data?.forecasts ?? [])].sort((a, b) => b.weatherScore - a.weatherScore), [data]);
  const criticalCount = useMemo(() => scopedDrains.filter((drain) => drain.riskIndex >= 82).length, [scopedDrains]);
  const dispatchCount = useMemo(() => scopedDrains.filter((drain) => drain.riskIndex >= threshold).length, [scopedDrains, threshold]);


  async function updateCodexConnection(action: "start" | "status" | "disconnect" = "status", silent = false) {
    if (!silent) setCodexAuthLoading(true);
    try {
      const response = action === "status"
        ? await fetch("/api/codex-session", { cache: "no-store" })
        : await fetch("/api/codex-session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action }),
        });
      const json = await response.json();
      setCodexConnection({
        status: json.status ?? "disconnected",
        userCode: json.userCode,
        authUrl: json.authUrl,
        expiresAt: json.expiresAt,
        message: json.message,
      });
      if (action === "disconnect") {
        setAiMode("");
        setAiText("");
      }
    } catch (err) {
      setCodexConnection({ status: "unavailable", message: (err as Error).message });
    } finally {
      if (!silent) setCodexAuthLoading(false);
    }
  }

  async function askAi() {
    if (!data) return;
    if (codexConnection.status !== "connected") {
      setAiMode("codex-user-login-required");
      setAiText("먼저 이 사이트에서 내 GPT/Codex 계정을 연결해 주세요. 연결 후 예측 버튼을 누르면 현재 선택한 실제 기상/가상 폭우 데이터로 Codex가 직접 위험 판단을 작성합니다.");
      return;
    }
    setAiLoading(true);
    setAiText("");
    try {
      const response = await fetch("/api/codex", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          topDistrict: districtOfTopDrain(data.drains),
          weatherSource: data.weatherSource,
          threshold,
          totalCritical: criticalCount,
          totalHigh: dispatchCount,
          routeDistanceKm: data.route.totalDistanceKm,
          routeEtaMin: data.route.totalEtaMin,
          routeStops: data.route.stops.slice(0, 10).map((stop) => ({ order: stop.order, district: stop.district, name: stop.name, riskIndex: stop.riskIndex, reasonText: stop.reasonText })),
          weather: topWeather.slice(0, 6).map((item) => ({ district: item.district, total24hMm: item.total24hMm, maxHourlyMm: item.maxHourlyMm, rainClass: item.rainClass, weatherScore: item.weatherScore, source: item.source })),
        }),
      });
      const json = await response.json();
      setAiMode(json.mode ?? "unknown");
      setAiText(json.text ?? "AI 브리핑 결과가 비어 있습니다.");
    } catch (err) {
      setAiMode("client-error");
      setAiText((err as Error).message);
    } finally {
      setAiLoading(false);
    }
  }

  if (error) {
    return <main className="shell"><div className="error">오류: {error}</div></main>;
  }

  if (!data) {
    return <main className="shell"><div className="panel loading">서울 침수흔적·빗물받이 후보·기상예보를 결합하는 중…</div></main>;
  }

  return (
    <main className="ops-shell">
      <section className="map-stage" aria-label="서울 집중호우 빗물받이 위험 지도 관제 화면">
        <div className="map" aria-hidden="true" />
        <FallbackMap data={data} drains={visibleDrains} />
        <div className="map-vignette" aria-hidden="true" />

        <nav className="floating-widget widget-toolbar" aria-label="지도 위젯 표시 설정">
          <button className="dock-toggle" type="button" onClick={() => setEveryDock(true)}>전체 숨김</button>
          <button className="dock-toggle" type="button" onClick={() => setEveryDock(false)}>전체 펼침</button>
          <button className="dock-toggle accent" type="button" onClick={() => toggleDock("bottom")}>{collapsedDocks.bottom ? "하단 펼침" : "하단 접기"}</button>
        </nav>

        <header className={`floating-widget ops-topbar resizable-dock ${collapsedDocks.top ? "dock-collapsed" : ""}`}>
          <div className="widget-title-row">
            <div>
              <div className="eyebrow">Seoul Flood Ops · Secure Local Map</div>
              <h1>침수 위험 빗물받이 관제 지도</h1>
            </div>
            <button className="dock-toggle" type="button" onClick={() => toggleDock("top")}>{collapsedDocks.top ? "펼치기" : "접기"}</button>
          </div>
          <div className="dock-body">
            <p>침수흔적 · 구별 강수 예측 · 막힘 추정을 지도 위에서 바로 판단합니다.</p>
            <div className="top-status">
              <span className="live-dot on" />
              <b>외부 지도 키 없는 자체 위험 지도</b>
              <small>{weatherSourceLabel(data.weatherSource)} · {data.modelNotice}</small>
            </div>
          </div>
        </header>

        <aside className={`floating-widget control-dock resizable-dock ${collapsedDocks.controls ? "dock-collapsed" : ""}`} aria-label="지도 필터와 위험지수 설정">
          <div className="widget-title-row compact">
            <div className="dock-label">Map Mission Controls</div>
            <button className="dock-toggle" type="button" onClick={() => toggleDock("controls")}>{collapsedDocks.controls ? "펼치기" : "접기"}</button>
          </div>
          <div className="dock-body">
            <div className="control compact-control">
              <label>위험 임계값</label>
              <input type="range" min={45} max={90} value={threshold} onInput={(event) => setThreshold(Number(event.currentTarget.value))} onChange={(event) => setThreshold(Number(event.currentTarget.value))} />
              <div className="value">{threshold}점 이상 출동</div>
            </div>
            <div className="control compact-control">
              <label>방문 빗물받이</label>
              <input type="range" min={6} max={30} value={maxStops} onInput={(event) => setMaxStops(Number(event.currentTarget.value))} onChange={(event) => setMaxStops(Number(event.currentTarget.value))} />
              <div className="value">상위 {maxStops}개소 동선화</div>
            </div>
            <div className="control compact-control">
              <label>자치구 레이어</label>
              <select value={district} onChange={(event) => setDistrict(event.target.value)}>
                <option value="전체">서울 전체</option>
                {data.districts.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
              </select>
            </div>
            <div className="control compact-control source-control">
              <label>기상 데이터</label>
              <select value={weatherSource} onChange={(event) => setWeatherSource(event.target.value as WeatherSource)}>
                <option value="live">실제 기상</option>
                <option value="scenario">가상 폭우</option>
              </select>
              <div className="value source-value">{weatherSourceDescription(data.weatherSource)}</div>
            </div>
            <button className={onlyCritical ? "primary full" : "secondary full"} onClick={() => setOnlyCritical((value) => !value)}>
              {onlyCritical ? "심각 레이어만 표시" : "전체 위험 레이어 표시"}
            </button>
            <div className="legend vertical">
              <span><i className="dot" style={{ background: "#ff453a" }} />심각 82+</span>
              <span><i className="dot" style={{ background: "#ff9f0a" }} />경계 68+</span>
              <span><i className="dot" style={{ background: "#ffd60a" }} />주의</span>
              <span><i className="dot" style={{ background: "#30d158" }} />관심</span>
            </div>
            <p className="micro-copy">위험지수 = 기상 42% + 침수이력 28% + 막힘AI 16% + 청소경과 8% + 노출도 6%</p>
          </div>
        </aside>

        <aside className={`floating-widget risk-dock resizable-dock ${collapsedDocks.queue ? "dock-collapsed" : ""}`} aria-label="위험 현황과 청소 우선순위">
          <div className="dock-head widget-title-row compact">
            <div>
              <div className="dock-label">Risk Queue</div>
              <h2>현장 출동 우선순위</h2>
            </div>
            <div className="dock-head-actions">
              <span className="count-pill">{formatNumber(visibleDrains.length)}개 표시</span>
              <button className="dock-toggle" type="button" onClick={() => toggleDock("queue")}>{collapsedDocks.queue ? "펼치기" : "접기"}</button>
            </div>
          </div>
          <div className="dock-body risk-body">
            <div className="stats map-stats">
              <div className="stat"><div className="k">심각</div><div className="v">{formatNumber(criticalCount)}</div><div className="s">82점 이상</div></div>
              <div className="stat"><div className="k">출동</div><div className="v">{formatNumber(dispatchCount)}</div><div className="s">{threshold}점 이상</div></div>
              <div className="stat"><div className="k">동선</div><div className="v">{data.route.totalDistanceKm}km</div><div className="s">예상 {data.route.totalEtaMin}분</div></div>
            </div>

            <div className="queue-list">
              {visibleDrains.length === 0 ? (
                <div className="empty-state">현재 필터와 임계값에 맞는 빗물받이가 없습니다. 임계값을 낮추거나 자치구를 전체로 바꿔 주세요.</div>
              ) : visibleDrains.slice(0, 5).map((drain, index) => (
                <article className="queue-item" key={drain.id}>
                  <div className="queue-rank">{index + 1}</div>
                  <div className="queue-main">
                    <strong>{drain.name}</strong>
                    <small>{drain.reasonText}</small>
                    <div className="chips">
                      <span className="chip">{drain.district}</span>
                      <span className="chip">배수능 {drain.capacityClass}</span>
                      <span className="chip">{levelKorean(drain.riskLevel)}</span>
                    </div>
                  </div>
                  <div className={`score ${drain.riskLevel}`}>{drain.riskIndex}</div>
                </article>
              ))}
            </div>

            <div className="ai-box map-ai-box">
              <div className="ai-actions">
                <div><b>AI 위험 예측</b><br/><small>방문자 GPT/Codex 계정으로 실행</small></div>
                <button className="primary" onClick={askAi} disabled={aiLoading || codexConnection.status !== "connected"}>{aiLoading ? "예측 중" : "예측"}</button>
              </div>
              <div className={`codex-connect ${codexConnection.status}`}>
                {codexConnection.status === "connected" ? (
                  <>
                    <span>GPT/Codex 연결됨</span>
                    <button className="secondary tiny" onClick={() => updateCodexConnection("disconnect")} disabled={codexAuthLoading}>해제</button>
                  </>
                ) : codexConnection.status === "pending" ? (
                  <>
                    <div className="codex-code-block">
                      <span>OpenAI 인증 코드</span>
                      <b>{codexConnection.userCode ?? "준비 중"}</b>
                    </div>
                    <div className="codex-auth-actions">
                      {codexConnection.authUrl && <a href={codexConnection.authUrl} target="_blank" rel="noreferrer">인증 열기</a>}
                      <button className="secondary tiny" onClick={() => updateCodexConnection("status")} disabled={codexAuthLoading}>확인</button>
                    </div>
                    <small>{codexConnection.message}</small>
                  </>
                ) : (
                  <>
                    <span>{codexConnection.status === "checking" ? "GPT/Codex 상태 확인 중" : "내 GPT 계정 연결 필요"}</span>
                    <button className="secondary tiny" onClick={() => updateCodexConnection("start")} disabled={codexAuthLoading}>{codexAuthLoading ? "시작 중" : "연결"}</button>
                    <small>{codexConnection.message ?? "연결하면 이 브라우저 사용자의 계정으로만 예측합니다."}</small>
                  </>
                )}
              </div>
              {aiText && (
                <div className="ai-result-card">
                  <div className="ai-result-head">
                    <span>{aiModeLabel(aiMode)}</span>
                    <small>{weatherSourceLabel(data.weatherSource)} · {data.route.routeProvider === "osrm-road" ? "도로 경로" : "대체 경로"}</small>
                  </div>
                  <div className="ai-result-lines">
                    {aiLines(aiText).map((line, index) => <p key={`${index}-${line}`}>{line}</p>)}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>

        <section className={`floating-widget bottom-dock resizable-bottom ${collapsedDocks.bottom ? "dock-collapsed" : ""}`} aria-label="최적 청소 동선과 구별 강수 예측">
          <div className="widget-title-row compact">
            <div className="dock-label">Route / Weather</div>
            <button className="dock-toggle" type="button" onClick={() => toggleDock("bottom")}>{collapsedDocks.bottom ? "크게 펼치기" : "접기"}</button>
          </div>
          <div className="dock-body bottom-grid">
            <div className="route-ribbon">
              <div className="ribbon-title">최적 청소 동선 · {data.route.routeProvider === "osrm-road" ? "도로 기반" : "대체 계산"}</div>
              <div className="route-steps">
                {data.route.stops.length === 0 ? (
                  <div className="empty-state">현재 임계값에 맞는 방문 지점이 없습니다.</div>
                ) : data.route.stops.slice(0, Math.min(maxStops, 12)).map((stop) => (
                  <article className="route-step" key={stop.id}>
                    <b>{stop.order}</b>
                    <span>{stop.district}</span>
                    <small>위험 {stop.riskIndex} · {Math.round(stop.legDistanceM)}m</small>
                  </article>
                ))}
              </div>
            </div>
            <div className="weather-ribbon">
              <div className="ribbon-title">구별 24h 강수 예측</div>
              <div className="weather-strip">
                {topWeather.slice(0, 4).map((weather) => (
                  <div className="weather-chip" key={weather.district}>
                    <b>{weather.district}</b>
                    <span>{weather.total24hMm}mm · {weather.maxHourlyMm}mm/h</span>
                    <small>위험 {weather.weatherScore} · {weather.rainClass}</small>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <div className="map-note map-data-note">
          <b>데이터:</b> 서울시 침수흔적도 공식 SHP 변환 + 침수흔적 인접 빗물받이 청소 후보점. 실제 자치구 CSV를 넣으면 같은 엔진으로 재계산됩니다.
        </div>
      </section>
    </main>
  );
}
