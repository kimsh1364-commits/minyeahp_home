"use client";

import { useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Decal } from "@react-three/drei";
import * as THREE from "three";
import { B as B3, Ball, C, Cyl, Star, roomAt, type RoomId } from "./kit";

// "나"가 지금 어디서 뭘 하는지 (TV 화면, 카메라 따라가기에서 읽음)
export const ME: {
  x: number;
  z: number;
  activity: Activity | "walk";
  room: RoomId | null;
  label: string;
  cheerAt: number;
  // 마이하우스용: 할 수 있는 행동, 누르면 바로 할 행동, 공사장 위치, 땅 높이
  allowed: Activity[] | null;
  command: Activity | null;
  site: { dig: [number, number]; bricks: [number, number] };
  groundAt: ((x: number, z: number) => number) | null;
  teleport: [number, number] | null;
} = {
  x: 5.2,
  z: 6.1,
  activity: "walk",
  room: "living",
  label: "🚶 걷는 중",
  cheerAt: -1e9,
  allowed: null,
  command: null,
  site: { dig: [5.9, 7.4], bricks: [5.75, 7.9] },
  groundAt: null,
  teleport: null,
};

// 해금 순간: 카메라가 가는 방으로 순간이동해서 점프 (화면에 꼭 나오게)
export function cheerHere(x: number, z: number) {
  ME.teleport = [x, z];
  ME.cheerAt = performance.now();
}

// 가구를 누르면 그 자리에서 할 행동
export function act(a: Activity) {
  ME.command = a;
}

// 테스트용 (?speed= 붙였을 때만)
if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("speed")) (window as unknown as { __ME: typeof ME }).__ME = ME;

// 참았어요! → 캐릭터가 신나서 점프 + 별·하트 팡팡
export function cheer() {
  ME.cheerAt = performance.now();
}
const CHEER_MS = 2800;

export type Activity = "sofa" | "cook" | "desk" | "flowers" | "tv" | "sweep" | "mop" | "dig" | "bricks";
type Spot = { route: [number, number][]; pose: { x: number; z: number; seat: number | null; face: [number, number] }; dur: number; label: string };

const HUB: [number, number] = [5.2, 6.1];
const SPOTS: Record<Exclude<Activity, "dig" | "bricks">, Spot> = {
  sofa: { route: [[6.4, 7.6]], pose: { x: 7.08, z: 7.6, seat: 0.5, face: [-1, 0] }, dur: 9, label: "🛋️ 소파에서 뒹굴뒹굴" },
  cook: { route: [[3.3, 6.25], [3.2, 4.3], [2.95, 3.7], [2.95, 2.45], [3.75, 2.45]], pose: { x: 3.8, z: 2.4, seat: null, face: [0, -1] }, dur: 10, label: "🍳 요리하는 중" },
  desk: { route: [[5.95, 4.4], [5.95, 3.3], [6.5, 3.0]], pose: { x: 6.5, z: 2.38, seat: 0.5, face: [0, -1] }, dur: 9, label: "🧵 재봉틀 돌리는 중" },
  flowers: { route: [[4.8, 6.45]], pose: { x: 4.62, z: 6.38, seat: null, face: [-1, 0] }, dur: 6, label: "💐 꽃에 물 주는 중" },
  tv: { route: [[3.3, 6.25], [3.15, 6.95], [2.7, 7.9]], pose: { x: 2.15, z: 8.0, seat: 0.56, face: [-0.5, 0.85] }, dur: 12, label: "📺 이동식 TV 보는 중" },
  // 청소: 거실 바닥 쓸기 / 다이닝 쪽 바닥 닦기
  sweep: { route: [[5.3, 6.3]], pose: { x: 5.35, z: 6.55, seat: null, face: [-0.8, 0.6] }, dur: 9, label: "🧹 바닥 쓰는 중" },
  mop: { route: [[3.3, 6.25], [3.25, 4.5]], pose: { x: 3.9, z: 4.2, seat: null, face: [-0.6, 0.8] }, dur: 9, label: "🧽 바닥 닦는 중" },
};
const ACTIVITIES: Activity[] = ["sofa", "cook", "desk", "flowers", "tv", "sweep", "mop"];
// 공사장 행동은 위치가 계속 바뀜
function spot(a: Activity): Spot {
  if (a === "dig") return { route: [], pose: { x: ME.site.dig[0], z: ME.site.dig[1], seat: null, face: [-1, 0] }, dur: 7, label: "⛏️ 땅 파는 중" };
  if (a === "bricks") return { route: [], pose: { x: ME.site.bricks[0], z: ME.site.bricks[1], seat: null, face: [-1, 0] }, dur: 7, label: "🧱 벽돌 쌓는 중" };
  return SPOTS[a];
}
// 방금 한 것만 빼고 랜덤 (마이하우스에선 지어진 것 중에서만)
const pickNext = (cur: Activity | null): Activity => {
  const all = ME.allowed ?? ACTIVITIES;
  if (!all.length) return cur ?? "flowers";
  const pool = all.filter((a) => a !== cur);
  return pool.length ? pool[Math.floor(Math.random() * pool.length)] : all[0];
};
const FIRST = pickNext(null);

// 팡 터지는 별·하트 (방향·색은 한 번만 정함)
const BURST = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2 + Math.random() * 0.3;
  const sp = 0.5 + Math.random() * 0.5;
  return {
    vx: Math.cos(a) * sp,
    vz: Math.sin(a) * sp,
    vy: 1.6 + Math.random() * 0.9,
    heart: i % 2 === 0,
    c: ["#f39ab0", "#f2c94c", "#7fb0e8", "#7cc99a", "#a993e0"][i % 5],
  };
});
const FACE_CAMERA = Math.atan2(-11, 15);
const SPEED = 0.9;
const BS = 1.4; // 토끼 크기 (키 약 1m)
const SIT = 0.06; // 앉았을 때 엉덩이 높이 보정
// 테스트용: 주소에 ?speed=8 을 붙이면 빨리 감기
const TIME_SCALE = typeof window !== "undefined" ? Math.min(20, Number(new URLSearchParams(window.location.search).get("speed")) || 1) : 1;

function planPath(from: Activity | null, to: Activity): [number, number][] {
  const back = from ? [...spot(from).route].reverse() : [];
  const s = spot(to);
  // 공사장끼리는 허브를 거치지 않고 바로
  if ((to === "dig" || to === "bricks") && (from === null || from === "dig" || from === "bricks")) return [[s.pose.x, s.pose.z]];
  return [...back, HUB, ...s.route, [s.pose.x, s.pose.z]];
}

export function Me() {
  const root = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const steam = useRef<THREE.Group>(null);
  const brick = useRef<THREE.Mesh>(null);
  const broom = useRef<THREE.Group>(null);
  const mop = useRef<THREE.Group>(null);
  const puffs = useRef<THREE.Group>(null);
  const drops = useRef<THREE.Group>(null);
  const burst = useRef<THREE.Group>(null);
  const st = useRef({
    x: HUB[0],
    z: HUB[1],
    y: 0,
    rot: 0,
    cur: FIRST,
    prev: null as Activity | null,
    path: planPath(null, FIRST),
    acting: false,
    timer: 0,
  });
  const [prop, setProp] = useState<Activity | null>(null);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05) * TIME_SCALE;
    const s = st.current;
    const t = clock.elapsedTime;
    if (ME.teleport) {
      [s.x, s.z] = ME.teleport;
      ME.teleport = null;
      s.y = 0.02 + (ME.groundAt ? ME.groundAt(s.x, s.z) : 0);
      s.acting = false;
      s.path = planPath(null, s.cur);
      setProp(null);
    }
    // 누른 가구로 바로 가기 / 지금 할 수 없는 행동이면 다른 걸로
    if (ME.command) {
      const cmd = ME.command;
      ME.command = null;
      s.path = planPath(s.acting ? s.cur : null, cmd);
      s.cur = cmd;
      s.acting = false;
      setProp(null);
    } else if (ME.allowed && !ME.allowed.includes(s.cur) && !(s.acting && s.timer > 0)) {
      const nx = pickNext(null);
      s.path = planPath(s.acting ? s.cur : null, nx);
      s.cur = nx;
      s.acting = false;
      setProp(null);
    }
    const cur = s.cur;
    const sp = spot(cur);
    const ground = ME.groundAt ? ME.groundAt(s.x, s.z) : 0;
    let walking = false;
    const cheerT = (performance.now() - ME.cheerAt) / 1000;
    const cheering = cheerT < CHEER_MS / 1000;

    if (cheering) {
      // 하던 일 멈추고 화면 쪽을 보며 신남
      turnTo(s, FACE_CAMERA, dt * 1.5);
    } else if (!s.acting) {
      const [tx, tz] = s.path[0];
      const dx = tx - s.x;
      const dz = tz - s.z;
      const d = Math.hypot(dx, dz);
      const step = SPEED * dt;
      if (d <= step) {
        s.x = tx;
        s.z = tz;
        s.path.shift();
        if (!s.path.length) {
          s.acting = true;
          s.timer = sp.dur;
          setProp(cur);
          ME.activity = cur;
          ME.label = sp.label;
        }
      } else {
        s.x += (dx / d) * step;
        s.z += (dz / d) * step;
        walking = true;
        turnTo(s, Math.atan2(dx, dz), dt);
      }
      s.y += ((s.path.length <= 0 && sp.pose.seat ? sp.pose.seat - SIT : 0.02) + ground - s.y) * Math.min(1, dt * 8);
    } else {
      const wiggle = cur === "sweep" ? Math.sin(t * 2.2) * 0.45 : cur === "mop" ? Math.sin(t * 1.4) * 0.3 : 0;
      turnTo(s, Math.atan2(sp.pose.face[0], sp.pose.face[1]) + wiggle, dt);
      const targetY = (sp.pose.seat ? sp.pose.seat - SIT : 0.02) + ground;
      s.y += (targetY - s.y) * Math.min(1, dt * 6);
      s.timer -= dt;
      if (s.timer <= 0) {
        s.acting = false;
        s.prev = cur;
        s.cur = pickNext(cur);
        s.path = planPath(cur, s.cur);
        setProp(null);
        ME.activity = "walk";
        ME.label = "🚶 걷는 중";
      }
    }

    ME.x = s.x;
    ME.z = s.z;
    ME.room = roomAt(s.x, s.z);

    if (!root.current) return;
    const bob = cheering ? Math.abs(Math.sin(t * 7)) * 0.22 : walking ? Math.abs(Math.sin(t * 9)) * 0.035 : s.acting && cur === "dig" ? Math.max(0, Math.sin(t * 5)) * 0.05 : 0;
    root.current.position.set(s.x, s.y + bob, s.z);
    root.current.rotation.y = s.rot;

    const sitting = s.acting && !!sp.pose.seat;
    const swing = walking ? Math.sin(t * 9) * 0.6 : 0;
    const legX = sitting ? -Math.PI / 2 : 0;
    if (legL.current) legL.current.rotation.x = legX + swing;
    if (legR.current) legR.current.rotation.x = legX - swing;

    // 팔 동작
    let lx = -swing * 0.8;
    let rx = swing * 0.8;
    let rz = 0;
    if (s.acting) {
      if (cur === "cook") {
        rx = -1.25 + Math.sin(t * 7) * 0.15;
        rz = Math.cos(t * 7) * 0.2;
        lx = -0.5;
      } else if (cur === "desk") {
        lx = -1.1 + Math.sin(t * 10) * 0.08;
        rx = -1.1 + Math.cos(t * 10) * 0.08;
      } else if (cur === "flowers") {
        rx = -1.0;
      } else if (cur === "tv") {
        lx = -0.7;
        rx = -0.7 + (Math.sin(t * 1.3) > 0.7 ? -0.9 : 0); // 팝콘 냠
      } else if (cur === "sofa") {
        lx = -0.3;
        rx = -0.3;
      } else if (cur === "dig") {
        // 삽질: 두 팔로 푹 → 퍼올리기
        const k = Math.sin(t * 5);
        lx = -0.9 + k * 0.6;
        rx = -0.9 + k * 0.6;
      } else if (cur === "bricks") {
        // 벽돌 들었다 올려놓기
        const k = Math.sin(t * 3.5);
        lx = -1.3 + k * 0.45;
        rx = -1.3 + k * 0.45;
      } else if (cur === "sweep" || cur === "mop") {
        // 두 손으로 자루를 잡고 슥슥
        const k = Math.sin(t * (cur === "sweep" ? 6 : 3.5));
        lx = -1.0 + k * 0.25;
        rx = -0.8 - k * 0.25;
      }
    }
    if (armL.current) armL.current.rotation.set(lx, 0, 0.12);
    if (armR.current) armR.current.rotation.set(rx, 0, -0.12 + rz);
    if (cheering) {
      // 만세! V자로 흔들기
      const wave = Math.sin(t * 14) * 0.25;
      armL.current?.rotation.set(-0.3, 0, -2.45 + wave);
      armR.current?.rotation.set(-0.3, 0, 2.45 - wave);
    }
    if (burst.current) {
      burst.current.visible = cheering;
      if (cheering) {
        const e = Math.max(0, cheerT) % 1.4; // 두 번 팡팡
        burst.current.children.forEach((c, i) => {
          const b = BURST[i];
          c.position.set(b.vx * e, 1.0 + b.vy * e - 2.2 * e * e, b.vz * e);
          c.rotation.set(e * 4, e * 5, 0);
          c.scale.setScalar(Math.max(0.01, 1 - Math.max(0, e - 0.9) * 2));
        });
      }
    }
    if (brick.current) brick.current.position.y = 0.34 + Math.sin(t * 3.5) * 0.1;
    // 빗자루: 좌우로 쓱쓱 / 밀대: 앞뒤로 밀고 당기기
    if (broom.current) {
      broom.current.visible = s.acting && cur === "sweep";
      broom.current.rotation.z = Math.sin(t * 6) * 0.45;
    }
    if (mop.current) {
      mop.current.visible = s.acting && cur === "mop";
      mop.current.position.z = 0.32 + Math.sin(t * 3.5) * 0.12;
    }
    if (puffs.current) {
      puffs.current.visible = s.acting && cur === "sweep";
      puffs.current.children.forEach((c, i) => {
        const p = (t * 1.3 + i / 3) % 1;
        c.position.set(Math.sin(t * 6 + i) * 0.18, 0.03 + p * 0.22, 0.42 + p * 0.1);
        c.scale.setScalar(0.5 + p);
      });
    }
    if (head.current) head.current.rotation.z = s.acting && (cur === "sofa" || cur === "tv") ? Math.sin(t * 1.5) * 0.12 : 0;

    // 요리 김 / 물방울
    if (steam.current) {
      steam.current.visible = s.acting && cur === "cook";
      steam.current.children.forEach((c, i) => {
        const p = (t * 0.5 + i / 3) % 1;
        c.position.set(Math.sin(t + i) * 0.04, 1.12 + p * 0.5, 0);
        c.scale.setScalar(0.6 + p);
      });
    }
    if (drops.current) {
      drops.current.visible = s.acting && cur === "flowers";
      drops.current.children.forEach((c, i) => {
        const p = (t * 1.6 + i / 4) % 1;
        c.position.set(0.12 + (i - 1.5) * 0.02, 0.32 - p * 0.3, 0.36 + p * 0.04);
      });
    }
  });

  // 모닝페이지 앱의 버터색 토끼: 넓적한 찹쌀떡 얼굴, 짧고 통통한 귀, 귀 옆 클로버 핀, ω 입, 크림색 배·꼬리
  const mouthTex = useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 420;
    const g = c.getContext("2d")!;
    g.strokeStyle = INK;
    g.lineCap = "round";
    g.lineJoin = "round";
    g.lineWidth = 28;
    g.beginPath();
    g.ellipse(256, 210, 224, 178, 0, 0, Math.PI * 2);
    g.stroke();
    g.lineWidth = 22;
    g.beginPath();
    g.arc(196, 178, 60, 0.05 * Math.PI, 0.95 * Math.PI);
    g.stroke();
    g.beginPath();
    g.arc(316, 178, 60, 0.05 * Math.PI, 0.95 * Math.PI);
    g.stroke();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }, []);
  const mochiHead = useMemo(() => {
    // 아래로 갈수록 옆·앞으로 부푸는 구 (통통한 볼)
    const g = new THREE.SphereGeometry(1, 48, 36);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const k = Math.max(0, 0.3 - y);
      p.setX(i, p.getX(i) * (1 + 0.22 * k));
      p.setZ(i, p.getZ(i) * (1 + 0.08 * k));
      if (y < -0.75) p.setY(i, y * 0.96);
    }
    g.computeVertexNormals();
    return g;
  }, []);

  return (
    <>
      <group ref={root}>
        <group scale={BS}>
          {/* 발 */}
          {[-0.065, 0.065].map((x, i) => (
            <group key={x} ref={i ? legR : legL} position={[x, 0.07, 0]}>
              <mesh position={[0, -0.035, 0.02]} scale={[0.055, 0.04, 0.065]} castShadow>
                <sphereGeometry args={[1, 16, 12]} />
                <meshPhysicalMaterial {...SOFT} color={FUR} />
              </mesh>
            </group>
          ))}
          <group position={[0, 0.03, 0]}>
            {/* 몸: 작고 짧게 */}
            <mesh position={[0, 0.095, 0]} scale={[0.1, 0.082, 0.09]} castShadow>
              <sphereGeometry args={[1, 28, 20]} />
              <meshPhysicalMaterial {...SOFT} color={FUR} emissive={FUR} emissiveIntensity={0.12} />
            </mesh>
            {/* 크림색 배 */}
            <mesh position={[0, 0.085, 0.065]} scale={[0.05, 0.048, 0.035]}>
              <sphereGeometry args={[1, 20, 14]} />
              <meshPhysicalMaterial {...SOFT} color={CREAM} />
            </mesh>
            {/* 솜꼬리 */}
            <mesh position={[0, 0.075, -0.09]}>
              <sphereGeometry args={[0.04, 14, 10]} />
              <meshPhysicalMaterial {...SOFT} color={CREAM} />
            </mesh>
            {/* 가슴 앞 손 */}
            {[-0.06, 0.06].map((x, i) => (
              <group key={x} ref={i ? armR : armL} position={[x, 0.175, 0.06]}>
                <mesh position={[0, -0.045, 0.012]} scale={[0.036, 0.04, 0.036]}>
                  <sphereGeometry args={[1, 14, 10]} />
                  <meshPhysicalMaterial {...SOFT} color={FUR} />
                </mesh>
                {i === 1 && prop === "cook" && <Cyl p={[0, -0.08, 0.03]} r={0.006} h={0.12} c={C.birchDeep} />}
                {i === 1 && prop === "dig" && (
                  <group position={[-0.05, -0.1, 0.04]} rotation={[1.2, 0, 0]} scale={0.45}>
                    <Cyl p={[0, 0.12, 0]} r={0.014} h={0.5} c={C.birchDeep} />
                    <mesh position={[0, -0.16, 0]}>
                      <boxGeometry args={[0.12, 0.1, 0.02]} />
                      <meshStandardMaterial color="#9aa0a6" metalness={0.5} roughness={0.4} />
                    </mesh>
                  </group>
                )}
                {i === 1 && prop === "flowers" && (
                  <group position={[0.02, -0.08, 0.06]} rotation={[0.6, 0, 0]}>
                    <Cyl p={[0, 0, 0]} r={0.045} h={0.07} c={C.mint} />
                    <Cyl p={[0, 0.02, 0.06]} r={0.008} h={0.09} rot={[1.1, 0, 0]} c={C.mint} />
                  </group>
                )}
              </group>
            ))}
            {prop === "tv" && (
              <group position={[0, 0.11, 0.1]}>
                <Cyl p={[0, 0, 0]} r={[0.06, 0.04]} h={0.045} c={C.white} />
                {[[-0.02, 0.01], [0.02, 0.02], [0, -0.015], [0.015, 0.0]].map(([x, z], i) => (
                  <Ball key={i} p={[x, 0.03, z]} r={0.016} c="#fff6d8" />
                ))}
              </group>
            )}
            {/* 넓적하고 둥근 얼굴 */}
            <group ref={head} position={[0, 0.305, 0]}>
              <mesh geometry={mochiHead} scale={[0.235, 0.19, 0.2]} castShadow>
                <meshPhysicalMaterial {...SOFT} color={FUR} emissive={FUR} emissiveIntensity={0.12} />
                <Decal position={[0, -0.27, 1]} rotation={[0, 0, 0]} scale={[0.72, 0.6, 0.8]} map={mouthTex} depthTest polygonOffsetFactor={-4} />
              </mesh>
              {/* 짧고 통통한 귀 */}
              {[-1, 1].map((sd) => (
                <group key={sd} position={[sd * 0.095, 0.2, -0.02]} rotation={[0, 0, sd * -0.12]}>
                  <mesh position={[0, 0.06, 0]} scale={[1, 1, 0.9]} castShadow>
                    <capsuleGeometry args={[0.068, 0.1, 10, 20]} />
                    <meshPhysicalMaterial {...SOFT} color={FUR} emissive={FUR} emissiveIntensity={0.12} />
                  </mesh>
                </group>
              ))}
              {/* 귀 옆 클로버 핀 */}
              <group position={[0.135, 0.15, 0.13]} rotation={[-0.25, 0.35, -0.35]} scale={0.085}>
                <HeartClover />
              </group>
              {/* 까만 동그란 눈 */}
              {[-0.085, 0.085].map((ex) => (
                <mesh key={ex} position={[ex, 0.01, 0.19]} scale={[0.024, 0.027, 0.012]}>
                  <sphereGeometry args={[1, 14, 10]} />
                  <meshPhysicalMaterial color={INK} roughness={0.25} clearcoat={1} />
                </mesh>
              ))}
              {/* 볼터치 */}
              {[-0.155, 0.155].map((ex) => (
                <mesh key={ex} position={[ex, -0.05, 0.172]} scale={[0.046, 0.029, 0.012]}>
                  <sphereGeometry args={[1, 12, 10]} />
                  <meshStandardMaterial color="#f7a9a3" transparent opacity={0.85} />
                </mesh>
              ))}
            </group>
          </group>
        </group>
        {/* 빗자루 (손잡이 위쪽이 손, 솔은 바닥) */}
        <group ref={broom} position={[0, 0.3, 0.16]} visible={false}>
          <group rotation={[-0.5, 0, 0]}>
            <Cyl p={[0, -0.1, 0]} r={0.016} h={0.52} c={C.walnut} />
            <Cyl p={[0, -0.38, 0]} r={[0.06, 0.13]} h={0.16} c="#b8862f" />
            <B3 x={[-0.13, 0.13]} y={[-0.47, -0.45]} z={[-0.025, 0.025]} c="#8f6521" />
            <B3 x={[-0.07, 0.07]} y={[-0.31, -0.29]} z={[-0.035, 0.035]} c={C.sky} />
          </group>
        </group>
        <group ref={puffs} visible={false}>
          {[0, 1, 2].map((i) => (
            <Ball key={i} p={[0, 0, 0]} r={0.04} c="#d8d2c6" />
          ))}
        </group>
        {/* 밀대 (민트 걸레) */}
        <group ref={mop} position={[0, 0, 0.32]} visible={false}>
          <group rotation={[-0.6, 0, 0]} position={[0, 0.27, -0.12]}>
            <Cyl p={[0, 0, 0]} r={0.012} h={0.55} c={C.white} />
          </group>
          <B3 x={[-0.14, 0.14]} y={[0.01, 0.05]} z={[-0.05, 0.05]} c={C.mint} />
          <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.2, 20]} />
            <meshStandardMaterial color="#cfe6ef" transparent opacity={0.5} roughness={0.05} />
          </mesh>
        </group>
        {prop === "bricks" && (
          <mesh ref={brick} position={[0, 0.34, 0.2]} castShadow>
            <boxGeometry args={[0.2, 0.08, 0.1]} />
            <meshStandardMaterial color="#c98b55" roughness={0.9} />
          </mesh>
        )}
        {/* 신나는 효과: 별·하트 */}
        <group ref={burst} visible={false}>
          {BURST.map((b, i) =>
            b.heart ? (
              <group key={i}>
                <Ball p={[-0.04, 0, 0]} r={0.055} c={b.c} emissive={b.c} />
                <Ball p={[0.04, 0, 0]} r={0.055} c={b.c} emissive={b.c} />
                <Ball p={[0, -0.05, 0]} r={0.045} c={b.c} emissive={b.c} />
              </group>
            ) : (
              <group key={i}>
                <Star p={[0, 0, 0]} r={0.1} depth={0.02} c={b.c} emissive={b.c} />
              </group>
            ),
          )}
        </group>
        {/* 물뿌리개 물방울 (월드가 아닌 캐릭터 기준) */}
        <group ref={drops}>
          {[0, 1, 2, 3].map((i) => (
            <Ball key={i} p={[0, 0, 0]} r={0.015} c={C.sky} />
          ))}
        </group>
      </group>
      {/* 냄비 위 김 */}
      <group ref={steam} position={[3.75, 0, 1.75]}>
        {[0, 1, 2].map((i) => (
          <Ball key={i} p={[0, 0, 0]} r={0.05} c={C.white} />
        ))}
      </group>
    </>
  );
}

/* ───────────── 토끼 재료 ───────────── */

const FUR = "#fde9a6";
const CREAM = "#fff6dc";
const INK = "#2e2620";
const SOFT = { roughness: 0.6, sheen: 0.55, sheenRoughness: 0.5, sheenColor: "#fff6e8", clearcoat: 0.18, clearcoatRoughness: 0.55 } as const;

// 하트 모양 잎 (뾰족한 끝이 원점, 동그란 두 볼이 +y 쪽)
let heartGeo: THREE.ExtrudeGeometry | null = null;
function heartLeaf() {
  if (heartGeo) return heartGeo;
  const h = new THREE.Shape();
  h.moveTo(0, 0);
  h.bezierCurveTo(-0.12, 0.18, -0.62, 0.42, -0.5, 0.82);
  h.bezierCurveTo(-0.4, 1.08, -0.08, 1.06, 0, 0.84);
  h.bezierCurveTo(0.08, 1.06, 0.4, 1.08, 0.5, 0.82);
  h.bezierCurveTo(0.62, 0.42, 0.12, 0.18, 0, 0);
  heartGeo = new THREE.ExtrudeGeometry(h, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.1, bevelSize: 0.08, bevelSegments: 6, curveSegments: 28 });
  heartGeo.translate(0, 0, -0.06);
  heartGeo.computeVertexNormals();
  return heartGeo;
}

// 하트 잎 세 장 클로버 핀
function HeartClover({ color = "#8cc26a", vein = "#b6dd8f" }: { color?: string; vein?: string }) {
  const geo = heartLeaf();
  return (
    <group>
      {[0, 1, 2].map((k) => (
        <group key={k} rotation={[0, 0, (k * Math.PI * 2) / 3]}>
          <mesh geometry={geo} position={[0, 0.06, 0]} castShadow>
            <meshPhysicalMaterial {...SOFT} color={color} emissive={color} emissiveIntensity={0.08} />
          </mesh>
          <mesh position={[0, 0.5, 0.13]} scale={[0.05, 0.3, 0.02]}>
            <sphereGeometry args={[1, 10, 8]} />
            <meshStandardMaterial color={vein} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0, 0.1]}>
        <sphereGeometry args={[0.12, 14, 10]} />
        <meshPhysicalMaterial {...SOFT} color={color} />
      </mesh>
      <mesh position={[0.12, -0.55, 0]} rotation={[0, 0, 0.35]}>
        <capsuleGeometry args={[0.06, 0.6, 6, 10]} />
        <meshPhysicalMaterial {...SOFT} color={color} />
      </mesh>
    </group>
  );
}

function turnTo(s: { rot: number }, target: number, dt: number) {
  let d = target - s.rot;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  s.rot += d * Math.min(1, dt * 8);
}
