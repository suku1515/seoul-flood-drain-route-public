# 서울 집중호우 침수 위험 빗물받이 청소 동선 최적화

서울시 침수흔적도, 구별 강수 예보, 빗물받이 청소 후보점을 결합해 **위험 예상 지수**를 산출하고, 집중호우 전후 청소 동선을 자동 최적화하는 Next.js 웹앱입니다. 외부 지도 SDK 키가 브라우저에 노출되지 않도록 Naver Maps JavaScript SDK를 제거하고, 공개 데이터 좌표를 자체 SVG 위험 지도로 렌더링합니다.

## 핵심 기능

- 외부 지도 키 없는 자체 좌표 기반 위험 지도 렌더링
- 서울 열린데이터광장 **서울시 침수흔적도(OA-15636)** SHP → GeoJSON 변환
- 서울 빗물받이 설치 규모 공개자료 기반의 침수흔적 인접 청소 후보점 생성
- Open-Meteo `best_match` 기본, `OPEN_METEO_MODEL=ecmwf_ifs`로 ECMWF 고정 가능
- 위험 예상 지수: `기상 42% + 침수흔적 28% + AI막힘추정 16% + 최근청소 8% + 도시노출 6%`
- 위험도+거리 기반 greedy route optimizer, OSRM 도로 경로 실패 시 직선거리 대체
- 방문자별 Codex CLI 기기 인증: 서버 공용 OpenAI API 키 없이 브라우저 세션별 GPT/Codex 계정으로만 AI 브리핑 실행

## 실행

```bash
cd /home/owner/flood-drain-route
npm install
npm run data:build
cp .env.example .env.local
# 필요 시 OPEN_METEO_MODEL=ecmwf_ifs
npm run dev
```

브라우저: http://localhost:3000

## GitHub + Vercel 배포

1. GitHub 저장소에 push합니다.
2. Vercel에서 해당 저장소를 Import합니다. Framework Preset은 `Next.js`입니다.
3. Vercel 환경변수는 선택 사항입니다.
   ```env
   OPEN_METEO_MODEL=best_match
   CODEX_MODEL=
   ```
4. Build Command는 기본값 `npm run build`, Output Directory는 기본값 그대로 둡니다.

주의: 지도는 자체 SVG 지도라서 `NEXT_PUBLIC_NAVER_*` 같은 브라우저 공개 키가 필요하지 않습니다. Codex 브리핑은 사이트 방문자가 자신의 GPT/Codex 계정을 기기 인증으로 연결했을 때만 실행됩니다.

## 환경변수

```env
OPEN_METEO_MODEL=best_match
# 비워두면 Codex CLI 기본 모델/프로필 사용
CODEX_MODEL=
```

## 보안 구조

- `.env.local`, `.env`, `.env*.local`은 `.gitignore`로 GitHub에 올라가지 않습니다.
- Naver Maps JavaScript SDK를 호출하지 않으므로 브라우저 개발자도구/번들/네트워크 탭에 네이버 지도 키가 나타나지 않습니다.
- 서버 공용 `OPENAI_API_KEY`, `CODEX_AUTH_JSON_B64`, `CODEX_OAUTH_ENABLED` 방식은 사용하지 않습니다.
- `/api/codex`는 httpOnly 쿠키의 방문자 세션이 Codex OAuth 연결 상태일 때만 Codex CLI를 실행합니다.
- Codex CLI 하위 프로세스에는 `CODEX_HOME`, `HOME`, `PATH`, 인증서 관련 최소 환경변수만 전달해 서버 환경변수 유출 가능성을 줄였습니다.
- Codex CLI는 `--ephemeral --sandbox read-only`로 실행하고, API 요청 크기 제한과 간단한 rate limit을 적용했습니다.

## Codex OAuth 작동 방식

1. 사용자가 대시보드에서 “연결”을 누르면 `/api/codex-session`이 서버의 Codex CLI를 `codex login --device-auth`로 실행합니다.
2. 서버는 방문자별 임시 `CODEX_HOME` 디렉터리를 만들고, 인증 코드와 OpenAI 기기 인증 URL을 브라우저에 보여 줍니다.
3. 사용자가 OpenAI 페이지에서 코드를 입력하면 해당 브라우저 세션의 임시 `CODEX_HOME/auth.json`에만 인증 정보가 저장됩니다.
4. “예측” 버튼을 누르면 `/api/codex`가 현재 위험 데이터만 정리해서 Codex CLI에 전달합니다.
5. Codex CLI는 읽기 전용 샌드박스에서 5줄 이내 현장 브리핑을 생성하고, 연결 해제 시 해당 방문자 세션의 인증 파일을 삭제합니다.

## 데이터 교체

현재 `public/data/storm_drains.geojson`은 공식 침수흔적 주변에 생성한 **청소 후보점**입니다. 서울시/자치구 내부 빗물받이 전수 좌표 CSV가 있으면 같은 속성 형식으로 변환해 이 파일만 교체하면 됩니다.

필수 속성은 `lib/types.ts`의 `DrainProperties` 참고:

- `id`, `district`, `name`, `nearestFloodZoneId`, `nearestFloodDistanceM`
- `historicalScore`, `blockageScore`, `lastCleanedDays`, `capacityClass`

## 검증 명령

```bash
npm run data:build
npm run build
```
