import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "서울 집중호우 빗물받이 청소 동선 최적화",
  description: "상습 침수흔적·서울 빗물받이 작업 후보·구별 기상예측 기반 침수 위험 지수와 청소 동선을 계산합니다."
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ko">
      <body>{children}</body>
    </html>
  );
}
