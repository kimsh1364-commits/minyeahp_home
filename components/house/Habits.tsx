"use client";

import { useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Ball, C, CENTER, Cyl, Flowers, ROOMS, Star, type RoomId } from "./kit";
import type { BuildRoom } from "@/lib/myhouse";
import { cobweb } from "./textures";

type V3 = [number, number, number];

// 새로 생기면 톡 튀어나옴
function Grow({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const ref = useRef<THREE.Group>(null);
  const t = useRef(-delay);
  useFrame((_, dt) => {
    if (!ref.current || t.current >= 1) return;
    t.current = Math.min(1, t.current + dt * 2.4);
    const x = Math.max(0, t.current);
    const s = x === 0 ? 0.001 : 1 + 0.25 * Math.sin(x * Math.PI) * (1 - x) - (1 - x) * (1 - x);
    ref.current.scale.setScalar(Math.max(0.001, s));
  });
  return (
    <group ref={ref} scale={0.001}>
      {children}
    </group>
  );
}

/* ───── 참았어요 → 마당 화분 ───── */

const POT_KINDS = ["gerbera", "daisy", "tulip", "ball"] as const;
const POT_COLORS = [
  [C.pink, C.butter, C.pink],
  [C.white, C.white, C.butter],
  [C.lavender, C.pink, C.lavender],
  [C.sky, C.butter, C.sky],
  [C.peach, C.pink, C.butter],
];
// 카메라 쪽(남서) 둥근 받침 가장자리에 가운데부터 좌우로 번갈아
const FACE = Math.atan2(15, -11);
export const MAX_POTS = 36;
function potSpot(i: number): V3 {
  const row = i < 18 ? 0 : 1;
  const k = row === 0 ? i : i - 18;
  const step = (k + 1) >> 1;
  const sign = k % 2 ? 1 : -1;
  const a = FACE + sign * step * (row === 0 ? 0.13 : 0.12) + (row === 1 ? 0.06 : 0);
  const r = row === 0 ? 7.5 : 8.6;
  return [CENTER[0] + Math.cos(a) * r, -0.3, CENTER[2] + Math.sin(a) * r];
}

export function Pots({ count }: { count: number }) {
  const n = Math.min(MAX_POTS, count);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => (
        <group key={i} position={potSpot(i)}>
          <Grow>
            <Flowers p={[0, 0, 0]} s={1.7} vase="pot" kind={POT_KINDS[i % POT_KINDS.length]} colors={POT_COLORS[i % POT_COLORS.length]} />
          </Grow>
        </group>
      ))}
    </group>
  );
}

/* ───── 시켰어요 → 먼지요정 + 거미줄 ───── */

// 먼지요정·거미줄 자리 (방마다). 다 지어진 방에만 순서대로 입주
type Slot = { room: BuildRoom; dust: V3; web: { p: V3; rotY: number } };
export const SLOTS: Slot[] = [
  { room: "living", dust: [6.6, 0.12, 6.6], web: { p: [7.64, 1.75, 7.0], rotY: -Math.PI / 2 } },
  { room: "kitchen", dust: [4.1, 0.12, 3.2], web: { p: [5.22, 1.95, 1.62], rotY: -Math.PI / 4 } },
  { room: "master", dust: [1.4, 0.12, 7.4], web: { p: [1.4, 1.75, 6.06], rotY: 0 } },
  { room: "living", dust: [4.6, 0.12, 8.4], web: { p: [7.64, 1.75, 8.6], rotY: -Math.PI / 2 } },
  { room: "study", dust: [6.7, 0.12, 2.6], web: { p: [7.5, 1.95, 1.62], rotY: -Math.PI / 4 } },
  { room: "dress", dust: [1.2, 0.12, 2.6], web: { p: [2.42, 1.95, 1.62], rotY: -Math.PI / 4 } },
  { room: "kitchen", dust: [3.4, 0.12, 4.8], web: { p: [5.36, 1.75, 2.9], rotY: -Math.PI / 2 } },
  { room: "bath", dust: [1.4, 0.12, 5.0], web: { p: [2.42, 1.95, 4.62], rotY: -Math.PI / 4 } },
  { room: "entrance", dust: [7.0, 0.12, 4.6], web: { p: [7.5, 1.95, 4.22], rotY: -Math.PI / 4 } },
  { room: "living", dust: [6.9, 0.12, 8.3], web: { p: [3.66, 1.75, 7.6], rotY: Math.PI / 2 } },
];
export const MAX_WEBS = SLOTS.length;
// n번째 먼지요정이 들어갈 자리 (ready = 다 지어진 방인지)
export function slotsFor(n: number, ready: (r: BuildRoom) => boolean) {
  return SLOTS.filter((s) => ready(s.room)).slice(0, n);
}

type Bounds = { x: [number, number]; z: [number, number] };

// 먼지요정: 자기 방 안을 랜덤으로 통통 돌아다님 (잠깐 쉬었다가 다른 곳으로)
function DustSprite({ p, i, area }: { p: V3; i: number; area: Bounds }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const st = useRef({ x: p[0], z: p[2], tx: p[0], tz: p[2], rest: 0.5 + (i % 3) * 0.7 });
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const s = st.current;
    const t = clock.elapsedTime * 2 + i * 1.7;
    const dx = s.tx - s.x;
    const dz = s.tz - s.z;
    const d = Math.hypot(dx, dz);
    let moving = false;
    if (s.rest > 0) {
      s.rest -= dt;
    } else if (d < 0.05) {
      // 도착: 잠깐 쉬고 다음 목적지
      s.rest = 0.8 + Math.random() * 2.2;
      s.tx = area.x[0] + Math.random() * (area.x[1] - area.x[0]);
      s.tz = area.z[0] + Math.random() * (area.z[1] - area.z[0]);
    } else {
      const step = Math.min(d, 0.45 * dt);
      s.x += (dx / d) * step;
      s.z += (dz / d) * step;
      moving = true;
    }
    if (root.current) root.current.position.set(s.x, p[1], s.z);
    if (body.current) {
      body.current.position.y = Math.abs(Math.sin(t * (moving ? 2.2 : 1))) * (moving ? 0.1 : 0.05);
      body.current.rotation.z = moving ? Math.sin(t * 2.2) * 0.15 : Math.sin(t * 0.5) * 0.05;
    }
  });
  const fluff = useMemo(
    () => Array.from({ length: 7 }, (_, k) => {
      const a = (k / 7) * Math.PI * 2;
      return [Math.cos(a) * 0.11, 0.1 + (k % 2) * 0.04, Math.sin(a) * 0.11] as V3;
    }),
    [],
  );
  return (
    <group ref={root} position={p}>
      <group scale={1.6}>
        <group ref={body}>
          <Ball p={[0, 0.12, 0]} r={0.15} c="#9d978e" rough={1} />
          {fluff.map((f, k) => (
            <Ball key={k} p={f} r={0.07} c="#aaa39a" rough={1} />
          ))}
          {/* 눈: 카메라 쪽(남서)을 봄 */}
          <group rotation={[0, Math.atan2(-11, 15), 0]}>
            <Ball p={[-0.05, 0.16, 0.13]} r={0.035} c="#ffffff" />
            <Ball p={[0.05, 0.16, 0.13]} r={0.035} c="#ffffff" />
            <Ball p={[-0.05, 0.16, 0.16]} r={0.016} c={C.black} />
            <Ball p={[0.05, 0.16, 0.16]} r={0.016} c={C.black} />
          </group>
        </group>
      </group>
    </group>
  );
}

// 방마다 가구가 없는 바닥 (침대·소파·아일랜드 밑에 숨지 않게)
const OPEN_FLOOR: Record<string, Bounds> = {
  living: { x: [4.4, 6.5], z: [6.0, 8.0] },
  kitchen: { x: [3.0, 4.6], z: [3.75, 4.4] },
  master: { x: [0.5, 3.3], z: [8.35, 9.0] },
  study: { x: [5.7, 7.2], z: [2.65, 3.7] },
  dress: { x: [0.5, 2.3], z: [2.2, 3.25] },
  bath: { x: [1.0, 2.4], z: [5.15, 5.75] },
  entrance: { x: [6.5, 7.5], z: [4.45, 5.0] },
};
function roomArea(room: string): Bounds {
  if (OPEN_FLOOR[room]) return OPEN_FLOOR[room];
  const r = ROOMS[room as RoomId];
  const m = 0.45;
  return { x: [r.x[0] + m, r.x[1] - m], z: [r.z[0] + m, r.z[1] - m] };
}
// 처음 자리도 그 바닥 안으로
function inArea(p: V3, a: Bounds): V3 {
  const c = (v: number, [lo, hi]: [number, number]) => Math.min(hi, Math.max(lo, v));
  return [c(p[0], a.x), p[1], c(p[2], a.z)];
}

// 먼지요정이 이만큼 모이면 거미줄이 생김
export const WEB_AT = 3;

function Web({ p, rotY, spider }: { p: V3; rotY: number; spider: boolean }) {
  const map = cobweb();
  const sp = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (sp.current) sp.current.position.y = -0.35 - Math.abs(Math.sin(clock.elapsedTime * 0.8)) * 0.25;
  });
  return (
    <group position={p} rotation={[0, rotY, 0]}>
      <mesh>
        <planeGeometry args={[0.9, 0.9]} />
        <meshBasicMaterial map={map} transparent depthWrite={false} side={THREE.DoubleSide} color="#f4f1ea" />
      </mesh>
      {spider && (
        <group ref={sp}>
          <Cyl p={[0, 0.2, 0.02]} r={0.004} h={0.4} c="#e8e4dc" segs={4} />
          <Ball p={[0, 0, 0.02]} r={0.05} c={C.black} />
          <Ball p={[0, 0.06, 0.02]} r={0.035} c={C.black} />
        </group>
      )}
    </group>
  );
}

// ready: 그 방이 다 지어졌는지. 빈 땅·공사 중이면 먼지요정만 공사장 바닥에
export function Mess({ count, ready, site }: { count: number; ready: (r: BuildRoom) => boolean; site?: [number, number] | null }) {
  const slots = slotsFor(count, ready);
  const extra = Math.min(3, count - slots.length);
  return (
    <group>
      {slots.map((sl, i) => (
        <group key={i}>
          <Grow delay={0.1}>
            <DustSprite p={inArea(sl.dust, roomArea(sl.room))} i={i} area={roomArea(sl.room)} />
          </Grow>
          {count >= WEB_AT && (
            <Grow delay={0.3}>
              <Web p={sl.web.p} rotY={sl.web.rotY} spider={i === 0} />
            </Grow>
          )}
        </group>
      ))}
      {site &&
        Array.from({ length: Math.max(0, extra) }, (_, i) => {
          const p: V3 = [site[0] + 1.2 - i * 0.45, -0.18, site[1] + 0.6];
          return (
            <Grow key={`s${i}`} delay={0.1}>
              <DustSprite p={p} i={i + 5} area={{ x: [p[0] - 1, p[0] + 1], z: [p[2] - 0.8, p[2] + 0.8] }} />
            </Grow>
          );
        })}
    </group>
  );
}

/* ───── 해금 순간: 별·하트 팡 ───── */

const SPARKS = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2;
  const sp = 1.1 + (i % 3) * 0.45;
  return { vx: Math.cos(a) * sp, vz: Math.sin(a) * sp, vy: 2.6 + (i % 4) * 0.5, star: i % 2 === 0, c: [C.butter, C.pink, C.sky, C.sage, C.lavender][i % 5] };
});

export function UnlockBurst({ room }: { room: RoomId | null }) {
  const r = room ? ROOMS[room] : null;
  const at: V3 = r ? [(r.x[0] + r.x[1]) / 2, 1.0, (r.z[0] + r.z[1]) / 2] : [CENTER[0], 2.2, CENTER[2]];
  const g = useRef<THREE.Group>(null);
  const t = useRef(0);
  const scale = r ? 1 : 1.8;
  useFrame((_, dt) => {
    if (!g.current) return;
    t.current += dt;
    const k = t.current;
    g.current.children.forEach((child, i) => {
      const s = SPARKS[i];
      child.position.set(s.vx * k * scale, s.vy * k - 2.4 * k * k, s.vz * k * scale);
      child.rotation.y = k * 4;
      child.scale.setScalar(Math.max(0.001, 1 - k / 1.6));
    });
    g.current.visible = k < 1.6;
  });
  return (
    <group ref={g} position={at}>
      {SPARKS.map((s, i) => (
        <group key={i}>{s.star ? <Star p={[0, 0, 0]} r={0.14 * scale} c={s.c} emissive={s.c} /> : <Ball p={[0, 0, 0]} r={0.08 * scale} c={s.c} emissive={s.c} />}</group>
      ))}
    </group>
  );
}
