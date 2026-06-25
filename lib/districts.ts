import type { District } from "./types";

export const DISTRICTS: District[] = [
  { name: "종로구", lat: 37.5735, lon: 126.9789, drainCountEstimate: 14800, imperviousScore: 72 },
  { name: "중구", lat: 37.5636, lon: 126.9976, drainCountEstimate: 15600, imperviousScore: 82 },
  { name: "용산구", lat: 37.5326, lon: 126.9909, drainCountEstimate: 17600, imperviousScore: 74 },
  { name: "성동구", lat: 37.5633, lon: 127.0369, drainCountEstimate: 22400, imperviousScore: 78 },
  { name: "광진구", lat: 37.5385, lon: 127.0823, drainCountEstimate: 19600, imperviousScore: 73 },
  { name: "동대문구", lat: 37.5744, lon: 127.0396, drainCountEstimate: 21900, imperviousScore: 80 },
  { name: "중랑구", lat: 37.6063, lon: 127.0927, drainCountEstimate: 23800, imperviousScore: 70 },
  { name: "성북구", lat: 37.5894, lon: 127.0167, drainCountEstimate: 24500, imperviousScore: 69 },
  { name: "강북구", lat: 37.6396, lon: 127.0257, drainCountEstimate: 18400, imperviousScore: 62 },
  { name: "도봉구", lat: 37.6688, lon: 127.0471, drainCountEstimate: 17100, imperviousScore: 60 },
  { name: "노원구", lat: 37.6542, lon: 127.0568, drainCountEstimate: 26800, imperviousScore: 67 },
  { name: "은평구", lat: 37.6176, lon: 126.9227, drainCountEstimate: 24100, imperviousScore: 65 },
  { name: "서대문구", lat: 37.5791, lon: 126.9368, drainCountEstimate: 18300, imperviousScore: 72 },
  { name: "마포구", lat: 37.5663, lon: 126.9019, drainCountEstimate: 24900, imperviousScore: 79 },
  { name: "양천구", lat: 37.5169, lon: 126.8664, drainCountEstimate: 27800, imperviousScore: 73 },
  { name: "강서구", lat: 37.5509, lon: 126.8495, drainCountEstimate: 28900, imperviousScore: 71 },
  { name: "구로구", lat: 37.4955, lon: 126.8875, drainCountEstimate: 23200, imperviousScore: 80 },
  { name: "금천구", lat: 37.4569, lon: 126.8954, drainCountEstimate: 16200, imperviousScore: 79 },
  { name: "영등포구", lat: 37.5264, lon: 126.8962, drainCountEstimate: 26500, imperviousScore: 86 },
  { name: "동작구", lat: 37.5124, lon: 126.9393, drainCountEstimate: 20500, imperviousScore: 74 },
  { name: "관악구", lat: 37.4784, lon: 126.9516, drainCountEstimate: 25700, imperviousScore: 70 },
  { name: "서초구", lat: 37.4837, lon: 127.0324, drainCountEstimate: 31980, imperviousScore: 78 },
  { name: "강남구", lat: 37.5172, lon: 127.0473, drainCountEstimate: 40587, imperviousScore: 88 },
  { name: "송파구", lat: 37.5145, lon: 127.1059, drainCountEstimate: 30589, imperviousScore: 75 },
  { name: "강동구", lat: 37.5301, lon: 127.1238, drainCountEstimate: 23600, imperviousScore: 68 }
];

export const SEOUL_CITY_HALL = { name: "서울시청 수방 지휘점", lat: 37.5665, lon: 126.9780 };

export function getDistrict(name: string) {
  return DISTRICTS.find((district) => district.name === name) ?? DISTRICTS[0];
}
