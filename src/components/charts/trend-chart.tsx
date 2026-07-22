import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { ThemedText } from '@/components/themed-text';
import { Brand } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

/** 进步分趋势折线/面积图。用 viewBox + width="100%" 自适应容器宽度。 */
export function TrendChart({
  data,
  height = 130,
}: {
  data: { date: string; score: number }[];
  height?: number;
}) {
  const theme = useTheme();
  const vw = 320;
  const padX = 6;
  const padY = 12;

  if (data.length === 0) return null;

  const n = data.length;
  const x = (i: number) => (n === 1 ? vw / 2 : padX + (i / (n - 1)) * (vw - padX * 2));
  const y = (score: number) => height - padY - (Math.max(0, Math.min(100, score)) / 100) * (height - padY * 2);

  const linePoints = data.map((d, i) => `${x(i)},${y(d.score)}`);
  const linePath = `M ${linePoints.join(' L ')}`;
  const areaPath = `${linePath} L ${x(n - 1)},${height} L ${x(0)},${height} Z`;

  return (
    <View>
      <Svg width="100%" height={height} viewBox={`0 0 ${vw} ${height}`}>
        <Path d={areaPath} fill={Brand.primary} fillOpacity={0.12} />
        <Path
          d={linePath}
          stroke={Brand.primary}
          strokeWidth={2.5}
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {n <= 14
          ? data.map((d, i) => (
              <Circle key={i} cx={x(i)} cy={y(d.score)} r={3} fill={Brand.primary} />
            ))
          : null}
      </Svg>
    </View>
  );
}
