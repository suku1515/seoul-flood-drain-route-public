#!/usr/bin/env python3
"""Build browser-ready GeoJSON fixtures for the Seoul flood/drain routing demo.

Inputs:
- Official Seoul Open Data Plaza flood footprint shapefiles, downloaded as ZIPs.
- Seoul Research/Seoul press public counts for catch basins. Per-basin point
  coordinates are not released as a citywide open file, so this script creates
  auditable *derived work-order points* near official flood footprints. The app
  labels them as derived-demo and can be swapped with an official uploaded CSV
  later without changing the risk/route pipeline.
"""
from __future__ import annotations

import json
import math
import random
import tempfile
import zipfile
from pathlib import Path
from typing import Iterable, Sequence
from urllib.request import Request, urlopen

import shapefile  # pyshp
from pyproj import Transformer

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / 'data' / 'raw'
OUT = ROOT / 'public' / 'data'
RAW.mkdir(parents=True, exist_ok=True)
OUT.mkdir(parents=True, exist_ok=True)

FLOOD_ZIPS = {
    '2024_flood.zip': 'https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false&infId=OA-15636&seqNo=&seq=32&infSeq=1',
    '2023_flood.zip': 'https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?useCache=false&infId=OA-15636&seqNo=&seq=31&infSeq=1',
}

DISTRICT_COUNTS = {
    '종로구': 14800, '중구': 15600, '용산구': 17600, '성동구': 22400, '광진구': 19600,
    '동대문구': 21900, '중랑구': 23800, '성북구': 24500, '강북구': 18400, '도봉구': 17100,
    '노원구': 26800, '은평구': 24100, '서대문구': 18300, '마포구': 24900, '양천구': 27800,
    '강서구': 28900, '구로구': 23200, '금천구': 16200, '영등포구': 26500, '동작구': 20500,
    '관악구': 25700, '서초구': 31980, '강남구': 40587, '송파구': 30589, '강동구': 23600,
}

# Shapefile PRJ says KGD2002 Unified Coordinate System, equivalent to EPSG:5179 for these files.
TO_WGS84 = Transformer.from_crs('EPSG:5179', 'EPSG:4326', always_xy=True)


def download_if_needed(name: str, url: str) -> None:
    target = RAW / name
    if target.exists() and zipfile.is_zipfile(target):
        return
    print(f'downloading {name}')
    req = Request(url, headers={'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'ko-KR,ko;q=0.9'})
    with urlopen(req, timeout=120) as response:
        data = response.read()
    target.write_bytes(data)
    if not zipfile.is_zipfile(target):
        raise RuntimeError(f'{name} did not download as a ZIP; got {data[:80]!r}')


def close_ring(points: list[list[float]]) -> list[list[float]]:
    if points and points[0] != points[-1]:
        points.append(points[0])
    return points


def shape_to_geojson(shape: shapefile.Shape):
    part_starts = list(shape.parts) + [len(shape.points)]
    rings: list[list[list[float]]] = []
    for start, end in zip(part_starts, part_starts[1:]):
        ring: list[list[float]] = []
        for x, y in shape.points[start:end]:
            lon, lat = TO_WGS84.transform(x, y)
            ring.append([round(lon, 7), round(lat, 7)])
        if len(ring) >= 4:
            rings.append(close_ring(ring))
    if not rings:
        return None
    # Most records are single small polygons. Treat multiple parts as MultiPolygon for safety.
    if len(rings) == 1:
        return {'type': 'Polygon', 'coordinates': [rings[0]]}
    return {'type': 'MultiPolygon', 'coordinates': [[ring] for ring in rings]}


def centroid_of_coords(geometry) -> tuple[float, float]:
    if geometry['type'] == 'Polygon':
        ring = geometry['coordinates'][0]
    else:
        ring = geometry['coordinates'][0][0]
    xs = [p[0] for p in ring[:-1]]
    ys = [p[1] for p in ring[:-1]]
    return sum(xs) / len(xs), sum(ys) / len(ys)


def load_flood_zones() -> list[dict]:
    for name, url in FLOOD_ZIPS.items():
        download_if_needed(name, url)

    features: list[dict] = []
    for zip_path in sorted(RAW.glob('*_flood.zip')):
        if not zipfile.is_zipfile(zip_path):
            continue
        with tempfile.TemporaryDirectory() as td:
            with zipfile.ZipFile(zip_path) as archive:
                archive.extractall(td)
            shp_path = next(Path(td).glob('*.shp'))
            reader = shapefile.Reader(str(shp_path), encoding='cp949')
            field_names = [field[0] for field in reader.fields[1:]]
            for idx, shape_record in enumerate(reader.iterShapeRecords()):
                record = dict(zip(field_names, shape_record.record))
                geometry = shape_to_geojson(shape_record.shape)
                if not geometry:
                    continue
                year = int(str(record.get('F_YR') or record.get('INV_YR') or zip_path.name[:4])[:4])
                district = str(record.get('GU_NAM') or '서울시')
                address = str(record.get('F_ZONE_NM') or f'{district} 침수흔적')
                area = float(record.get('F_AREA') or 0)
                depth = float(record.get('F_SHIM') or 0)
                reason = str(record.get('F_RSN_DTL') or record.get('F_DISA_NM') or '침수흔적')
                centroid = centroid_of_coords(geometry)
                features.append({
                    'type': 'Feature',
                    'geometry': geometry,
                    'properties': {
                        'id': f'flood-{year}-{idx}',
                        'year': year,
                        'district': district,
                        'address': address,
                        'depthM': round(depth, 2),
                        'areaM2': round(area, 1),
                        'reason': reason,
                        'centroid': [round(centroid[0], 7), round(centroid[1], 7)],
                    }
                })
    return features


def offset_lon_lat(lon: float, lat: float, meters: float, angle_rad: float) -> tuple[float, float]:
    dlat = math.sin(angle_rad) * meters / 111_000
    dlon = math.cos(angle_rad) * meters / (111_000 * math.cos(math.radians(lat)))
    return lon + dlon, lat + dlat


def generate_drain_candidates(flood_features: Sequence[dict]) -> list[dict]:
    random.seed(20260620)
    drains: list[dict] = []
    # Recent and large flood traces get more work-order candidates.
    ranked = sorted(
        flood_features,
        key=lambda f: (f['properties']['year'], f['properties']['areaM2']),
        reverse=True,
    )
    for feature in ranked:
        props = feature['properties']
        lon, lat = props['centroid']
        district = props['district']
        area = float(props.get('areaM2') or 0)
        depth = float(props.get('depthM') or 0.2)
        repeats = 2 + min(4, int(area // 120))
        if props['year'] >= 2024:
            repeats += 1
        for local_idx in range(repeats):
            angle = ((len(drains) * 137.508 + local_idx * 41.0) % 360) * math.pi / 180
            distance = 35 + ((len(drains) * 37 + local_idx * 29) % 230)
            drain_lon, drain_lat = offset_lon_lat(lon, lat, distance, angle)
            district_count = DISTRICT_COUNTS.get(district, 20_000)
            history_score = max(45, min(100, 98 - distance * 0.13 + min(depth, 1.2) * 16 + min(area, 900) / 55))
            blockage_score = max(12, min(100, 28 + (district_count / 584438) * 120 + (len(drains) * 17) % 44 + depth * 12))
            last_cleaned = 9 + ((len(drains) * 19 + props['year']) % 86)
            capacity = 'C' if blockage_score >= 72 or depth >= 0.4 else 'B' if blockage_score >= 48 else 'A'
            drains.append({
                'type': 'Feature',
                'geometry': {'type': 'Point', 'coordinates': [round(drain_lon, 7), round(drain_lat, 7)]},
                'properties': {
                    'id': f'drain-{len(drains)+1:04d}',
                    'district': district,
                    'name': f'{district} 침수흔적 인접 빗물받이 후보 {len(drains)+1:04d}',
                    'source': 'derived-demo',
                    'nearestFloodZoneId': props['id'],
                    'nearestFloodDistanceM': round(distance, 1),
                    'historicalScore': round(history_score, 1),
                    'blockageScore': round(blockage_score, 1),
                    'lastCleanedDays': int(last_cleaned),
                    'capacityClass': capacity,
                    'note': '서울시 공식 침수흔적도 주변에 생성한 청소 작업 후보점입니다. 실제 자치구 빗물받이 좌표 CSV로 교체 가능.',
                }
            })
            if len(drains) >= 950:
                return drains
    return drains


def main() -> None:
    flood_features = load_flood_zones()
    drains = generate_drain_candidates(flood_features)
    sources = {
        'floodZones': {
            'name': '서울시 침수흔적도',
            'provider': '서울 열린데이터광장 OA-15636',
            'url': 'https://data.seoul.go.kr/dataList/OA-15636/F/1/datasetView.do',
            'yearsUsed': sorted({f['properties']['year'] for f in flood_features}),
            'featureCount': len(flood_features),
            'license': '서울 열린데이터광장/공공누리 출처표시 계열',
        },
        'stormDrains': {
            'name': '서울 빗물받이 청소 후보점',
            'status': 'derived-demo',
            'featureCount': len(drains),
            'basis': '서울시 전체 빗물받이 약 58만 개 및 자치구별 공개 설치 수, 공식 침수흔적도 주변 후보점 생성',
            'replacement': '자치구/서울시 내부 빗물받이 좌표 CSV를 public/data/storm_drains.geojson 형식으로 교체하면 동일 로직 사용',
            'reference': 'https://www.si.re.kr/bbs/view.do?key=2024100039&pstSn=2506040003',
        },
        'weather': {
            'name': 'Open-Meteo Forecast API',
            'url': 'https://api.open-meteo.com/v1/forecast',
            'defaultModel': 'best_match',
            'ecmwfOption': 'OPEN_METEO_MODEL=ecmwf_ifs',
            'variables': ['precipitation', 'precipitation_probability'],
        },
        'riskIndexFormula': '0.42*기상위험 + 0.28*침수흔적근접 + 0.16*AI막힘추정 + 0.08*최근청소경과 + 0.06*불투수/도시노출도',
    }
    (OUT / 'flood_zones.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': flood_features}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (OUT / 'storm_drains.geojson').write_text(json.dumps({'type': 'FeatureCollection', 'features': drains}, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    (OUT / 'sources.json').write_text(json.dumps(sources, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'wrote {len(flood_features)} flood zones and {len(drains)} drain candidates to {OUT}')


if __name__ == '__main__':
    main()
