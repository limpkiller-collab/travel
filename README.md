# 나의 여행기록 ✈️

**▶ https://limpkiller-collab.github.io/travel/**

다녀온 여행과 다가올 여행을 한곳에 모은 대시보드입니다. 빌드 과정이 없는 정적 사이트이며, `main`에 병합하면 GitHub Pages로 공개됩니다.

- **허브** (`index.html`): 방문 지도, 경비·시간·장소 통계, 연도·지역별 여행 목록, 위시리스트
- **여행 상세** (`trip.html?id=<여행 id>`): 일정, 맛집, 카페, 관광, 숙소, 경비, 정보

| 여행 | 기간 | 상세 페이지 |
| --- | --- | --- |
| 🏮 타이중 | 2026.04.17–20 | [taichung2026](https://limpkiller-collab.github.io/travel/trip.html?id=taichung2026) |
| 🗼 프랑스 | 2026.06.02–13 | [france2026](https://limpkiller-collab.github.io/travel/trip.html?id=france2026) |
| ⛩️ 히로시마 | 2026.07.24–26 | [hiroshima2026](https://limpkiller-collab.github.io/travel/trip.html?id=hiroshima2026) |
| 🐕 제주 | 2026.10.07–10 | [jeju2026](https://limpkiller-collab.github.io/travel/trip.html?id=jeju2026) |
| 🛶 닌빈 · 하노이 | 2026.12.02–05 | [vietnam2026](https://limpkiller-collab.github.io/travel/trip.html?id=vietnam2026) |

2025년까지의 여행은 허브 목록에서 원본 스프레드시트로 연결됩니다.

## 데이터

| 위치 | 내용 |
| --- | --- |
| `data/trips.json` | 허브에 보이는 여행 목록과 경비 합계 |
| `data/trips/<여행 id>.json` | 여행 상세의 일정, 장소, 숙소, 예산, 팁 |
| `data/wishlist.json` | 위시리스트 |
| Firebase `dashboards/<여행 id>` | 화면에서 직접 입력한 경비, 일정, 장소, 숙소, 완료 표시. 이 저장소에는 없으며 상세의 정보 탭에서 JSON으로 내려받을 수 있습니다. |

## 로그인과 접근 규칙

화면은 구글 로그인(`js/auth.js`)으로 누구인지만 확인하고, 읽기·쓰기 허용은 Firebase 콘솔의 Realtime Database **규칙**이 정합니다. 허용할 이메일은 콘솔에만 적고 이 저장소에는 적지 않습니다.

```json
{
  "rules": {
    "dashboards": {
      ".read": "auth != null && auth.token.email_verified === true && auth.token.email === '허용할 이메일'",
      ".write": "auth != null && auth.token.email_verified === true && auth.token.email === '허용할 이메일'"
    }
  }
}
```

규칙을 잠그기 전에도 화면은 그대로 동작합니다. 로그인이 막히는 주소가 있으면 Firebase 콘솔의 Authentication > 설정 > 승인된 도메인에 더합니다. 이 저장소의 `data/`에 적힌 경비 합계와 예산은 로그인과 관계없이 공개됩니다.

## 새 여행 추가

1. `data/trips/`에 `<여행 id>.json`을 만듭니다. 기존 파일을 복사해 고치는 편이 빠릅니다. `meta.firebasePath`는 `dashboards/<여행 id>`로 적습니다.
2. `data/trips.json` 끝에 같은 `id`로 항목을 추가하고 `url`을 `./trip.html?id=<여행 id>`로 적습니다. 경비를 실시간으로 합산하려면 `fb`에 `{ "path": "dashboards/<여행 id>/expenses", "schema": 2 }`를 넣습니다.

장소 사진은 `python3 scripts/pack_photos.py <원본 폴더> <여행 id>`로 가볍게 변환하고 위치 정보를 지울 수 있습니다.

## 위시리스트 추가

`data/wishlist.json` 배열에 아래 모양으로 넣습니다. `countryIso`는 지도 색칠에 쓰는 ISO 3166-1 숫자 코드입니다.

```json
{
  "id": "wish-<도시>",
  "city": "도시", "country": "나라", "countryIso": "000",
  "region": "동남아 | 동북아 | 유럽 | 한국 | 미주",
  "domestic": false,
  "coords": [위도, 경도],
  "type": "신규 희망 | 재방문 희망",
  "reason": "가고 싶은 이유",
  "bestSeason": "적정 계절", "expectedDays": 5,
  "priority": "높음 | 보통 | 낮음",
  "cityTag": "공항 코드",
  "status": "위시 | 예정 | 다녀옴"
}
```

## 코드를 고칠 때

JS·CSS 파일을 바꾸면 불러오는 쪽의 `?v=N` 숫자도 올려야 브라우저가 새 파일을 받습니다.
