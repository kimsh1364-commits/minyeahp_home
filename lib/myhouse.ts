// 마이하우스: 돈 규모와 상관없이 "행동"으로 한 단계씩 지어지는 집
// 빈 땅 → 거실 한 칸 → 방이 하나씩 늘어나서 → 완성

export type BuildRoom = "living" | "kitchen" | "master" | "bath" | "entrance" | "study" | "dress";
export type MyAction = "resist" | "save" | "side";
export type ActionType = MyAction | "order";
export type ActionEntry = { id: string; date: string; type: ActionType; memo: string };

export type MyStep = {
  id: string;
  emoji: string;
  name: string;
  room: BuildRoom | null; // 해금될 때 카메라가 갈 방 (null = 집 전체)
  dig?: true; // 그 방 땅 파기 → 기초
  wall?: number; // 그 방 벽 높이 (0~1)
  floor?: true; // 그 방 원목 마루
  items?: string[]; // 3D 아이템 id (lib/finance의 마일스톤 id)
  balcony?: true;
  final?: true;
};

export const MY_ORDER: BuildRoom[] = ["living", "kitchen", "master", "bath", "entrance", "study", "dress"];
export const ROOM_SHORT: Record<BuildRoom, string> = {
  living: "거실",
  kitchen: "주방",
  master: "안방",
  bath: "욕실",
  entrance: "현관",
  study: "취미방",
  dress: "드레스룸",
};

const s = (room: BuildRoom | null, id: string, emoji: string, name: string, extra: Partial<MyStep> = {}): MyStep => ({ id, emoji, name, room, ...extra });

export const MY_STEPS: MyStep[] = [
  // 거실 한 칸부터
  s("living", "l-dig", "⛏️", "거실 땅 파기", { dig: true }),
  s("living", "l-w1", "🧱", "벽돌 쌓기", { wall: 0.35 }),
  s("living", "l-w2", "🧱", "벽돌 더 쌓기", { wall: 0.7 }),
  s("living", "l-w3", "🏠", "거실 벽 완성", { wall: 1 }),
  s("living", "l-win", "🪟", "창문 달기", { items: ["windows", "sash"] }),
  s("living", "l-door", "🚪", "문 달기", { items: ["doors", "carpentry"] }),
  s("living", "l-floor", "🪵", "원목 마루 깔기", { floor: true, items: ["floor"] }),
  s("living", "l-paper", "🎨", "버터 크림 도배", { items: ["wallpaper"] }),
  s("living", "l-sofa", "🛋️", "그린 체크 소파", { items: ["sofa"] }),
  s("living", "l-light", "🏮", "조명", { items: ["lights", "electric"] }),
  s("living", "l-decor", "🌿", "꽃과 소품", { items: ["decor"] }),
  s("living", "l-storage", "🗄️", "장식장", { items: ["storage"] }),
  // 주방
  s("kitchen", "k-dig", "⛏️", "주방 땅 파기", { dig: true }),
  s("kitchen", "k-w1", "🧱", "주방 벽돌 쌓기", { wall: 0.5 }),
  s("kitchen", "k-w2", "🏠", "주방 벽 완성", { wall: 1 }),
  s("kitchen", "k-floor", "🪵", "주방 마루", { floor: true }),
  s("kitchen", "k-kitchen", "🍳", "버터 레트로 주방", { items: ["kitchen"] }),
  s("kitchen", "k-island", "🧺", "주방 아일랜드", { items: ["island"] }),
  s("kitchen", "k-dining", "🍽️", "식탁·의자", { items: ["dining"] }),
  s("kitchen", "k-app", "🧊", "버터 냉장고", { items: ["appliances"] }),
  // 안방
  s("master", "m-dig", "⛏️", "안방 땅 파기", { dig: true }),
  s("master", "m-w1", "🧱", "안방 벽돌 쌓기", { wall: 0.5 }),
  s("master", "m-w2", "🏠", "안방 벽 완성", { wall: 1 }),
  s("master", "m-floor", "🪵", "안방 마루", { floor: true }),
  s("master", "m-bed", "🛏️", "낮은 자작 침대", { items: ["bed"] }),
  // 욕실
  s("bath", "b-dig", "⛏️", "욕실 땅 파기", { dig: true }),
  s("bath", "b-wall", "🏠", "욕실 벽 쌓기", { wall: 1 }),
  s("bath", "b-bath", "🛁", "모자이크 욕실", { items: ["bath"] }),
  // 현관
  s("entrance", "e-dig", "⛏️", "현관 땅 파기", { dig: true }),
  s("entrance", "e-wall", "🏠", "현관 벽 쌓기", { wall: 1 }),
  s("entrance", "e-ent", "👟", "중문·신발장", { items: ["entrance"] }),
  s("entrance", "e-keys", "🔑", "우리집 열쇠", { items: ["keys"] }),
  // 취미방
  s("study", "s-dig", "⛏️", "취미방 땅 파기", { dig: true }),
  s("study", "s-wall", "🏠", "취미방 벽 쌓기", { wall: 1 }),
  s("study", "s-floor", "🪵", "취미방 마루", { floor: true }),
  s("study", "s-desk", "🪑", "반달 원목 책상", { items: ["desk"] }),
  // 드레스룸
  s("dress", "d-dig", "⛏️", "드레스룸 땅 파기", { dig: true }),
  s("dress", "d-wall", "🏠", "드레스룸 벽 쌓기", { wall: 1 }),
  s("dress", "d-floor", "🪵", "드레스룸 마루", { floor: true }),
  // 마무리
  s(null, "balcony", "🪴", "베란다 타일", { balcony: true, items: ["balcony"] }),
  s(null, "final", "✨", "마이하우스 완성", { final: true, items: ["demolition"] }),
];
export const MY_TOTAL = MY_STEPS.length;

export type RoomBuild = { dug: boolean; wall: number; floor: boolean };
export type MyState = {
  n: number;
  rooms: Record<BuildRoom, RoomBuild>;
  has: Set<string>;
  balcony: boolean;
  site: BuildRoom | null; // 지금 공사 중인 방
};

export function myState(nRaw: number): MyState {
  const n = Math.max(0, Math.min(MY_TOTAL, nRaw));
  const rooms = Object.fromEntries(MY_ORDER.map((r) => [r, { dug: false, wall: 0, floor: false }])) as Record<BuildRoom, RoomBuild>;
  const has = new Set<string>();
  let balcony = false;
  MY_STEPS.slice(0, n).forEach((st) => {
    const r = st.room ? rooms[st.room] : null;
    if (r && st.dig) r.dug = true;
    if (r && st.wall != null) r.wall = st.wall;
    if (r && st.floor) r.floor = true;
    st.items?.forEach((i) => has.add(i));
    if (st.balcony) balcony = true;
  });
  const site = MY_ORDER.find((r) => rooms[r].wall < 1) ?? null;
  return { n, rooms, has, balcony, site };
}

export const ACTION_META: Record<ActionType, { emoji: string; label: string; by: string }> = {
  resist: { emoji: "🙅", label: "배달 참기", by: "배달 참기로" },
  save: { emoji: "💰", label: "저축", by: "저축으로" },
  side: { emoji: "💸", label: "사이드 수익", by: "사이드 수익으로" },
  order: { emoji: "🛵", label: "배달 시킴", by: "" },
};

// 받침에 따라 을/를
export function eulReul(word: string) {
  const c = word.trim().charCodeAt(word.trim().length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? "을" : "를";
  return "을";
}
