# 부활 RISE 0.5.1-A 지도 자료 및 가공 기록

작성일: 2026-12-02 (Asia/Seoul)

## 사용 자료와 권리

Natural Earth 공식 배포 자료를 사용했다. Natural Earth의 이용 조건은 사이트에 배포된 벡터·래스터 자료를 Public Domain으로 밝히며 상업적 이용을 허용한다. 별도 표기는 의무가 아니지만 이 문서와 게임의 제작자 안내에 출처를 남기는 것을 권장한다.

- [Natural Earth 1:10m Physical Vectors](https://www.naturalearthdata.com/downloads/10m-physical-vectors/)
- [Natural Earth 1:10m Cultural Vectors](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/)
- [Natural Earth 1:10m Shaded Relief](https://www.naturalearthdata.com/downloads/10m-raster-data/10m-shaded-relief/)
- [Natural Earth 이용 조건](https://www.naturalearthdata.com/about/terms-of-use/)

| 내려받은 파일 | 배포 자료 식별자 | 크기 | SHA-256 | 이번 사용 |
|---|---:|---:|---|---|
| `ne_10m_admin_0_countries.zip` | 5.1.1 | 4,930,492 bytes | `CE1AC7036499A0EDD641FBC093CD209A98F96A49D2ECA8480AAACAD35138A7F6` | KOR 남한 육지·섬 채움 영역 |
| `ne_10m_coastline.zip` | 내부 VERSION `5.0.0-pre9`; 배포 목록 표기는 `4.1.0` | 3,069,451 bytes | `BFA04CDBCBEF07EF90DFCA1DABB48062ECA29900A113DF0F389303E255484017` | KOR 영역과 대조한 해안선 획득 |
| `ne_10m_rivers_lake_centerlines.zip` | 5.0.0 | 2,079,507 bytes | `DED71B01870855CCFE19B51F2EC14C9BB48FAE23C0E9F3C11974D426433B5C38` | 한강·남한강·낙동강 |
| `ne_10m_geography_regions_elevation_points.zip` | 5.0.0 | 240,144 bytes | `C7465B5DF43045C3B639AB26CE61128273C2391B597074077A55F06FE63E1C99` | 설악산·지리산·한라산 표고 표식 |
| `SR_LR.zip` | 내부 VERSION `2.0.0`; 공식 목록 페이지 표기 `3.2.0` | 25,179,752 bytes | `E3AA47B13AFF26E1B4B3792A94100D8667D3147046AEAC7840BE00A15F839D18` | 지형 명암. 16,200×8,100 8-bit 회색 TIFF를 세계 지도 좌표로 잘라 사용 |
| `ne_10m_land.zip` | 5.1.1 | 3,269,070 bytes | `E547D749445EAA0964ABA76738090EC88F5E63C4585122170F98C67A7EA922DC` | 확보, 이번 KOR 출력에는 미사용 |
| `ne_10m_minor_islands.zip` | 4.1.0 | 314,932 bytes | `47C0B3CE26DF7B4DBABDBB251023918CB2F5C83462A426288F1F253DA7284DB2` | 확보, KOR 국가 다각형에 섬이 포함되어 미사용 |
| `ne_10m_lakes.zip` | 5.0.0 | 2,349,685 bytes | `0803A06F9C3CB4671D89B68C48B142AAD9366BA40F665245E12A913FBC61722A` | 확보, 선택한 지도 영역에서 표시할 호수 피처를 찾지 못해 미사용 |

원본 ZIP과 압축을 푼 파일은 로컬의 `design/map/source/`에 보존했다. 지도 가공을 다시 실행하려면 위 배포 페이지에서 ZIP을 내려받아 `design/map/source/`에 넣고, 각각 `design/map/source/extracted/` 아래 ZIP 이름과 같은 폴더에 압축을 푼다. 해안선과 음영 자료의 목록 버전과 ZIP 내부 VERSION 표기가 다르므로 두 표기를 모두 기록했다. ZIP SHA-256은 사용한 정확한 파일을 식별한다.

## 가공 방법

1. `ne_10m_admin_0_countries`에서 `ADM0_A3=KOR` 피처를 선택했다. 원본은 53개 링, 3,060점이다. 남한 육지와 섬을 채우는 마스크로 쓰며, 북쪽의 정치 경계는 선으로 그리지 않는다.
2. 폐곡선은 Douglas–Peucker 방식, 경위도 평면 허용 오차 0.004도로 단순화했다. 닫힘점을 포함해 1,681점이며, 반복 닫힘점은 게임 내 데이터에서 생략하고 Canvas 경로가 닫는다. 아주 작은 링은 유효한 다각형이 남도록 원래 점을 보존했다.
3. `ne_10m_coastline`의 선분을 KOR 경계 자료와 0.02도 이내로 대조해 남한 해안선만 추렸다. 해안선은 허용 오차 0.006도로 단순화했고 53개 선 조각, 1,308점이 남았다. 북쪽 경계선은 해안선 자료에 없으므로 별도 선으로 만들지 않았다.
4. 하천 자료에서 한강 10점, 남한강 89점, 낙동강 114점을 선택해 단순화했다.
5. 표고 자료에서 설악산 1,708m, 지리산 1,915m, 한라산 1,950m 지점을 확인해 지도 표식으로 썼다. 배경의 회색 명암은 Natural Earth가 SRTM Plus를 낮은 해상도로 만든 음영 래스터다. 이는 원본 DEM이나 상세 고도 격자가 아니다.
6. 남한 지형·해안·하천·봉우리 자료는 `design/map/processed/`의 GeoJSON과 게임 내 숫자 배열에 반영했다. 음영 TIFF는 450×690 PNG로 화면 지도 영역에 맞춰 자르고, 게임은 PNG를 단일 HTML 안에 인라인으로 포함한다.

가공 산출물 SHA-256:

- `rise_korea_land_10m.geojson`: `2EF826BFB7EE882DA7873CA63E58028D7E34A5B251A7BFEBF743715820B0FB16`
- `rise_korea_coast_10m.geojson`: `9B23195624BB826C70682F89FDC4245AFB345B7C89D1DF4EB9BE2C7461AFA59B`
- `rise_korea_rivers_10m.geojson`: `392AC04E1AD127710A7F8DFEA0A8379B1858C7B770BD8B8CD3C5C08F28BACDBA`
- `rise_korea_peaks_10m.geojson`: `390603A78731BF52AF3D433A8BA22C191016540C6C6BEB02F1D40BBF4141A346`
- `rise_sea_routes_display.json`: `C565FE7D86C0D95810355ED495475D4B8D406496758835362EB1F1DDBE3DD0EA`
- `relief_world.png`: `94632AFB446393C5ED85B96921F9D61F88950B64F2E4CB02BA5F76A7999FABFF`

## 화면 좌표와 게임 규칙 분리

- 각 기존 노드에 표시 전용 `mapGeo: [경도, 위도]`를 추가했다. 보통 도시는 기존 `ll` 값을 복사해 사용한다. 서해 섬마을은 신안 섬 다각형 안의 `[126.12, 34.75]`, 울릉도는 실제 섬 다각형 안의 `[130.86, 37.50]`을 쓴다.
- 제주도는 기존 지도 창 안에 실제 다각형으로 배치하고, 울릉도도 별도 창에 실제 다각형으로 배치한다. 이 두 창의 표시 배율은 지리 비율과 다르지만 `mapGeo` 원 좌표는 유지한다. 도시·특수 장소 표식과 터치 판정은 같은 표시 좌표에서 계산한다.
- 모든 노드의 기존 `rx`, `ry`, ID, 배열 순서와 `ROADS` 연결은 유지했다. 새 바닷길 표시 경유점은 화면 표현 전용이며 이동 그래프나 거리 계산에 연결하지 않는다.
- 30개 기존 노드 모두 지형 다각형 안에 있는지 확인했다. 프로젝트 문서는 24개 도시와 6개 특수 장소로 30개를 적고, 실제 코드도 30개다. 요청문에 적힌 31개와 차이가 있어 노드를 만들거나 추가하지 않았다.

## 표시 경로와 성능 구조

- 지도는 종이 바탕·바다 빗금·육지·음영·해안선·하천·봉우리·제주/울릉 창을 화면용 정적 캔버스에 그린다. 세이브 상태에 따라 바뀌는 잠식·인물·이벤트·선택 표시는 별도로 다시 그린다.
- 정적 레이어는 화면 크기, 확대 배율, 이동량, 바다 잠식 단계가 같으면 재사용한다. 지도 드래그와 확대 중에는 화면 좌표가 바뀌므로 캐시를 다시 만든다.
- 기존 10개 뱃길의 표시 경유점은 육지 마스크를 장애물로 둔 격자 경로 탐색으로 만들었다. 뱃길과 육지 길의 그래프는 변경하지 않았다.
- 실제 기기 프레임 시간과 큰 글씨·확대 상태의 읽기 쉬움은 브라우저 및 모바일 실기기 검증 전까지 미검증이다.

## 사용하지 않은 자료와 한계

- Natural Earth 10m 자료는 축척에 맞춘 일반화 자료다. 작은 섬·연안 굴곡·하천을 실측용으로 해석하면 안 된다.
- 이 버전은 지도 명암과 봉우리 표식은 출처가 있는 자료를 사용하지만, 기존 먹선 능선은 장식용 경로다. 특정 산맥의 정확한 중심선을 나타낸다고 주장하지 않는다.
- 첨부된 참고 이미지들은 아트 방향 참고로만 사용했고, 게임 자산이나 배경으로 복사하지 않았다.
- 메뉴의 「만든 사람들」에 `지도 윤곽: Natural Earth (public domain)` 문구를 추가했다. 지형 음영·하천·표고 자료도 Natural Earth에서 왔으며 상업 이용 조건을 문서에 남겼다.
- Natural Earth 자료의 상업 사용은 허용된다. 사용자 첨부 이미지·기존 WOFF2 글꼴 등 이번에 사용하지 않은 자료의 권리는 별도로 확인해야 한다.
