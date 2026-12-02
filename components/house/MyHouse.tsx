"use client";

import { useContext, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { B, Ball, C, CENTER, Ctx, Cyl, H, ROOMS, WALLS, type Wall } from "./kit";
import { checker, oakFloor } from "./textures";
import { MY_ORDER, type BuildRoom, type MyState } from "@/lib/myhouse";

export type Rect = { x: [number, number]; z: [number, number] };
const r = (room: BuildRoom): Rect => ({ x: ROOMS[room].x, z: ROOMS[room].z });

// 방마다 차지하는 바닥 (거실은 현관 옆 복도까지)
export const MY_RECTS: Record<BuildRoom, Rect[]> = {
  living: [r("living"), { x: [5.4, 6.3], z: [3.9, 5.5] }],
  kitchen: [r("kitchen")],
  master: [r("master")],
  bath: [r("bath")],
  entrance: [r("entrance")],
  study: [r("study")],
  dress: [r("dress")],
};
const BALCONY: Rect[] = [
  { x: [0, 7.8], z: [0, 1.35] },
  { x: [0, 7.8], z: [9.25, 10.7] },
];

const inside = (x: number, z: number, rc: Rect, pad = 0) => x >= rc.x[0] - pad && x <= rc.x[1] + pad && z >= rc.z[0] - pad && z <= rc.z[1] + pad;

// 다 지어진 방(벽 완성) 영역: 이 안의 가구만 보임
export function readyRects(my: MyState): Rect[] {
  const out: Rect[] = [];
  MY_ORDER.forEach((room) => my.rooms[room].wall >= 1 && out.push(...MY_RECTS[room]));
  if (my.balcony) out.push(...BALCONY);
  return out;
}
export const roomReady = (my: MyState, room: BuildRoom) => my.rooms[room].wall >= 1;

// 카메라 전체 보기 범위: 시작한 방들 + 지금 공사 중인 땅
export function myBounds(my: MyState): Rect {
  const rs: Rect[] = [];
  MY_ORDER.forEach((room) => (my.rooms[room].dug || room === my.site) && rs.push(...MY_RECTS[room]));
  if (my.balcony) rs.push(...BALCONY);
  if (!rs.length) rs.push(...MY_RECTS.living);
  return {
    x: [Math.min(...rs.map((q) => q.x[0])), Math.max(...rs.map((q) => q.x[1]))],
    z: [Math.min(...rs.map((q) => q.z[0])), Math.max(...rs.map((q) => q.z[1]))],
  };
}

// 공사 현장: 땅 파는 자리, 벽돌 더미 자리 (캐릭터도 여기로 감)
export function sitePoints(my: MyState) {
  const room = my.site;
  const rc = room ? MY_RECTS[room][0] : null;
  const cx = rc ? (rc.x[0] + rc.x[1]) / 2 : -0.6;
  const cz = rc ? (rc.z[0] + rc.z[1]) / 2 : 9.4;
  return { pile: [cx - 0.35, cz] as [number, number], dig: [cx + 0.25, cz + 0.05] as [number, number], pallet: [cx - 0.5, cz + 0.55] as [number, number], bricks: [cx + 0.1, cz + 0.55] as [number, number] };
}

export function groundAt(my: MyState, x: number, z: number) {
  return MY_ORDER.some((room) => my.rooms[room].dug && MY_RECTS[room].some((rc) => inside(x, z, rc, 0.05))) ? 0 : -0.3;
}

/* ───── 방 단위로 올라가는 기초·벽·바닥 ───── */

type Seg = { x: [number, number]; z: [number, number]; h: number };

function wallSegments(my: MyState): Seg[] {
  const started = MY_ORDER.filter((room) => my.rooms[room].wall > 0);
  const fracAt = (x: number, z: number) => {
    let f = 0;
    started.forEach((room) => MY_RECTS[room].some((rc) => inside(x, z, rc, 0.2)) && (f = Math.max(f, my.rooms[room].wall)));
    if (my.balcony && BALCONY.some((rc) => inside(x, z, rc, 0.2))) f = 1;
    return f;
  };
  const out: Seg[] = [];
  (Object.values(WALLS) as Wall[]).forEach((w) => {
    const horiz = w.x[1] - w.x[0] > w.z[1] - w.z[0];
    const [a0, a1] = horiz ? w.x : w.z;
    const n = Math.max(1, Math.ceil((a1 - a0) / 0.25));
    let run: { s: number; e: number; h: number } | null = null;
    const flush = () => {
      if (!run || run.h <= 0) return;
      out.push(horiz ? { x: [run.s, run.e], z: w.z, h: run.h } : { x: w.x, z: [run.s, run.e], h: run.h });
    };
    for (let i = 0; i < n; i++) {
      const s0 = a0 + ((a1 - a0) * i) / n;
      const s1 = a0 + ((a1 - a0) * (i + 1)) / n;
      const m = (s0 + s1) / 2;
      const h = w.max * (horiz ? fracAt(m, (w.z[0] + w.z[1]) / 2) : fracAt((w.x[0] + w.x[1]) / 2, m));
      if (run && Math.abs(run.h - h) < 1e-6) run.e = s1;
      else {
        flush();
        run = { s: s0, e: s1, h };
      }
    }
    flush();
  });
  return out;
}

// 벽이 없는 쪽(아직 안 지은 방과 맞닿은 곳)은 투명 비닐 가벽
function tarpSegments(my: MyState): Seg[] {
  const startedRects = MY_ORDER.filter((room) => my.rooms[room].dug).flatMap((room) => MY_RECTS[room]);
  const nearWall = (x: number, z: number) => (Object.values(WALLS) as Wall[]).some((w) => inside(x, z, { x: w.x, z: w.z }, 0.12));
  const out: Seg[] = [];
  MY_ORDER.forEach((room) => {
    const b = my.rooms[room];
    if (b.wall <= 0) return;
    MY_RECTS[room].forEach((rc) => {
      const edges: { horiz: boolean; fixed: number; span: [number, number]; n: [number, number] }[] = [
        { horiz: true, fixed: rc.z[0], span: rc.x, n: [0, -1] },
        { horiz: true, fixed: rc.z[1], span: rc.x, n: [0, 1] },
        { horiz: false, fixed: rc.x[0], span: rc.z, n: [-1, 0] },
        { horiz: false, fixed: rc.x[1], span: rc.z, n: [1, 0] },
      ];
      edges.forEach((e) => {
        const cnt = Math.max(1, Math.ceil((e.span[1] - e.span[0]) / 0.25));
        let s: number | null = null;
        const push = (s0: number, s1: number) =>
          out.push(e.horiz ? { x: [s0, s1], z: [e.fixed - 0.02, e.fixed + 0.02], h: H * b.wall } : { x: [e.fixed - 0.02, e.fixed + 0.02], z: [s0, s1], h: H * b.wall });
        for (let i = 0; i <= cnt; i++) {
          const s0 = e.span[0] + ((e.span[1] - e.span[0]) * i) / cnt;
          let open = false;
          if (i < cnt) {
            const m = s0 + (e.span[1] - e.span[0]) / cnt / 2;
            const [px, pz] = e.horiz ? [m, e.fixed] : [e.fixed, m];
            const qx = px + e.n[0] * 0.25;
            const qz = pz + e.n[1] * 0.25;
            open = !nearWall(px, pz) && !startedRects.some((q) => inside(qx, qz, q));
          }
          if (open && s == null) s = s0;
          if (!open && s != null) {
            push(s, s0);
            s = null;
          }
        }
      });
    });
  });
  return out;
}

function Rise({ children, k }: { children: ReactNode; k: string }) {
  const ref = useRef<THREE.Group>(null);
  const t = useRef(0);
  const last = useRef(k);
  useFrame((_, dt) => {
    if (!ref.current) return;
    if (last.current !== k) {
      last.current = k;
      t.current = 0;
    }
    if (t.current >= 1) return;
    t.current = Math.min(1, t.current + dt * 2.2);
    const x = t.current;
    ref.current.scale.set(1, Math.max(0.01, 1 + 0.08 * Math.sin(x * Math.PI) - (1 - x) * (1 - x) * 0.9), 1);
  });
  return (
    <group ref={ref} scale={[1, 0.01, 1]}>
      {children}
    </group>
  );
}

export function MyStructure({ my }: { my: MyState }) {
  const walls = useMemo(() => wallSegments(my), [my]);
  const tarps = useMemo(() => tarpSegments(my), [my]);
  const color = my.has.has("wallpaper") ? C.wall : C.wallRaw;
  const oak = { c: "#ffffff", map: oakFloor(2, 2), shadow: false } as const;
  const terra = checker("#d9a27a", "#e8c09a", 4, 8, 1);
  const wallKey = MY_ORDER.map((room) => my.rooms[room].wall).join(",") + (my.balcony ? "b" : "");
  return (
    <group>
      {/* 기초: 땅 판 방만 */}
      {MY_ORDER.filter((room) => my.rooms[room].dug).map((room) => (
        <Rise key={room} k={room}>
          {MY_RECTS[room].map((rc, i) => (
            <B key={i} x={[rc.x[0] - 0.05, rc.x[1] + 0.05]} z={[rc.z[0] - 0.05, rc.z[1] + 0.05]} y={[-0.3, 0]} c="#cfc9bf" rough={1} />
          ))}
        </Rise>
      ))}
      {my.balcony && BALCONY.map((rc, i) => <B key={`bf${i}`} x={rc.x} z={rc.z} y={[-0.3, 0]} c="#cfc9bf" rough={1} />)}
      {/* 벽 */}
      <Rise k={wallKey}>
        {walls.map((w, i) => (
          <B key={i} x={w.x} z={w.z} y={[0, w.h]} c={color} rough={0.95} />
        ))}
      </Rise>
      {tarps.map((t, i) => (
        <B key={`t${i}`} x={t.x} z={t.z} y={[0, t.h]} c="#cfe0f3" glass shadow={false} />
      ))}
      {/* 마루 */}
      {MY_ORDER.filter((room) => my.rooms[room].floor).map((room) => (
        <Rise key={`f${room}`} k={`f${room}`}>
          {MY_RECTS[room].map((rc, i) => (
            <B key={i} x={[rc.x[0] + 0.1, rc.x[1] - 0.1]} z={[rc.z[0] + 0.1, rc.z[1] - 0.1]} y={[0, 0.02]} {...oak} />
          ))}
        </Rise>
      ))}
      {my.balcony && BALCONY.map((rc, i) => <B key={`bt${i}`} x={[rc.x[0] + 0.1, rc.x[1] - 0.1]} z={[rc.z[0] + 0.12, rc.z[1] - 0.12]} y={[0, 0.03]} c="#ffffff" map={terra} shadow={false} />)}
    </group>
  );
}

/* ───── 공사 현장: 흙더미·삽, 벽돌 더미 (누르면 캐릭터가 그 일을 함) ───── */

export function MyConstruction({ my }: { my: MyState }) {
  const { onSelect } = useContext(Ctx);
  if (!my.site) return null;
  const b = my.rooms[my.site];
  const p = sitePoints(my);
  const y0 = b.dug ? 0 : -0.3;
  if (!b.dug) {
    const plot = MY_RECTS[my.site];
    return (
      <group
        onClick={(e) => {
          e.stopPropagation();
          onSelect("land");
        }}
      >
        {/* 아직 안 판 땅: 그 방 자리만 흙바닥 */}
        {plot.map((rc, i) => (
          <B key={i} x={[rc.x[0] - 0.05, rc.x[1] + 0.05]} z={[rc.z[0] - 0.05, rc.z[1] + 0.05]} y={[-0.42, -0.3]} c="#d9c39a" rough={1} />
        ))}
        <group position={[p.pile[0], y0, p.pile[1]]}>
          <Ball p={[0, 0.02, 0]} r={0.32} s={[1.3, 0.45, 1]} c="#a77b55" rough={1} />
          <Ball p={[0.18, 0.06, 0.12]} r={0.16} s={[1, 0.6, 1]} c="#b8895f" rough={1} />
          {/* 꽂혀 있는 삽 */}
          <group position={[0.05, 0.1, -0.1]} rotation={[0.2, 0, -0.25]}>
            <Cyl p={[0, 0.35, 0]} r={0.02} h={0.6} c={C.birchDeep} />
            <B x={[-0.08, 0.08]} y={[-0.02, 0.12]} z={[-0.015, 0.015]} c="#9aa0a6" metal={0.5} rough={0.4} />
          </group>
        </group>
        {/* 깃발 */}
        <group position={[p.pile[0] + 0.9, y0, p.pile[1] - 0.6]}>
          <Cyl p={[0, 0.4, 0]} r={0.015} h={0.8} c={C.cream} />
          <B x={[0, 0.28]} y={[0.62, 0.8]} z={[-0.005, 0.005]} c={C.butter} />
        </group>
      </group>
    );
  }
  const left = Math.max(2, Math.ceil((1 - b.wall) * 9));
  return (
    <group
      position={[p.pallet[0], 0, p.pallet[1]]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect("bricks");
      }}
    >
      <B x={[-0.3, 0.3]} y={[0, 0.06]} z={[-0.22, 0.22]} c={C.birch} />
      {Array.from({ length: left }, (_, i) => {
        const layer = Math.floor(i / 3);
        const k = i % 3;
        return <B key={i} x={[-0.26 + k * 0.18, -0.1 + k * 0.18]} y={[0.06 + layer * 0.08, 0.13 + layer * 0.08]} z={[-0.16, 0.16]} c={layer % 2 ? "#d9a27a" : "#c98b55"} r={0.01} />;
      })}
      {[[0.55, -0.4], [-0.55, 0.45]].map(([x, z], i) => (
        <group key={i} position={[x, 0, z]}>
          <Cyl p={[0, 0.2, 0]} r={[0.02, 0.13]} h={0.4} c="#ff8a3d" />
          <Cyl p={[0, 0.22, 0]} r={[0.07, 0.085]} h={0.06} c="#ffffff" />
        </group>
      ))}
    </group>
  );
}

/* ───── 다 지은 방 안에 있는 것만 보이게 ───── */

export function Masked({ rects, children }: { rects: Rect[]; children: ReactNode }) {
  const g = useRef<THREE.Group>(null);
  const acc = useRef(1);
  const v = useMemo(() => new THREE.Vector3(), []);
  const rectsRef = useRef(rects);
  rectsRef.current = rects;
  useFrame((_, dt) => {
    acc.current += dt;
    if (acc.current < 0.1 || !g.current) return;
    acc.current = 0;
    const rs = rectsRef.current;
    g.current.updateWorldMatrix(true, true);
    g.current.traverse((o) => {
      if (o === g.current) return;
      const isMesh = (o as THREE.Mesh).isMesh;
      const isLight = (o as THREE.Light).isLight;
      if (!isMesh && !isLight) return;
      o.getWorldPosition(v);
      const x = v.x + CENTER[0];
      const z = v.z + CENTER[2];
      o.visible = rs.some((rc) => inside(x, z, rc, 0.25));
    });
  });
  return <group ref={g}>{children}</group>;
}
