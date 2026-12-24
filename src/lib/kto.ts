/**
 * 한국관광공사 TourAPI 클라이언트
 *
 * KTO_API_KEY가 없으면 목(mock) 데이터를 반환한다.
 * (공공데이터포털 전환 작업으로 2026-08-02 18:00 이후 키 발급 가능 — 발급 후 실호출로 자동 전환)
 */

const BASE_URL = "https://apis.data.go.kr/B551011/KorService2";
export const SERVICE_NAME = "TourNight"; // 공모전 필수: MobileApp 파라미터에 서비스 고유명
// 대전 법정동 시도 코드. areaCode(3)는 공사 쪽에서 더는 제대로 걸러지지 않는다 (kto-live.ts 참고)
const DAEJEON_LDONG_REGN_CD = "30";

/**
 * KTO 응답 대기 상한. 없으면 공공데이터포털이 느릴 때 페이지 생성이 그만큼
 * 매달린다 (스팟 상세는 숙소 조회를 기다린다).
 * 숙소·소개문은 부가 정보라, 늦을 바엔 없는 채로 보여주는 편이 낫다.
 */
const KTO_TIMEOUT_MS = 8_000;

export interface NightSpot {
  contentId: string;
  title: string;
  /** 화면에 보여줄 주소 — 언어를 고르면 그 언어 표기로 내려온다 */
  addr: string;
  /**
   * 한글 원문 주소.
   *
   * 번역 주소로는 못 하는 일이 둘 있다. 자치구를 뽑아 쓰는 곳(방문객 통계·
   * 해시태그)이 정규식으로 한글을 찾고, 택시에서는 한글 주소를 보여줘야 통한다.
   */
  addrKo?: string;
  mapX: number; // 경도
  mapY: number; // 위도
  imageUrl: string | null;
  category: "science" | "nature" | "festival" | "city";
  /** KTO 다국어 서비스의 공식 소개문 (목록 카드 한 줄 설명용, 없으면 null) */
  overview?: string | null;
}

/** 키 발급 전 개발용 목 데이터 (대전 대표 야간 명소) */
export const MOCK_NIGHT_SPOTS: NightSpot[] = [
  {
    contentId: "mock-1",
    title: "한빛탑",
    addr: "대전광역시 유성구 대덕대로 480",
    mapX: 127.3897,
    mapY: 36.3757,
    imageUrl: "/spots/hanbit-tower.jpg", // Wikimedia Commons CC0
    category: "science",
  },
  {
    contentId: "mock-2",
    title: "엑스포다리",
    addr: "대전광역시 유성구 도룡동",
    mapX: 127.3888,
    mapY: 36.3691,
    imageUrl: "/spots/expo-bridge.jpg", // Wikimedia Commons CC0
    category: "city",
  },
  {
    contentId: "mock-3",
    title: "대전시민천문대",
    addr: "대전광역시 유성구 과학로 213-48",
    mapX: 127.3762,
    mapY: 36.3908,
    imageUrl: null,
    category: "science",
  },
  {
    contentId: "mock-4",
    title: "대청호 오백리길",
    addr: "대전광역시 대덕구 대청호수로",
    mapX: 127.4842,
    mapY: 36.4767,
    imageUrl: null,
    category: "nature",
  },
  {
    contentId: "mock-5",
    title: "식장산 전망대",
    addr: "대전광역시 동구 세천동",
    mapX: 127.4967,
    mapY: 36.3149,
    imageUrl: "/spots/sikjangsan.jpg", // 대전광역시, 공공누리 제1유형 (푸터 출처표시)
    category: "nature",
  },
  {
    contentId: "mock-6",
    title: "대전0시축제 (중앙로 일원)",
    addr: "대전광역시 중구 중앙로",
    mapX: 127.4255,
    mapY: 36.3282,
    imageUrl: null,
    category: "festival",
  },
];

export interface NearbyStay {
  contentId: string;
  title: string;
  addr: string;
  imageUrl: string;
  distM: number;
  mapX: number;
  mapY: number;
}

/** 좌표 반경 내 숙소 조회 (locationBasedList2, contentTypeId 32) — 사진 있는 곳만, 거리순 */
export async function fetchNearbyStays(
  mapX: number,
  mapY: number,
  { radius = 3000, limit = 4 }: { radius?: number; limit?: number } = {},
): Promise<NearbyStay[]> {
  const apiKey = process.env.KTO_API_KEY;
  if (!apiKey) return [];

  const params = new URLSearchParams({
    serviceKey: apiKey,
    MobileOS: "ETC",
    MobileApp: SERVICE_NAME,
    _type: "json",
    numOfRows: "20",
    pageNo: "1",
    mapX: String(mapX),
    mapY: String(mapY),
    radius: String(radius),
    contentTypeId: "32", // 숙박
  });
  const res = await fetch(`${BASE_URL}/locationBasedList2?${params}`, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(KTO_TIMEOUT_MS),
  });
  if (!res.ok) return [];

  const data = await res.json();
  const items: (KtoListItem & { dist: string })[] =
    data?.response?.body?.items?.item ?? [];

  return items
    .filter((it) => it.firstimage) // 사진 있는 곳만 (팀 방침)
    .map((it) => ({
      contentId: it.contentid,
      title: it.title,
      addr: it.addr1 || "",
      imageUrl: it.firstimage,
      distM: Math.round(Number(it.dist)),
      mapX: Number(it.mapx),
      mapY: Number(it.mapy),
    }))
    .sort((a, b) => a.distM - b.distM)
    .slice(0, limit);
}

/**
 * 주변 맛집 조회 — 숙소(fetchNearbyStays)와 같은 위치기반 목록에서
 * contentTypeId만 음식점(39)으로 바꾼 것. 야간 명소 상세에서 "이 근처에서
 * 뭘 먹지"에 답한다 (피드백 7). 실패는 빈 배열 — 부가 정보라 상세를 막지 않는다.
 */
/** 야식 후보 — 인근 음식점에 KTO 원문 영업시간을 덧붙인 것 */
export interface FoodWithHours extends NearbyStay {
  /** 원문 그대로 (형식이 제각각이라 파싱하지 않는다). 없으면 null */
  hours: string | null;
  restDay: string | null;
}

/**
 * 인근 음식점 + 영업시간.
 *
 * 목록(locationBasedList2)에는 영업시간이 없어 고른 몇 곳만 상세를
 * 추가로 묻는다. 대전 음식점이 101건뿐이고 상세는 2~3건만 부르므로
 * 호출 비용이 작다.
 *
 * 영업시간 문자열은 "11:00~21:00 (준비 시간 15:00~16:00)"처럼 제각각이다.
 * 파싱해서 "지금 여는 곳"만 남기려다 멀쩡한 가게를 빼는 것보다, 원문을
 * 그대로 보여주고 방문 전 확인을 권하는 편이 안전하다.
 */
export async function fetchNearbyFoodWithHours(
  mapX: number,
  mapY: number,
  { radius = 2000, limit = 3 }: { radius?: number; limit?: number } = {},
): Promise<FoodWithHours[]> {
  const apiKey = process.env.KTO_API_KEY;
  if (!apiKey) return [];
  const near = await fetchNearbyFood(mapX, mapY, { radius, limit }).catch(() => []);
  if (near.length === 0) return [];

  const clean = (v?: string) =>
    String(v ?? "")
      .replace(/<br[^>]*>/gi, " · ")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim() || null;

  return Promise.all(
    near.map(async (f) => {
      try {
        const p = new URLSearchParams({
          serviceKey: apiKey,
          MobileOS: "ETC",
          MobileApp: SERVICE_NAME,
          _type: "json",
          contentId: f.contentId,
          contentTypeId: "39",
        });
        const r = await fetch(`${BASE_URL}/detailIntro2?${p}`, {
          next: { revalidate: 86400 }, // 영업시간은 하루에 바뀌지 않는다
          signal: AbortSignal.timeout(KTO_TIMEOUT_MS),
        });
        if (!r.ok) return { ...f, hours: null, restDay: null };
        const d = await r.json();
        const row = (d?.response?.body?.items?.item?.[0] ?? {}) as Record<string, string>;
        return { ...f, hours: clean(row.opentimefood), restDay: clean(row.restdatefood) };
      } catch {
        // 영업시간은 부가 정보 — 못 받아도 가게는 남긴다
        return { ...f, hours: null, restDay: null };
      }
    }),
  );
}

export async function fetchNearbyFood(
  mapX: number,
  mapY: number,
  { radius = 1500, limit = 4 }: { radius?: number; limit?: number } = {},
): Promise<NearbyStay[]> {
  const apiKey = process.env.KTO_API_KEY;
  if (!apiKey) return [];

  const params = new URLSearchParams({
    serviceKey: apiKey,
    MobileOS: "ETC",
    MobileApp: SERVICE_NAME,
    _type: "json",
    numOfRows: "20",
    pageNo: "1",
    mapX: String(mapX),
    mapY: String(mapY),
    radius: String(radius),
    contentTypeId: "39", // 음식점
  });
  try {
    const res = await fetch(`${BASE_URL}/locationBasedList2?${params}`, {
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(KTO_TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const items: (KtoListItem & { dist: string })[] =
      data?.response?.body?.items?.item ?? [];
    return items
      .filter((it) => it.firstimage) // 사진 있는 곳만 (팀 방침)
      .map((it) => ({
        contentId: it.contentid,
        title: it.title,
        addr: it.addr1 || "",
        imageUrl: it.firstimage,
        distM: Math.round(Number(it.dist)),
        mapX: Number(it.mapx),
        mapY: Number(it.mapy),
      }))
      .sort((a, b) => a.distM - b.distM)
      .slice(0, limit);
  } catch {
    return [];
  }
}

/** 관광지 국문 개요 조회 (detailCommon2) — 수동 큐레이션 스팟(mock-)은 개요 없음 */
export async function fetchOverviewKo(contentId: string): Promise<string> {
  const apiKey = process.env.KTO_API_KEY;
  if (!apiKey || contentId.startsWith("mock-")) return "";

  const params = new URLSearchParams({
    serviceKey: apiKey,
    MobileOS: "ETC",
    MobileApp: SERVICE_NAME,
    _type: "json",
    contentId,
  });
  const res = await fetch(`${BASE_URL}/detailCommon2?${params}`, {
    next: { revalidate: 86400 },
    signal: AbortSignal.timeout(KTO_TIMEOUT_MS),
  });
  if (!res.ok) return "";
  const data = await res.json();
  return data?.response?.body?.items?.item?.[0]?.overview ?? "";
}

interface KtoListItem {
  contentid: string;
  title: string;
  addr1: string;
  mapx: string;
  mapy: string;
  firstimage: string;
}

/** 대전 지역 관광지 목록 조회 (지역기반 관광정보) */
export async function fetchNightSpots(): Promise<NightSpot[]> {
  const apiKey = process.env.KTO_API_KEY;
  if (!apiKey) {
    return MOCK_NIGHT_SPOTS;
  }

  const params = new URLSearchParams({
    serviceKey: apiKey,
    MobileOS: "ETC",
    MobileApp: SERVICE_NAME,
    _type: "json",
    numOfRows: "50",
    pageNo: "1",
    arrange: "A",
    lDongRegnCd: DAEJEON_LDONG_REGN_CD,
    contentTypeId: "12", // 관광지
  });

  const res = await fetch(`${BASE_URL}/areaBasedList2?${params}`, {
    next: { revalidate: 3600 },
    signal: AbortSignal.timeout(KTO_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`KTO API 오류: ${res.status}`);
  }

  const data = await res.json();
  const items: KtoListItem[] = data?.response?.body?.items?.item ?? [];

  return items.map((item) => ({
    contentId: item.contentid,
    title: item.title,
    addr: item.addr1,
    mapX: Number(item.mapx),
    mapY: Number(item.mapy),
    imageUrl: item.firstimage || null,
    category: "city" as const,
  }));
}
