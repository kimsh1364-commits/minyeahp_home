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
import { useEntries, useHabits, useSettings } from "@/lib/store";
import { cheer } from "@/components/house/Me";
import { ROOMS, type RoomId } from "@/components/house/kit";
import { MAX_POTS, MAX_WEBS } from "@/components/house/Habits";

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

type Ceremony = { key: number; m: Milestone; pct: number; short: boolean };

export default function Home() {
  const [settings, setSettings] = useSettings();
  const [entries, setEntries] = useEntries();
  const [tab, setTab] = useState<"build" | "dream">("build");
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [showroom, setShowroom] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [resist, setResist] = useState(false);
  const [celebrate, setCelebrate] = useState<{ amount: number; what: string; extra: string; line: string } | null>(null);
  const [cheerFocus, setCheerFocus] = useState(false);
  const [live, setLive] = useState<PriceResp | null>(null);
  const [habits, setHabits] = useHabits();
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

  // 해금 연출 한 번: 카메라가 그 방으로 날아가고 → 톡 생기고 → 별 팡 → 카드
  const fire = (m: Milestone, pct: number, short: boolean) => {
    const key = Date.now() + Math.random();
    setSelected(null);
    setCeremony({ key, m, pct, short });
    setBurst({ key, room: roomOf(m.id) });
    if (sound) chime();
  };

  const stopAll = () => {
    runRef.current++;
    setPlaying(false);
    setPreview(null);
    setCeremony(null);
    setFinale(false);
    setCheerFocus(false);
  };

  // 실제로 저축해서 해금된 것들을 하나씩 연출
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

  // 저축을 기록했을 때 새로 해금된 것 축하
  const addEntry = (e: Entry) => {
    setEntries([...entries, e]);
    const after = computeProgress(milestones, realSaved + e.amount).milestones.filter((m) => m.fraction >= 1);
    const unlocked = after.slice(doneCount);
    if (unlocked.length) playUnlocks(unlocked, pctOf(realSaved + e.amount));
  };

  // 마지막으로 해금된 것 다시 보기 (영상 다시 찍을 때)
  const replayLast = async () => {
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
    setTab("dream");
    setFinale(true);
    if (sound) chime(true);
    setCheerFocus(true);
    setTimeout(cheer, 500);
    await wait(5200);
    if (runRef.current !== run) return;
    stopAll();
    setTab("build");
  };

  // 배달 시켰어요 → 먼지요정 입주
  const ordered = () => {
    if (habits.webs >= MAX_WEBS) {
      setMess("🕸️ 집이 먼지요정으로 꽉 찼어요… 참았어요로 내보내 주세요");
    } else {
      setHabits({ ...habits, webs: habits.webs + 1 });
      setMess(MESS_LINES[habits.webs % MESS_LINES.length]);
    }
    setTab("build");
    setTimeout(() => setMess(null), 3200);
  };

  const sel = selected ? progress.milestones.find((m) => m.id === selected) : null;
  const next = progress.next;
  const deadlineDate = new Date(`${settings.deadline}-01`);
  const onTime = eta && eta.date <= deadlineDate;

  return (
    <main className={`app ${rec ? "rec" : ""}`}>
      <header className="top">
        <div>
          <p className="eyebrow">{rec ? "AI로 미리 짓는 내 집" : "병점 신한에스빌 1단지 · 26평"}</p>
          <h1>{finale ? "우리집 완성!" : tab === "build" ? "우리집 짓는 중" : "완성된 우리집"}</h1>
        </div>
        <div className="pct">
          <strong>{(progress.ratio * 100).toFixed(1)}%</strong>
          {!rec && (
            <span>
              {won(saved)} / {won(costs.target)}
            </span>
          )}
        </div>
      </header>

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

      <section className="stage">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === "build"} className={tab === "build" ? "on" : ""} onClick={() => setTab("build")}>
            🏗️ 짓는 중
          </button>
          <button role="tab" aria-selected={tab === "dream"} className={tab === "dream" ? "on" : ""} onClick={() => setTab("dream")}>
            🏡 완성된 모습
          </button>
        </div>
        <div className="canvas">
          {!showroom && (
            <HouseCanvas
              fraction={progress.fraction}
              nextId={playing ? null : (next?.id ?? null)}
              dream={tab === "dream"}
              focus={cheerFocus ? "me" : ceremony ? roomOf(ceremony.m.id) : null}
              onSelect={setSelected}
              pots={habits.pots}
              webs={habits.webs}
              burst={burst}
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
          {sel ? (
            <div className="chip">
              <span className="chip-emoji">{sel.emoji}</span>
              <div>
                <b>{sel.name}</b>
                <small>{rec ? sel.detail : `${sel.detail} · ${won(sel.cost)}`}</small>
              </div>
              <span className={`badge ${sel.fraction >= 1 ? "ok" : ""}`}>{sel.fraction >= 1 ? "해금" : rec ? "준비 중" : `${won(sel.end - saved)} 남음`}</span>
            </div>
          ) : (
            <p className="hint">{tab === "build" ? "파란 실루엣이 다음에 들어올 거예요 · 눌러서 확인" : "가구를 눌러 가격을 확인하세요 · 드래그로 돌려보기"}</p>
          )}
        </div>
      </section>

      {next && (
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

      <section className="card">
        <p className="label">참기 · 배달 기록</p>
        <p className="sub">
          🪴 마당 화분 <b>{habits.pots}</b>개 · 🕸️ 먼지요정 <b>{habits.webs}</b>마리
          {habits.pots > MAX_POTS && ` (화분은 ${MAX_POTS}개까지 보여요)`}
        </p>
        <p className="fine">참으면 먼지요정부터 한 마리씩 내보내고, 없으면 마당에 화분이 생겨요. 금액과는 상관없어요.</p>
      </section>

      <div className="fabs">
        <button className="fab-order" onClick={ordered} aria-label="배달 시켰어요">
          🛵
        </button>
        <button className="fab-resist" onClick={() => setResist(true)}>
          🙅 참았어요
        </button>
        <button className="fab" onClick={() => setSheet(true)}>
          + 저축하기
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
              <button onClick={() => timelapse(false)}>▶ 지금→완성</button>
              <button onClick={() => timelapse(true)}>▶ 빈 땅부터</button>
              <button onClick={replayLast}>🔁 마지막 해금</button>
              <button onClick={() => setResist(true)}>🙅 참았어요</button>
              <button onClick={ordered}>🛵 시켰어요</button>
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
          <span className="u-emoji">{ceremony.m.emoji}</span>
          <b className="u-name">{ceremony.m.name}</b>
          <small className="u-pct">우리집 {ceremony.pct.toFixed(0)}% 완성</small>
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
          <b className="u-name">우리집 완성!</b>
          <small className="u-pct">언젠가 여기서 살 거예요</small>
        </div>
      )}
      {mess && <div className="toast mess">{mess}</div>}

      {resist && (
        <ResistSheet
          onClose={() => setResist(false)}
          onDone={(amount, what) => {
            // 먼지요정이 있으면 한 마리 내보내고, 없으면 마당에 화분
            const extra = habits.webs > 0 ? "🧹 먼지요정 한 마리 내보냈어요" : "🪴 마당에 화분이 하나 늘었어요";
            setHabits(habits.webs > 0 ? { ...habits, webs: habits.webs - 1 } : { ...habits, pots: habits.pots + 1 });
            if (sound) chime();
            // 실제 저축이 아니라서 금액은 바꾸지 않고, 캐릭터만 신나게
            setTab("dream");
            setCheerFocus(true);
            window.scrollTo({ top: 0, behavior: "smooth" });
            setTimeout(cheer, 350);
            setCelebrate({ amount, what, extra, line: CHEERS[Math.floor(Math.random() * CHEERS.length)] });
            setTimeout(() => {
              setCelebrate(null);
              setCheerFocus(false);
            }, 4200);
          }}
        />
      )}
      {celebrate && (
        <div className="celebrate" onClick={() => setCelebrate(null)}>
          <div className="confetti" aria-hidden>
            {["⭐", "💛", "✨", "💚", "⭐", "💙", "✨", "💗"].map((c, i) => (
              <span key={i} style={{ left: `${8 + i * 12}%`, animationDelay: `${i * 0.08}s` }}>
                {c}
              </span>
            ))}
          </div>
          <p className="c-what">{celebrate.what} 참기 성공!</p>
          <p className="c-main">
            <b>{celebrate.amount.toLocaleString()}원</b>을 아꼈어요!
            <br />집을 조금 더 빨리 지을 수 있어요!
          </p>
          <p className="c-extra">{celebrate.extra}</p>
          {!rec && settings.monthlyNow > 0 && (
            <p className="c-sub">
              모으면 입주가 약 {Math.max(0.1, Math.round((celebrate.amount / ((settings.monthlyNow * 10000) / 30)) * 10) / 10)}일 앞당겨지는 금액 · {celebrate.line}
            </p>
          )}
        </div>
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

const MESS_LINES = [
  "🛵 배달 시켰다… 거실에 먼지요정 입주 🕸️",
  "🛵 또 시켰다… 주방에 거미줄 생김 🕷️",
  "🛵 마라탕의 대가: 먼지요정 +1",
  "🛵 오늘도 졌다… 먼지요정이 친구를 데려왔어요",
  "🛵 배달비 = 거미 월세 🕸️",
];

const CHEERS = ["나 진짜 대단해 🏡", "우리집 벽돌 하나 쌓았다 🧱", "토끼 쿠션이 박수 치는 중 🐰", "버터 냉장고가 기다려 💛", "오늘도 참은 나 칭찬해 ✨"];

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
