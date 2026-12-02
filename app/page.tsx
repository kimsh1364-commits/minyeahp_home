"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  buildMilestones,
  computeCosts,
  computeProgress,
  priceFromLive,
  projectEta,
  requiredMonthly,
  won,
  type Entry,
  type Milestone,
} from "@/lib/finance";
import { useActions, useEntries, useHabits, useSettings } from "@/lib/store";
import { act, cheer, cheerHere, type Activity } from "@/components/house/Me";
import { MY_RECTS } from "@/components/house/MyHouse";
import { ROOMS, type RoomId } from "@/components/house/kit";
import { MAX_WEBS, slotsFor } from "@/components/house/Habits";
import { ACTION_META, MY_STEPS, MY_TOTAL, ROOM_SHORT, eulReul, myState, type ActionEntry, type MyAction, type MyStep } from "@/lib/myhouse";

const Showroom = dynamic(() => import("@/components/Showroom"), { ssr: false });
const HouseCanvas = dynamic(() => import("@/components/HouseCanvas"), {
  ssr: false,
  loading: () => <div className="canvas-loading">집을 불러오는 중…</div>,
});

type AreaGroup = { area: number; pyeong: number; count: number; window: number; avg: number; deals: { date: string; amount: number; floor: number }[] };
// 신한에스빌 1차 전용면적 → 부르는 평형
const PYEONG: Record<number, string> = { 67: "26평", 85: "31평" };

type PriceResp = { ok: boolean; reason?: string; byArea?: AreaGroup[]; fetchedAt?: string; months?: string[] };

// 해금된 항목이 있는 방 (없으면 집 전체)
const roomOf = (id: string) => (Object.keys(ROOMS) as RoomId[]).find((r) => ROOMS[r].items.includes(id)) ?? null;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UNLOCK_MS = 3600; // 실제 해금 연출 길이 (시그니처: 항상 같게)
const STEP_MS = 1500; // 타임랩스 한 단계 길이

// 해금 효과음 (띠링). 화면 녹화에 같이 담김
let audio: AudioContext | null = null;
function chime(big = false) {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audio = audio ?? new AC();
    if (audio.state === "suspended") audio.resume();
    const notes = big ? [784, 988, 1175, 1568] : [880, 1319];
    notes.forEach((f, i) => {
      const t = audio!.currentTime + i * 0.09;
      const o = audio!.createOscillator();
      const g = audio!.createGain();
      o.type = "triangle";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g).connect(audio!.destination);
      o.start(t);
      o.stop(t + 0.5);
    });
  } catch {}
}

type Ceremony = { key: number; emoji: string; name: string; sub: string; short: boolean; room: RoomId | null };

// 마이하우스에서 가구·땅을 누르면 캐릭터가 하는 일
const TAP_ACT: Record<string, Activity> = {
  land: "dig",
  bricks: "bricks",
  sofa: "sofa",
  kitchen: "cook",
  island: "cook",
  dining: "cook",
  desk: "desk",
  decor: "flowers",
  lights: "flowers",
  appliances: "tv",
  bed: "tv",
};
const TAP_INFO: Record<string, [string, string]> = {
  land: ["⛏️", "땅 파는 중"],
  bricks: ["🧱", "벽돌 쌓는 중"],
};
const stepOfItem = (id: string) => MY_STEPS.find((st) => st.items?.includes(id));
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export default function Home() {
  const [settings, setSettings] = useSettings();
  const [entries, setEntries] = useEntries();
  const [tab, setTab] = useState<"build" | "my">("my");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [showroom, setShowroom] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [resist, setResist] = useState(false);
  const [cheerFocus, setCheerFocus] = useState(false);
  const [live, setLive] = useState<PriceResp | null>(null);
  const [habits, setHabits] = useHabits();
  const [actions, setActions] = useActions();
  const [myPreview, setMyPreview] = useState<number | null>(null); // 다시 보기 중
  const [orderSheet, setOrderSheet] = useState(false);
  const [sideSheet, setSideSheet] = useState(false);
  const [messRoom, setMessRoom] = useState<RoomId | null>(null);
  // 촬영 모드: 금액·주소 숨김, 3D 크게, 연출 버튼만
  const [rec, setRec] = useState(false);
  const [hideCtl, setHideCtl] = useState(false);
  const [sound, setSound] = useState(true);
  const [preview, setPreview] = useState<number | null>(null); // 타임랩스·다시 보기 중 가상의 모은 돈
  const [ceremony, setCeremony] = useState<Ceremony | null>(null);
  const [burst, setBurst] = useState<{ key: number; room: RoomId | null } | null>(null);
  const [finale, setFinale] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [mess, setMess] = useState<string | null>(null);
  const runRef = useRef(0);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("rec")) setRec(true);
  }, []);

  // 가로 화면(유튜브용)인지: 폰을 눕히거나 PC 브라우저
  const [landscape, setLandscape] = useState(false);
  const [canFull, setCanFull] = useState(false);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(orientation: landscape)");
    const on = () => setLandscape(mq.matches);
    on();
    mq.addEventListener("change", on);
    setCanFull(!!document.fullscreenEnabled);
    const fs = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", fs);
    return () => {
      mq.removeEventListener("change", on);
      document.removeEventListener("fullscreenchange", fs);
    };
  }, []);
  const toggleFull = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await document.documentElement.requestFullscreen();
      // 안드로이드 크롬은 전체화면에서 가로 고정 가능 (아이폰은 폰을 직접 눕히기)
      await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.("landscape");
    } catch {}
  };

  // 앱 열 때마다 실거래가 갱신
  useEffect(() => {
    fetch("/api/price")
      .then((r) => r.json())
      .then(setLive)
      .catch(() => setLive({ ok: false, reason: "network" }));
  }, []);

  const areaGroup = useMemo(() => {
    const groups = live?.byArea ?? [];
    if (!groups.length) return null;
    if (settings.preferredArea != null) {
      const g = groups.find((g) => g.area === settings.preferredArea);
      if (g) return g;
    }
    // 기본: 26평(전용 약 67㎡)에 가장 가까운 면적
    return [...groups].sort((a, b) => Math.abs(a.area - 67) - Math.abs(b.area - 67))[0];
  }, [live, settings.preferredArea]);

  const price = areaGroup ? priceFromLive(areaGroup.avg, settings.priceBuffer) : settings.manualPrice;
  const costs = useMemo(() => computeCosts(price, settings), [price, settings]);
  const milestones = useMemo(() => buildMilestones(costs), [costs]);
  const realSaved = settings.startSeed + entries.reduce((s, e) => s + e.amount, 0);
  const saved = preview ?? realSaved;
  const progress = useMemo(() => computeProgress(milestones, saved), [milestones, saved]);
  const eta = useMemo(() => projectEta(realSaved, costs.target, settings), [realSaved, costs.target, settings]);
  const needMonthly = useMemo(() => requiredMonthly(realSaved, costs.target, settings), [realSaved, costs.target, settings]);
  const doneCount = progress.milestones.filter((m) => m.fraction >= 1).length;

  const pctOf = (v: number) => Math.min(100, (v / costs.target) * 100);

  // 마이하우스: 참기·저축·사이드 수익 한 번 = 한 단계
  const myN = Math.min(MY_TOTAL, actions.filter((a) => a.type !== "order").length);
  const my = useMemo(() => myState(myPreview ?? myN), [myPreview, myN]);
  const myFraction = useMemo(() => Object.fromEntries([...my.has].map((id) => [id, 1])), [my]);
  const isMy = tab === "my";

  // 해금 연출 한 번: 카메라가 그 방으로 날아가고 → 톡 생기고 → 별 팡 → 카드
  const fire = (m: Milestone, pct: number, short: boolean) => {
    const key = Date.now() + Math.random();
    setSelected(null);
    setCeremony({ key, emoji: m.emoji, name: m.name, sub: `우리집 ${pct.toFixed(0)}% 완성`, short, room: roomOf(m.id) });
    setBurst({ key, room: roomOf(m.id) });
    if (sound) chime();
  };

  // 마이하우스 해금: 같은 연출 + "나"가 점프하며 좋아함
  const fireMy = (st: MyStep, by: MyAction, n: number) => {
    const key = Date.now() + Math.random();
    setSelected(null);
    setCeremony({ key, emoji: st.emoji, name: st.name, sub: `${ACTION_META[by].emoji} ${ACTION_META[by].by} 해금 · ${n}/${MY_TOTAL}`, short: false, room: st.room });
    setBurst({ key, room: st.room });
    if (sound) chime(!!st.final);
    // 그 방 한가운데(카메라 쪽)로 와서 점프
    const rc = MY_RECTS[st.room ?? "living"][0];
    const cx = (rc.x[0] + rc.x[1]) / 2 - 0.35;
    const cz = (rc.z[0] + rc.z[1]) / 2 + 0.45;
    setTimeout(() => cheerHere(cx, cz), 250);
    if (st.final) setFinale(true);
  };

  // 행동 하나 → 마이하우스 한 단계 (한 번에 하나씩만)
  const doMyAction = async (type: MyAction, memo: string, note?: string) => {
    const before = myN;
    const entry: ActionEntry = { id: crypto.randomUUID(), date: today(), type, memo };
    setActions((prev) => [...prev, entry]);
    setTab("my");
    window.scrollTo({ top: 0, behavior: "smooth" });
    const run = ++runRef.current;
    if (note) {
      setMess(note);
      setTimeout(() => setMess(null), 2600);
    }
    if (before >= MY_TOTAL) {
      setTimeout(cheer, 250);
      setToast(`${ACTION_META[type].emoji} 오늘도 해냈다! 마이하우스는 이미 완성 ✨`);
      setTimeout(() => setToast(null), 2600);
      return;
    }
    await wait(350);
    if (runRef.current !== run) return;
    fireMy(MY_STEPS[before], type, before + 1);
    await wait(MY_STEPS[before].final ? 5200 : UNLOCK_MS);
    if (runRef.current !== run) return;
    setCeremony(null);
    setFinale(false);
  };

  const stopAll = () => {
    runRef.current++;
    setPlaying(false);
    setPreview(null);
    setMyPreview(null);
    setCeremony(null);
    setFinale(false);
    setCheerFocus(false);
  };

  // 실제로 저축해서 해금된 것들을 하나씩 연출 (짓는 중 탭)
  const playUnlocks = async (list: Milestone[], pct: number) => {
    const run = ++runRef.current;
    setTab("build");
    window.scrollTo({ top: 0, behavior: "smooth" });
    for (const m of list) {
      if (runRef.current !== run) return;
      fire(m, pct, false);
      await wait(UNLOCK_MS);
    }
    if (runRef.current === run) setCeremony(null);
  };

  // 저축을 기록했을 때: 짓는 중 탭이면 돈 해금 연출 → 마이하우스 한 단계
  const addEntry = async (e: Entry, as: MyAction = "save") => {
    setEntries((prev) => [...prev, e]);
    const after = computeProgress(milestones, realSaved + e.amount).milestones.filter((m) => m.fraction >= 1);
    const unlocked = after.slice(doneCount);
    if (unlocked.length && tab === "build") await playUnlocks(unlocked, pctOf(realSaved + e.amount));
    if (e.amount > 0) await doMyAction(as, e.memo || ACTION_META[as].label, unlocked.length && tab !== "build" ? `🏗️ 짓는 중에도 ${unlocked.map((m) => m.emoji).join("")} 해금!` : undefined);
  };

  // 마이하우스 마지막 단계 다시 보기
  const replayMy = async () => {
    if (!myN) {
      setToast("아직 지은 게 없어요 · 참았어요를 눌러 보세요");
      setTimeout(() => setToast(null), 2200);
      return;
    }
    const by = ([...actions].reverse().find((a) => a.type !== "order")?.type ?? "resist") as MyAction;
    const run = ++runRef.current;
    setPlaying(true);
    setMyPreview(myN - 1);
    await wait(1100);
    if (runRef.current !== run) return;
    setMyPreview(myN);
    fireMy(MY_STEPS[myN - 1], by, myN);
    await wait(MY_STEPS[myN - 1].final ? 5200 : UNLOCK_MS);
    if (runRef.current !== run) return;
    stopAll();
    setMyPreview(null);
  };

  // 마지막으로 해금된 것 다시 보기 (영상 다시 찍을 때)
  const replayLast = async () => {
    if (isMy) return replayMy();
    const done = computeProgress(milestones, realSaved).milestones.filter((m) => m.fraction >= 1);
    const m = done[done.length - 1];
    if (!m) {
      setToast("아직 해금된 게 없어요");
      setTimeout(() => setToast(null), 2000);
      return;
    }
    const run = ++runRef.current;
    setPlaying(true);
    setTab("build");
    setPreview(m.start);
    await wait(1100);
    if (runRef.current !== run) return;
    setPreview(m.end);
    fire(m, pctOf(m.end), false);
    await wait(UNLOCK_MS);
    if (runRef.current !== run) return;
    stopAll();
  };

  // 타임랩스: 지금(또는 빈 땅)부터 완성까지 꾸며지는 과정
  const timelapse = async (fromZero: boolean) => {
    const run = ++runRef.current;
    const start = fromZero ? 0 : realSaved;
    setPlaying(true);
    setTab("build");
    setSelected(null);
    setCeremony(null);
    setPreview(start);
    window.scrollTo({ top: 0, behavior: "smooth" });
    setToast(fromZero ? "🌱 빈 땅에서 시작" : `📍 지금 우리집 · ${pctOf(start).toFixed(0)}%`);
    await wait(1800);
    setToast(null);
    const todo = computeProgress(milestones, start).milestones.filter((m) => m.fraction < 1);
    for (const m of todo) {
      if (runRef.current !== run) return;
      setPreview(m.end);
      fire(m, pctOf(m.end), true);
      await wait(STEP_MS);
    }
    if (runRef.current !== run) return;
    setCeremony(null);
    setFinale(true);
    if (sound) chime(true);
    setCheerFocus(true);
    setTimeout(cheer, 500);
    await wait(5200);
    if (runRef.current !== run) return;
    stopAll();
    setTab("build");
  };

  // 배달 시켰어요 → "오늘 마라탕을 시켜서 거실에 거미가 입주했습니다."
  const ordered = (item: string) => {
    const what = item.trim() || "배달";
    setActions((prev) => [...prev, { id: crypto.randomUUID(), date: today(), type: "order", memo: what }]);
    setTab("my");
    window.scrollTo({ top: 0, behavior: "smooth" });
    let line: string;
    let room: RoomId | null = null;
    if (habits.webs >= MAX_WEBS) {
      line = `오늘 ${what}${eulReul(what)} 또 시켰어요… 집이 거미로 꽉 찼습니다 🕸️`;
    } else {
      const real = myState(myN);
      const slot = slotsFor(habits.webs + 1, (r) => real.rooms[r].wall >= 1)[habits.webs];
      room = slot ? slot.room : null;
      line = slot
        ? `오늘 ${what}${eulReul(what)} 시켜서 ${ROOM_SHORT[slot.room]}에 거미가 입주했습니다 🕸️`
        : `오늘 ${what}${eulReul(what)} 시켜서 공사장에 먼지요정이 입주했습니다 🕸️`;
      setHabits({ ...habits, webs: habits.webs + 1 });
    }
    setMess(line);
    setMessRoom(room);
    setTimeout(() => {
      setMess(null);
      setMessRoom(null);
    }, 3800);
  };

  // 참았어요 → 먼지요정 한 마리 내보내고 + 마이하우스 한 단계
  const resisted = (what: string) => {
    const note = habits.webs > 0 ? "🧹 먼지요정 한 마리 내보냈어요" : undefined;
    if (habits.webs > 0) setHabits({ ...habits, webs: habits.webs - 1 });
    doMyAction("resist", `${what} 참기`, note);
  };

  const onPick = (id: string | null) => {
    setSelected(id);
    if (id && isMy && TAP_ACT[id]) act(TAP_ACT[id]);
  };

  const sel = selected && !isMy ? progress.milestones.find((m) => m.id === selected) : null;
  const mySel = selected && isMy ? (TAP_INFO[selected] ? { emoji: TAP_INFO[selected][0], name: TAP_INFO[selected][1] } : stepOfItem(selected) ?? null) : null;
  const myRatio = my.n / MY_TOTAL;
  const livingDone = MY_STEPS.findIndex((st) => st.id === "l-storage") + 1;
  const next = progress.next;
  const deadlineDate = new Date(`${settings.deadline}-01`);
  const onTime = eta && eta.date <= deadlineDate;

  return (
    <main className={`app ${rec ? "rec" : ""}`}>
      <header className="top">
        <div>
          <p className="eyebrow">{rec ? "AI로 미리 짓는 내 집" : isMy ? "행동으로 짓는 우리집" : "병점 신한에스빌 1단지 · 26평"}</p>
          <h1>{isMy ? (my.n >= MY_TOTAL ? "마이하우스 완성!" : "마이하우스") : finale ? "우리집 완성!" : "우리집 짓는 중"}</h1>
        </div>
        <div className="pct">
          <strong>{((isMy ? myRatio : progress.ratio) * 100).toFixed(isMy ? 0 : 1)}%</strong>
          {isMy ? (
            <span>
              {my.n} / {MY_TOTAL} 단계
            </span>
          ) : (
            !rec && (
              <span>
                {won(saved)} / {won(costs.target)}
              </span>
            )
          )}
        </div>
      </header>

      {isMy ? (
        <>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${myRatio * 100}%` }} />
            <span className="bar-mark" style={{ left: `${(livingDone / MY_TOTAL) * 100}%` }} title="거실 완성" />
          </div>
          <div className="bar-legend">
            <span>🌱 빈 땅</span>
            <span style={{ left: `${(livingDone / MY_TOTAL) * 100}%` }}>🛋️ 거실</span>
            <span>✨ 완성</span>
          </div>
        </>
      ) : (
        <>
          <div className="bar">
            <div className="bar-fill" style={{ width: `${progress.ratio * 100}%` }} />
            {progress.milestones
              .filter((m) => m.id === "keys" || m.id === "foundation")
              .map((m) => (
                <span key={m.id} className="bar-mark" style={{ left: `${(m.end / costs.target) * 100}%` }} title={m.name} />
              ))}
          </div>
          <div className="bar-legend">
            <span>계약금</span>
            <span style={{ left: `${(progress.milestones.find((m) => m.id === "keys")!.end / costs.target) * 100}%` }}>🔑 입주</span>
            <span>✨ 완성</span>
          </div>
        </>
      )}

      <section className="stage">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "build"} className={tab === "build" ? "on" : ""} onClick={() => (stopAll(), setSelected(null), setTab("build"))}>
            🏗️ 짓는 중
          </button>
          <button role="tab" aria-selected={isMy} className={isMy ? "on" : ""} onClick={() => (stopAll(), setSelected(null), setTab("my"))}>
            🏡 마이하우스
          </button>
        </div>
        <div className="canvas">
          {!showroom && (
            <HouseCanvas
              fraction={isMy ? myFraction : progress.fraction}
              nextId={isMy || playing ? null : (next?.id ?? null)}
              dream={!isMy && finale}
              focus={cheerFocus ? "me" : ceremony ? ceremony.room : messRoom}
              onSelect={onPick}
              webs={habits.webs}
              burst={burst}
              my={isMy ? my : null}
              showMe={isMy || finale}
              fit={rec && landscape ? 0.86 : 1}
            />
          )}
        </div>
        {!rec && (
          <>
            <button className="enter-rec" onClick={() => (setRec(true), setHideCtl(false), window.scrollTo({ top: 0 }))}>
              🎬 촬영 모드
            </button>
            <button className="enter-showroom" onClick={() => setShowroom(true)}>
              🛋️ 쇼룸 입장 · 방마다 보기
            </button>
          </>
        )}
        <div className="stage-foot">
          {mySel ? (
            <div className="chip">
              <span className="chip-emoji">{mySel.emoji}</span>
              <div>
                <b>{mySel.name}</b>
                <small>{TAP_ACT[selected!] ? "내가 그 일을 하러 가요" : "마이하우스에 지어진 것"}</small>
              </div>
            </div>
          ) : sel ? (
            <div className="chip">
              <span className="chip-emoji">{sel.emoji}</span>
              <div>
                <b>{sel.name}</b>
                <small>{rec ? sel.detail : `${sel.detail} · ${won(sel.cost)}`}</small>
              </div>
              <span className={`badge ${sel.fraction >= 1 ? "ok" : ""}`}>{sel.fraction >= 1 ? "해금" : rec ? "준비 중" : `${won(sel.end - saved)} 남음`}</span>
            </div>
          ) : (
            <p className="hint">{isMy ? "땅·벽돌·가구를 누르면 내가 그 일을 해요 · 드래그로 돌려보기" : "파란 실루엣이 다음에 들어올 거예요 · 눌러서 확인"}</p>
          )}
        </div>
      </section>

      {next && !isMy && (
        <section className="card next">
          <p className="label">다음 해금</p>
          <div className="next-row">
            <span className="big-emoji">{next.emoji}</span>
            <div className="grow">
              <b>{next.name}</b>
              <small>{next.detail}</small>
              <div className="mini-bar">
                <div style={{ width: `${next.fraction * 100}%` }} />
              </div>
            </div>
            {!rec && (
              <div className="right">
                <strong>{won(next.end - saved)}</strong>
                <small>남음</small>
              </div>
            )}
          </div>
        </section>
      )}

      {rec ? null : (
        <>

      {isMy && <MyCard actions={actions} n={my.n} webs={habits.webs} />}

      {!isMy && (
        <>
      <section className="card">
        <p className="label">언제 입주할 수 있을까</p>
        <p className="eta">
          {eta ? (
            <>
              지금 속도면 <b>{eta.date.getFullYear()}년 {eta.date.getMonth() + 1}월</b> 완성
              <span className={`badge ${onTime ? "ok" : "warn"}`}>{onTime ? "목표 안!" : `목표 ${settings.deadline.replace("-", ".")}`}</span>
            </>
          ) : (
            "지금 설정으로는 50년 안에 도달하지 못해요"
          )}
        </p>
        <p className="sub">
          {settings.deadline.replace("-", "년 ")}월까지 완성하려면 월 <b>{won(needMonthly)}</b> 필요 (연 {(settings.annualReturn * 100).toFixed(1)}% 운용 가정)
        </p>
        <div className="sliders">
          <Slider label="지금 월 저축" value={settings.monthlyNow} min={0} max={1000} step={10} unit="만" onChange={(v) => setSettings({ ...settings, monthlyNow: v })} />
          <Slider label="2027년부터 월 저축" value={settings.monthly2027} min={0} max={1000} step={10} unit="만" onChange={(v) => setSettings({ ...settings, monthly2027: v })} />
          <Slider label="연 수익률" value={Math.round(settings.annualReturn * 1000) / 10} min={0} max={12} step={0.5} unit="%" onChange={(v) => setSettings({ ...settings, annualReturn: v / 100 })} />
        </div>
      </section>

      <section className="card">
        <p className="label">목표 금액은 이렇게 계산했어요</p>
        <div className="price-src">
          {areaGroup ? (
            <>
              <span className="badge ok">실거래가 연동</span>
              <small>
                최근 {areaGroup.window}개월 {PYEONG[areaGroup.area] ?? `전용 ${areaGroup.area}㎡`} 평균 {won(areaGroup.avg)} ({areaGroup.count}건) + 여유 {Math.round(settings.priceBuffer * 100)}%
              </small>
            </>
          ) : (
            <>
              <span className="badge warn">직접 입력값</span>
              <small>
                {live == null
                  ? "실거래가 불러오는 중…"
                  : live.reason === "no-key"
                    ? "실거래가 API 키가 없어 직접 입력한 집값을 써요"
                    : live.ok
                      ? "최근 6개월 거래가 없어 직접 입력한 집값을 써요"
                      : "실거래가를 불러오지 못해 직접 입력한 집값을 써요"}
              </small>
            </>
          )}
        </div>
        {live?.byArea && live.byArea.length > 1 && (
          <div className="areas">
            {live.byArea.map((g) => (
              <button key={g.area} className={areaGroup?.area === g.area ? "on" : ""} onClick={() => setSettings({ ...settings, preferredArea: g.area })}>
                {PYEONG[g.area] ?? `전용 ${g.area}㎡`} · {won(g.avg)}
              </button>
            ))}
          </div>
        )}
        <dl className="calc">
          <Row k="집값 (계산용)" v={won(costs.price)} strong />
          <Row k="− 디딤돌 대출" v={won(costs.loan)} />
          <Row k="= 자기부담금" v={won(costs.equity)} />
          <Row k={`+ 취득세${settings.firstHomeTaxRelief ? " (생애최초 감면)" : ""}`} v={won(costs.acquisitionTax)} />
          <Row k="+ 중개보수" v={won(costs.brokerage)} />
          <Row k="+ 법무사·이사 등" v={won(costs.misc)} />
          <Row k="+ 인테리어·가구" v={won(costs.interior)} />
          <Row k="모아야 할 현금" v={won(costs.target)} strong />
        </dl>
      </section>

      <section className="card">
        <p className="label">짓는 순서</p>
        <ol className="timeline">
          {progress.milestones.map((m) => (
            <li key={m.id} className={m.fraction >= 1 ? "done" : m.id === next?.id ? "now" : ""} onClick={() => setSelected(m.id)}>
              <span className="t-emoji">{m.fraction >= 1 ? "✅" : m.emoji}</span>
              <span className="t-name">{m.name}</span>
              <span className="t-cost">{won(m.cost)}</span>
              {m.id === next?.id && (
                <span className="t-bar">
                  <span style={{ width: `${m.fraction * 100}%` }} />
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>

      <section className="card">
        <p className="label">저축 기록</p>
        <ul className="history">
          {[...entries].reverse().map((e) => (
            <li key={e.id}>
              <span className="h-date">{e.date.slice(2).replace(/-/g, ".")}</span>
              <span className="h-memo">{e.memo || (e.amount >= 0 ? "저축" : "조정")}</span>
              <span className={`h-amt ${e.amount < 0 ? "neg" : ""}`}>
                {e.amount >= 0 ? "+" : ""}
                {won(e.amount)}
              </span>
              <button aria-label="삭제" onClick={() => confirm("이 기록을 지울까요?") && setEntries(entries.filter((x) => x.id !== e.id))}>
                ×
              </button>
            </li>
          ))}
          <li className="seed">
            <span className="h-date">{settings.startDate.slice(2).replace(/-/g, ".")}</span>
            <span className="h-memo">시작 시드</span>
            <span className="h-amt">{won(settings.startSeed)}</span>
            <span />
          </li>
        </ul>
      </section>

      <SettingsCard settings={settings} setSettings={setSettings} />
        </>
      )}

      <div className="fabs">
        <button className="fab-order" onClick={() => setOrderSheet(true)} aria-label="배달 시켰어요">
          🛵
        </button>
        <button className="fab-order" onClick={() => setSideSheet(true)} aria-label="사이드 수익">
          💸
        </button>
        <button className="fab-resist" onClick={() => setResist(true)}>
          🙅 참았어요
        </button>
        <button className="fab" onClick={() => setSheet(true)}>
          + 저축
        </button>
      </div>
        </>
      )}

      {rec && !hideCtl && (
        <div className="rec-bar">
          {playing ? (
            <button className="on" onClick={() => (stopAll(), setTab("build"))}>
              ■ 멈추기
            </button>
          ) : (
            <>
              {isMy ? (
                <>
                  <button onClick={() => setResist(true)}>🙅 참았어요</button>
                  <button onClick={() => setSheet(true)}>💰 저축했어요</button>
                  <button onClick={() => setSideSheet(true)}>💸 사이드 수익</button>
                  <button onClick={() => setOrderSheet(true)}>🛵 시켰어요</button>
                  <button onClick={replayLast}>🔁 마지막 해금</button>
                </>
              ) : (
                <>
                  <button onClick={() => timelapse(false)}>▶ 지금→완성</button>
                  <button onClick={() => timelapse(true)}>▶ 빈 땅부터</button>
                  <button onClick={replayLast}>🔁 마지막 해금</button>
                  <button onClick={() => setSheet(true)}>💰 저축했어요</button>
                </>
              )}
              <button onClick={() => setSound(!sound)}>{sound ? "🔔" : "🔕"}</button>
              {canFull && <button onClick={toggleFull}>{isFull ? "↙ 전체화면 끄기" : "⛶ 가로 전체화면"}</button>}
              <button onClick={() => setHideCtl(true)}>🙈 숨기기</button>
              <button onClick={() => (stopAll(), setRec(false))}>✕ 나가기</button>
            </>
          )}
        </div>
      )}
      {rec && hideCtl && <button className="rec-peek" aria-label="버튼 다시 보기" onClick={() => setHideCtl(false)} />}

      {ceremony && (
        <div key={ceremony.key} className={`unlock ${ceremony.short ? "short" : ""}`}>
          <span className="u-stamp">UNLOCK!</span>
          <span className="u-emoji">{ceremony.emoji}</span>
          <b className="u-name">{ceremony.name}</b>
          <small className="u-pct">{ceremony.sub}</small>
        </div>
      )}
      {finale && (
        <div className="unlock finale">
          <div className="confetti" aria-hidden>
            {["⭐", "💛", "✨", "💚", "⭐", "💙", "✨", "💗"].map((c, i) => (
              <span key={i} style={{ left: `${8 + i * 12}%`, animationDelay: `${i * 0.12}s` }}>
                {c}
              </span>
            ))}
          </div>
          <span className="u-emoji">🏡</span>
          <b className="u-name">{isMy ? "마이하우스 완성!" : "우리집 완성!"}</b>
          <small className="u-pct">{isMy ? "참고 모으고 벌어서 다 지었어요" : "언젠가 여기서 살 거예요"}</small>
        </div>
      )}
      {mess && <div className="toast mess">{mess}</div>}

      {resist && <ResistSheet onClose={() => setResist(false)} onDone={(_, what) => resisted(what)} />}
      {orderSheet && <OrderSheet onClose={() => setOrderSheet(false)} onDone={ordered} />}
      {sideSheet && (
        <SideSheet
          onClose={() => setSideSheet(false)}
          onDone={(memo, amount) => {
            const m = memo || "사이드 수익";
            if (amount > 0) addEntry({ id: crypto.randomUUID(), date: today(), amount, memo: `💸 ${m}` }, "side");
            else doMyAction("side", m);
          }}
        />
      )}

      {sheet && <AddSheet onClose={() => setSheet(false)} onAdd={addEntry} />}
      {toast && <div className="toast">{toast}</div>}
      {showroom && <Showroom progress={progress} saved={saved} onClose={() => setShowroom(false)} />}
    </main>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={strong ? "strong" : ""}>
      <dt>{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}

function Slider({ label, value, min, max, step, unit, onChange }: { label: string; value: number; min: number; max: number; step: number; unit: string; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>
        {label} <b>{unit === "만" ? won(value) : `${value}${unit}`}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function AddSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (e: Entry) => void }) {
  const [amount, setAmount] = useState("");
  const [memo, setMemo] = useState("");
  const [minus, setMinus] = useState(false);
  const today = new Date();
  const [date, setDate] = useState(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`);
  const n = Number(amount);
  const quick = [{ label: "월급날 저축", v: 100 }];
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!n) return;
          onAdd({ id: crypto.randomUUID(), date, amount: minus ? -n : n, memo });
          onClose();
        }}
      >
        <h2>{minus ? "자산 조정 (−)" : "얼마 모았어요?"}</h2>
        <div className="quick">
          {quick.map((q) => (
            <button type="button" key={q.label} onClick={() => (setAmount(String(q.v)), setMemo(q.label), setMinus(false))}>
              {q.label} {won(q.v) === "0만" ? `${q.v * 10000}원` : won(q.v)}
            </button>
          ))}
        </div>
        <label>
          금액 (만원)
          <input inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="100" />
        </label>
        <label>
          메모
          <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="11월 월급" />
        </label>
        <label>
          날짜
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={minus} onChange={(e) => setMinus(e.target.checked)} />
          투자 손실·지출 등으로 줄어든 금액이에요
        </label>
        <button className="primary" disabled={!n}>
          {minus ? "기록하기" : "집에 보태기 🧱"}
        </button>
      </form>
    </div>
  );
}

function SettingsCard({ settings, setSettings }: { settings: ReturnType<typeof useSettings>[0]; setSettings: ReturnType<typeof useSettings>[1] }) {
  const num = (k: keyof typeof settings) => ({
    value: String(settings[k] ?? ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setSettings({ ...settings, [k]: Number(e.target.value.replace(/[^0-9.]/g, "")) || 0 }),
    inputMode: "decimal" as const,
  });
  return (
    <details className="card settings">
      <summary>기본값 바꾸기</summary>
      <label>
        시작 시드 (만원)
        <input {...num("startSeed")} />
      </label>
      <label>
        디딤돌 대출 가정 (만원)
        <input {...num("loan")} />
      </label>
      <label>
        실거래가 없을 때 집값 (만원)
        <input {...num("manualPrice")} />
      </label>
      <label>
        실거래 평균에 얹는 여유 (%)
        <input value={String(Math.round(settings.priceBuffer * 100))} inputMode="decimal" onChange={(e) => setSettings({ ...settings, priceBuffer: (Number(e.target.value) || 0) / 100 })} />
      </label>
      <label>
        목표 시점
        <input type="month" value={settings.deadline} onChange={(e) => setSettings({ ...settings, deadline: e.target.value })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={settings.firstHomeTaxRelief} onChange={(e) => setSettings({ ...settings, firstHomeTaxRelief: e.target.checked })} />
        생애최초 취득세 감면 (최대 200만) 적용
      </label>
      <p className="fine">기록은 이 브라우저에만 저장돼요. 디딤돌 한도·LTV와 취득세 감면은 매수 시점 기준으로 다시 확인하세요.</p>
    </details>
  );
}

const RESIST_OPTIONS = [
  { what: "배달", emoji: "🛵", v: 20000 },
  { what: "쇼핑", emoji: "🛍️", v: 30000 },
  { what: "커피", emoji: "☕", v: 5000 },
  { what: "간식", emoji: "🍩", v: 4000 },
  { what: "택시", emoji: "🚕", v: 12000 },
];

function ResistSheet({ onClose, onDone }: { onClose: () => void; onDone: (amount: number, what: string) => void }) {
  const [what, setWhat] = useState("배달");
  const [amount, setAmount] = useState("20000");
  const n = Number(amount);
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (!n) return;
          onDone(n, what);
          onClose();
        }}
      >
        <h2>뭘 참았어요? 🙅</h2>
        <div className="quick">
          {RESIST_OPTIONS.map((o) => (
            <button type="button" key={o.what} className={what === o.what ? "on" : ""} onClick={() => (setWhat(o.what), setAmount(String(o.v)))}>
              {o.emoji} {o.what}
            </button>
          ))}
        </div>
        <label>
          아낀 금액 (원)
          <input inputMode="numeric" value={amount ? Number(amount).toLocaleString() : ""} onChange={(e) => setAmount(e.target.value.replace(/[^0-9]/g, ""))} placeholder="20,000" />
        </label>
        <p className="fine">실제 저축 금액에는 더해지지 않아요. 참은 나를 칭찬하는 버튼이에요.</p>
        <button className="primary" disabled={!n}>
          참았다! 🎉
        </button>
      </form>
    </div>
  );
}

// 마이하우스 카드: 행동 횟수 + 지금까지 지은 것 (다음 해금은 안 보여 줌)
function MyCard({ actions, n, webs }: { actions: ActionEntry[]; n: number; webs: number }) {
  const count = (t: ActionEntry["type"]) => actions.filter((a) => a.type === t).length;
  const built = actions.filter((a) => a.type !== "order").slice(0, MY_TOTAL);
  return (
    <section className="card">
      <p className="label">마이하우스 · 행동으로 짓는 집</p>
      <div className="my-counts">
        <span>🙅 참기 <b>{count("resist")}</b></span>
        <span>💰 저축 <b>{count("save")}</b></span>
        <span>💸 사이드 <b>{count("side")}</b></span>
        <span>🛵 배달 <b>{count("order")}</b></span>
      </div>
      <p className="fine">참기·저축·사이드 수익 한 번에 한 단계씩 지어져요. 금액과는 상관없어요. 배달을 시키면 집에 거미가 입주하고, 참으면 한 마리씩 나가요. (지금 🕸️ {webs}마리)</p>
      {n > 0 ? (
        <ol className="timeline my-built">
          {built
            .map((a, i) => ({ a, st: MY_STEPS[i] }))
            .reverse()
            .map(({ a, st }) => (
              <li key={a.id} className="done">
                <span className="t-emoji">{st.emoji}</span>
                <span className="t-name">{st.name}</span>
                <span className="t-cost">
                  {ACTION_META[a.type].emoji} {a.date.slice(5).replace("-", ".")}
                </span>
              </li>
            ))}
        </ol>
      ) : (
        <p className="sub">아직 빈 땅이에요. 배달을 한 번 참으면 땅 파기부터 시작해요 ⛏️</p>
      )}
    </section>
  );
}

const ORDER_QUICK = ["마라탕", "떡볶이", "치킨", "커피", "피자", "엽떡"];

function OrderSheet({ onClose, onDone }: { onClose: () => void; onDone: (item: string) => void }) {
  const [item, setItem] = useState("");
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onDone(item);
          onClose();
        }}
      >
        <h2>뭘 시켰어요? 🛵</h2>
        <div className="quick">
          {ORDER_QUICK.map((q) => (
            <button type="button" key={q} className={item === q ? "on" : ""} onClick={() => setItem(q)}>
              {q}
            </button>
          ))}
        </div>
        <label>
          시킨 것
          <input autoFocus value={item} onChange={(e) => setItem(e.target.value)} placeholder="마라탕" />
        </label>
        <p className="fine">
          &quot;오늘 {item.trim() || "마라탕"}
          {eulReul(item.trim() || "마라탕")} 시켜서 거실에 거미가 입주했습니다&quot; 처럼 기록돼요.
        </p>
        <button className="primary">시켰다… 🕸️</button>
      </form>
    </div>
  );
}

function SideSheet({ onClose, onDone }: { onClose: () => void; onDone: (memo: string, amount: number) => void }) {
  const [memo, setMemo] = useState("");
  const [amount, setAmount] = useState("");
  const [toHouse, setToHouse] = useState(true);
  const n = Number(amount) || 0;
  return (
    <div className="sheet-bg" onClick={onClose}>
      <form
        className="sheet"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onDone(memo.trim(), toHouse ? n : 0);
          onClose();
        }}
      >
        <h2>사이드 수익 생겼어요! 💸</h2>
        <div className="quick">
          {["릴스 협찬", "템플릿 판매", "웹앱 수익", "원고료"].map((q) => (
            <button type="button" key={q} className={memo === q ? "on" : ""} onClick={() => setMemo(q)}>
              {q}
            </button>
          ))}
        </div>
        <label>
          어디서 벌었어요?
          <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="템플릿 판매" />
        </label>
        <label>
          금액 (만원, 선택)
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="비워 둬도 돼요" />
        </label>
        {n > 0 && (
          <label className="check">
            <input type="checkbox" checked={toHouse} onChange={(e) => setToHouse(e.target.checked)} />
            짓는 중(저축)에도 더하기
          </label>
        )}
        <p className="fine">마이하우스는 금액과 상관없이 한 단계 지어져요.</p>
        <button className="primary">벌었다! 💸</button>
      </form>
    </div>
  );
}
