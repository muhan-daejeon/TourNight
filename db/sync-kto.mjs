// KTO TourAPI → 야간 검수 대상 등록 (1단계: 대전 전체를 훑어 검수 큐에 올린다)
// 사용법: npm run db:sync
//
// 원천 정보(이름·주소·좌표·사진)는 저장하지 않는다. 서비스가 그것들을 요청
// 시점에 API로 받기 때문이다(src/lib/kto-live.ts). 여기서 DB에 남기는 것은
// '어떤 곳을 검수 대상으로 볼지'와 우리 카테고리 판정뿐이다.
import postgres from "postgres";

const BASE_URL = "https://apis.data.go.kr/B551011/KorService2";
const DAEJEON = "30"; // 대전 법정동 시도 코드 (lDongRegnCd) — areaCode(3)는 거의 빈 목록이 온다
// 12 관광지, 14 문화시설, 15 축제/공연/행사, 28 레포츠, 38 쇼핑
const CONTENT_TYPES = ["12", "14", "15", "28", "38"];

const sql = postgres(process.env.DATABASE_URL, { prepare: false });

async function fetchPage(contentTypeId, pageNo) {
  const params = new URLSearchParams({
    serviceKey: process.env.KTO_API_KEY,
    MobileOS: "ETC",
    MobileApp: "TourNight",
    _type: "json",
    numOfRows: "100",
    pageNo: String(pageNo),
    arrange: "A",
    lDongRegnCd: DAEJEON,
    contentTypeId,
  });
  const res = await fetch(`${BASE_URL}/areaBasedList2?${params}`);
  if (!res.ok) throw new Error(`KTO ${res.status}`);
  const data = await res.json();
  const body = data?.response?.body;
  return { items: body?.items?.item ?? [], total: body?.totalCount ?? 0 };
}

// 카테고리 매핑: 축제 → festival, 자연(A01) → nature, 과학 관련 → science, 그 외 → city
function mapCategory(item) {
  if (item.contenttypeid === "15") return "festival";
  if (item.cat1 === "A01") return "nature";
  if (["A02060100", "A02060200", "A02060300"].includes(item.cat3)) return "science"; // 과학관·기념관·전시관
  // 대전 정체성: 엑스포·과학·천문 계열은 이름 기준으로 과학 분류
  if (/과학|엑스포|천문|우주/.test(item.title)) return "science";
  // 공원·유원지·수변·산림은 자연으로 (KTO는 도시공원을 인문관광지로 분류하지만 체감상 자연)
  if (/공원|유원지|수변|산림|숲|대청호/.test(item.title) && !/광장/.test(item.title)) return "nature";
  return "city";
}

let upserted = 0;
try {
  for (const type of CONTENT_TYPES) {
    let page = 1;
    let total = Infinity;
    let got = 0;
    while (got < total) {
      const { items, total: t } = await fetchPage(type, page);
      total = t;
      if (items.length === 0) break;
      got += items.length;
      for (const it of items) {
        if (!it.mapx || !it.mapy || Number(it.mapx) === 0) continue; // 좌표 없는 데이터 제외
        // 판정에 필요한 것만 남긴다 — 이름·주소·좌표·사진은 저장하지 않는다.
        // content_type_id는 다음 단계(운영시간 조회)에서 쓰고, category는 우리 판정이다.
        await sql`
          insert into night_spots (content_id, category, content_type_id)
          values (${it.contentid}, ${mapCategory(it)}, ${it.contenttypeid})
          on conflict (content_id) do update set
            category = excluded.category,
            content_type_id = excluded.content_type_id
        `;
        upserted += 1;
      }
      page += 1;
    }
    console.log(`contentType ${type}: 총 ${total}건 중 ${got}건 수신`);
  }
  const [{ count }] = await sql`select count(*)::int as count from night_spots`;
  console.log(`동기화 완료 — upsert ${upserted}건, night_spots 총 ${count}건`);
} finally {
  await sql.end();
}
