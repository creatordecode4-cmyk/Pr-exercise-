import { forwardRef, memo, useImperativeHandle, useState } from 'react';
import { StyleSheet } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { referee } from '@pr/core';
import { color } from '../theme';

type Part = referee.SidePart;
const BONES: [Part, Part][] = [
  ['shoulder', 'elbow'], ['elbow', 'wrist'], ['shoulder', 'hip'], ['hip', 'knee'],
  ['knee', 'ankle'], ['ankle', 'heel'], ['heel', 'foot_index'], ['ankle', 'foot_index'],
];
const PARTS: Part[] = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'foot_index'];
const SIDES = ['left', 'right'] as const;

type Props = {
  frame: referee.Frame | null;
  aspect: number;
  mirrored: boolean;
  width: number;
  height: number;
  /** Drawn red. Everything else green. */
  bad: readonly Part[];
};

export type SkeletonHandle = { draw: (frame: referee.Frame | null, bad: readonly Part[]) => void };

/** Holds the frame itself, so a new pose redraws only these lines, not the whole camera screen. */
export const SkeletonLayer = forwardRef<SkeletonHandle, Omit<Props, 'frame' | 'bad'>>(function SkeletonLayer(props, ref) {
  const [now, setNow] = useState<{ frame: referee.Frame | null; bad: readonly Part[] }>({ frame: null, bad: [] });
  useImperativeHandle(ref, () => ({ draw: (frame, bad) => setNow((was) => (frame || was.frame ? { frame, bad } : was)) }), []);
  return <Skeleton {...props} {...now} />;
});

/** Joint dots + bones over the camera preview. Green = good, red = part of an active fault. */
export const Skeleton = memo(function Skeleton({ frame, aspect, mirrored, width, height, bad }: Props) {
  if (!frame || !width || !height) return null;
  const at = referee.coverProject(aspect, width, height, mirrored);
  const pt = (s: (typeof SIDES)[number], p: Part) => {
    const l = frame.j[`${s}_${p}`];
    return l && l[3] >= referee.MIN_VISIBILITY ? at(l[0], l[1]) : null;
  };
  const tint = (...parts: Part[]) => (parts.every((p) => bad.includes(p)) ? color.red : color.mint);

  return (
    <Svg width={width} height={height} style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {SIDES.flatMap((s) => BONES.map(([a, b]) => {
        const p = pt(s, a), q = pt(s, b);
        return p && q ? <Line key={`${s}${a}${b}`} x1={p[0]} y1={p[1]} x2={q[0]} y2={q[1]} stroke={tint(a, b)} strokeWidth={4} strokeLinecap="round" /> : null;
      }))}
      {SIDES.flatMap((s) => PARTS.map((p) => {
        const c = pt(s, p);
        return c ? <Circle key={`${s}${p}`} cx={c[0]} cy={c[1]} r={6} fill={tint(p)} stroke="#000" strokeWidth={1.5} /> : null;
      }))}
    </Svg>
  );
});
