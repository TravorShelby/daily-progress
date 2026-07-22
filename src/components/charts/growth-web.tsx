import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';

import { categoryOf, type CategoryKey } from '@/core/models';
import type { ProgressGraph } from '@/core/graph';
import { useTheme } from '@/hooks/use-theme';

/**
 * 成长星图(动态 + 可交互):把进步主题(节点)与共现(连线)画成一张缓慢旋转
 * 的星空。星越大 = 主题越常出现;连线越粗 = 两主题越常一起出现。
 *
 * - 布局:确定性力导向先把网「定型」,再用一道防重叠收尾,保证星点不挤成一坨;
 * - 动态:整图绕中心缓慢旋转(约 65 秒一圈)+ 星点轻微闪烁,选中时暂停;
 * - 交互:点击星点高亮它与相连主题、压暗其余,点空白处取消。
 */

const VW = 340;
const VH = 340;

/** 同步力导向,把节点布局到视图框内,返回与 graph.nodes 顺序对齐的基准坐标。 */
function settleLayout(graph: ProgressGraph): { x: number; y: number }[] {
  const n = graph.nodes.length;
  if (n === 0) return [];
  const cx = VW / 2;
  const cy = VH / 2;
  if (n === 1) return [{ x: cx, y: cy }];

  const idx = new Map(graph.nodes.map((nd, i) => [nd.id, i]));
  const px = new Array<number>(n);
  const py = new Array<number>(n);
  const r0 = Math.min(VW, VH) * 0.32;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    px[i] = cx + Math.cos(a) * r0;
    py[i] = cy + Math.sin(a) * r0;
  }

  const k = Math.sqrt((VW * VH) / n) * 0.95; // 理想边长(越大越疏)
  const edges = graph.edges.map((e) => ({ a: idx.get(e.source)!, b: idx.get(e.target)!, w: e.weight }));
  const dx = new Array<number>(n);
  const dy = new Array<number>(n);
  let temp = VW / 8;

  for (let it = 0; it < 300; it++) {
    for (let i = 0; i < n; i++) {
      dx[i] = 0;
      dy[i] = 0;
    }
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ddx = px[i] - px[j];
        let ddy = py[i] - py[j];
        const dist = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01;
        const rep = (k * k) / dist;
        ddx = (ddx / dist) * rep;
        ddy = (ddy / dist) * rep;
        dx[i] += ddx;
        dy[i] += ddy;
        dx[j] -= ddx;
        dy[j] -= ddy;
      }
    }
    for (const e of edges) {
      let ddx = px[e.a] - px[e.b];
      let ddy = py[e.a] - py[e.b];
      const dist = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01;
      const att = ((dist * dist) / k) * (1 + Math.log2(1 + e.w) * 0.4);
      ddx = (ddx / dist) * att;
      ddy = (ddy / dist) * att;
      dx[e.a] -= ddx;
      dy[e.a] -= ddy;
      dx[e.b] += ddx;
      dy[e.b] += ddy;
    }
    for (let i = 0; i < n; i++) {
      dx[i] += (cx - px[i]) * 0.03; // 较强向心力,避免不相连的簇飞太远
      dy[i] += (cy - py[i]) * 0.03;
    }
    for (let i = 0; i < n; i++) {
      const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 0.01;
      px[i] += (dx[i] / d) * Math.min(d, temp);
      py[i] += (dy[i] / d) * Math.min(d, temp);
    }
    temp *= 0.97;
  }

  // 居中、按「最大半径」缩放进一个圆内 —— 保证整图旋转时不会被边缘裁切
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += px[i];
    sumY += py[i];
  }
  const mx = sumX / n;
  const my = sumY / n;
  let maxR = 0.0001;
  for (let i = 0; i < n; i++) {
    const r = Math.sqrt((px[i] - mx) * (px[i] - mx) + (py[i] - my) * (py[i] - my));
    if (r > maxR) maxR = r;
  }
  const pad = 44; // 留给星点半径 + 文字标签
  const R = Math.min(VW, VH) / 2 - pad;
  const scale = R / maxR;
  const fx = new Array<number>(n);
  const fy = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    fx[i] = cx + (px[i] - mx) * scale;
    fy[i] = cy + (py[i] - my) * scale;
  }

  // 防重叠:按每个星点的实际半径,把挨得太近的强行推开(并收回圆内)。
  // 这是「挤成一坨」的根治 —— 力导向只管美观布局,这一步保证视觉上不重叠。
  const radii = graph.nodes.map((nd) => nodeRadius(nd.weight));
  for (let it = 0; it < 90; it++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ddx = fx[i] - fx[j];
        let ddy = fy[i] - fy[j];
        const d = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01;
        const min = radii[i] + radii[j] + 14; // 间隙,给文字标签留点呼吸
        if (d < min) {
          const push = (min - d) / 2;
          ddx = (ddx / d) * push;
          ddy = (ddy / d) * push;
          fx[i] += ddx;
          fy[i] += ddy;
          fx[j] -= ddx;
          fy[j] -= ddy;
        }
      }
    }
    // 收回圆内,避免推到画面外
    for (let i = 0; i < n; i++) {
      const ddx = fx[i] - cx;
      const ddy = fy[i] - cy;
      const d = Math.sqrt(ddx * ddx + ddy * ddy) || 0.01;
      if (d > R) {
        fx[i] = cx + (ddx / d) * R;
        fy[i] = cy + (ddy / d) * R;
      }
    }
  }
  return graph.nodes.map((_, i) => ({ x: fx[i], y: fy[i] }));
}

function nodeRadius(weight: number): number {
  // 封顶:一年累积下来高频主题也不会变成「巨无霸」挤掉别人
  return 5 + Math.min(Math.sqrt(weight) * 3.2, 13);
}

export function GrowthWeb({
  graph,
  selectedId,
  onSelect,
}: {
  graph: ProgressGraph;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const theme = useTheme();
  const base = useMemo(() => settleLayout(graph), [graph]);

  // 缓慢旋转的星空:整图绕中心慢慢转(约 65 秒一圈);选中主题时暂停,方便查看。
  const [, setTick] = useState(0);
  const raf = useRef<number | null>(null);
  const angle = useRef(0); // 当前旋转角(弧度)
  const tw = useRef(0); // 闪烁相位
  const selRef = useRef<string | null>(selectedId);
  selRef.current = selectedId;
  useEffect(() => {
    const loop = () => {
      if (selRef.current == null) angle.current += 0.0007; // 选中时暂停旋转(约 150 秒/圈)
      tw.current += 0.04;
      setTick((p) => (p + 1) % 1_000_000);
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, []);

  // 选中节点的相邻节点集合(用于高亮)
  const neighbors = useMemo(() => {
    if (!selectedId) return null;
    const set = new Set<string>([selectedId]);
    for (const e of graph.edges) {
      if (e.source === selectedId) set.add(e.target);
      else if (e.target === selectedId) set.add(e.source);
    }
    return set;
  }, [graph, selectedId]);

  if (graph.nodes.length === 0) return null;

  // 绕中心旋转每个基准坐标(文字本身保持水平,只是位置随之公转)
  const cx = VW / 2;
  const cy = VH / 2;
  const cos = Math.cos(angle.current);
  const sin = Math.sin(angle.current);
  const pos = (i: number) => {
    const b = base[i] ?? { x: cx, y: cy };
    const dx = b.x - cx;
    const dy = b.y - cy;
    return { x: cx + dx * cos - dy * sin, y: cy + dx * sin + dy * cos };
  };
  const idxOf = new Map(graph.nodes.map((nd, i) => [nd.id, i]));

  const maxEdgeW = graph.edges.reduce((m, e) => Math.max(m, e.weight), 1);
  const active = neighbors != null;
  // 标签:无选中时显示最显著的若干个;有选中时只显示选中+相邻,减少干扰
  const labelIds = new Set(
    active
      ? [...neighbors!]
      : graph.nodes.slice(0, Math.min(graph.nodes.length, 14)).map((n) => n.id),
  );

  return (
    <View>
      <Svg width="100%" height={VH} viewBox={`0 0 ${VW} ${VH}`}>
        {/* 背景:点击空白处取消选中 */}
        <Rect x={0} y={0} width={VW} height={VH} fill={theme.background} fillOpacity={0.001} onPress={() => onSelect(null)} />

        {graph.edges.map((e, i) => {
          const a = pos(idxOf.get(e.source)!);
          const b = pos(idxOf.get(e.target)!);
          const incident = active && (e.source === selectedId || e.target === selectedId);
          const dim = active && !incident;
          return (
            <Line
              key={`e${i}`}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              stroke={incident ? categoryOf(graph.nodes[idxOf.get(selectedId!)!].category as CategoryKey).color : theme.muted}
              strokeWidth={0.6 + (e.weight / maxEdgeW) * 2.4}
              strokeOpacity={dim ? 0.06 : 0.2 + (e.weight / maxEdgeW) * 0.4}
              strokeLinecap="round"
            />
          );
        })}

        {graph.nodes.map((nd, i) => {
          const p = pos(i);
          const color = categoryOf(nd.category as CategoryKey).color;
          const isSel = nd.id === selectedId;
          const dim = active && !neighbors!.has(nd.id);
          const r = nodeRadius(nd.weight) * (isSel ? 1.25 : 1);
          const twinkle = 0.82 + Math.sin(tw.current + i * 1.4) * 0.12; // 轻微闪烁
          return (
            <Circle
              key={`n${nd.id}`}
              cx={p.x}
              cy={p.y}
              r={r}
              fill={color}
              fillOpacity={dim ? 0.22 : twinkle}
              stroke={isSel ? color : theme.background}
              strokeWidth={isSel ? 2.5 : 1.5}
              strokeOpacity={isSel ? 0.5 : 1}
              onPress={() => onSelect(nd.id)}
            />
          );
        })}

        {/* 透明的大命中区,方便点中小星点 */}
        {graph.nodes.map((nd, i) => {
          const p = pos(i);
          return (
            <Circle
              key={`h${nd.id}`}
              cx={p.x}
              cy={p.y}
              r={Math.max(nodeRadius(nd.weight) + 10, 16)}
              fill={theme.background}
              fillOpacity={0.001}
              onPress={() => onSelect(nd.id)}
            />
          );
        })}

        {graph.nodes.map((nd, i) => {
          if (!labelIds.has(nd.id)) return null;
          const p = pos(i);
          const r = nodeRadius(nd.weight) * (nd.id === selectedId ? 1.25 : 1);
          const dim = active && !neighbors!.has(nd.id);
          return (
            <SvgText
              key={`t${nd.id}`}
              x={p.x}
              y={p.y + r + 11}
              fontSize={10}
              fontWeight="600"
              fill={theme.textSecondary}
              fillOpacity={dim ? 0.25 : 1}
              textAnchor="middle"
            >
              {nd.label}
            </SvgText>
          );
        })}
      </Svg>
    </View>
  );
}
