import { useId } from 'react';
import Svg, { Defs, LinearGradient, Path, Polygon, Stop } from 'react-native-svg';
import { color } from '../theme';

/** Hexagon rank badge with stacked chevrons. Decorative: the rank name is always shown as text nearby. */
export function RankEmblem({ size = 120 }: { size?: number }) {
  // Unique per instance: on web, screens kept in the stack share one DOM, so a fixed id collides.
  const id = 'rank' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const fill = `url(#${id})`;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          {color.accentGradient.map((c, i) => (
            <Stop key={c} offset={i / (color.accentGradient.length - 1)} stopColor={c} />
          ))}
        </LinearGradient>
      </Defs>
      <Polygon points="50,4 90,27 90,73 50,96 10,73 10,27" fill="#121a35" stroke={fill} strokeWidth={4} />
      <Polygon points="50,16 80,33 80,67 50,84 20,67 20,33" fill="none" stroke={color.blue} strokeOpacity={0.5} strokeWidth={1.5} />
      {[34, 48, 62].map((y) => (
        <Path key={y} d={`M32 ${y + 10} L50 ${y} L68 ${y + 10}`} stroke={fill} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
}
