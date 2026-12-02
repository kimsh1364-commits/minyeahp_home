"use client";

import { useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { Ball, C, CENTER, Cyl, Flowers, ROOMS, Star, useF, type RoomId } from "./kit";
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

// 먼지요정 자리(바닥) · 거미줄 자리(벽 모서리)
const DUST: V3[] = [
  [6.6, 0.12, 6.6],
  [4.1, 0.12, 3.2],
  [1.4, 0.12, 7.4],
  [6.7, 0.12, 2.6],
  [1.2, 0.12, 2.6],
  [4.6, 0.12, 8.4],
  [1.4, 0.12, 5.0],
  [7.0, 0.12, 4.6],
];
const WEBS: { p: V3; rotY: number }[] = [
  { p: [7.64, 1.75, 7.0], rotY: -Math.PI / 2 },
  { p: [5.22, 1.95, 1.62], rotY: -Math.PI / 4 },
  { p: [1.4, 1.75, 6.06], rotY: 0 },
  { p: [7.5, 1.95, 1.62], rotY: -Math.PI / 4 },
  { p: [2.42, 1.95, 1.62], rotY: -Math.PI / 4 },
  { p: [5.36, 1.75, 2.9], rotY: -Math.PI / 2 },
  { p: [2.42, 1.95, 4.62], rotY: -Math.PI / 4 },
  { p: [7.5, 1.95, 4.22], rotY: -Math.PI / 4 },
];
export const MAX_WEBS = WEBS.length;

function DustSprite({ p, i }: { p: V3; i: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.elapsedTime * 2 + i * 1.7;
    ref.current.position.y = Math.abs(Math.sin(t)) * 0.06;
    ref.current.rotation.y = Math.sin(t * 0.5) * 0.4;
  });
  const fluff = useMemo(
    () => Array.from({ length: 7 }, (_, k) => {
      const a = (k / 7) * Math.PI * 2;
      return [Math.cos(a) * 0.11, 0.1 + (k % 2) * 0.04, Math.sin(a) * 0.11] as V3;
    }),
    [],
  );
  return (
    <group position={p} scale={1.6}>
      <group ref={ref}>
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
  );
}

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

export function Mess({ count }: { count: number }) {
  const n = Math.min(MAX_WEBS, count);
  // 벽이 아직 안 올라왔으면 거미줄은 숨기고 먼지요정만
  const walls = Math.min(useF("outerWalls"), useF("innerWalls"));
  return (
    <group>
      {Array.from({ length: n }, (_, i) => (
        <group key={i}>
          <Grow delay={0.1}>
            <DustSprite p={DUST[i]} i={i} />
          </Grow>
          {walls >= 0.95 && (
            <Grow delay={0.3}>
              <Web p={WEBS[i].p} rotY={WEBS[i].rotY} spider={i === 0} />
            </Grow>
          )}
        </group>
      ))}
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
