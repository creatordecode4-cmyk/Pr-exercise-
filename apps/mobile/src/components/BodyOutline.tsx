// "Fit your body in here": a side-on outline over the camera, in the space above the card. Dashed white until the body
// is in the picture and side-on, then solid green. A guide only: nothing checks that you match it exactly.
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { color, space } from '../theme';

// Side view, facing left. One closed line each (no mask, no filter): cheap to draw, and drawn once.
const STANDING = { box: '20 0 60 252', d: 'M38.1 129.1 L42.4 131.8 L43.2 133.9 L45 180.8 L50.8 231.2 L49 233.4 L34.2 236.4 L32.4 238.2 L32.1 240.7 L33.2 242.9 L35.5 244 L58.1 243.9 L61.3 242.2 L63 238.6 L62.4 234.9 L63 232 L63 180.4 L68.3 135.1 L69.9 129.3 L68 91.8 L69 56 L67.3 49.3 L61.5 43.1 L60.1 34.5 L64.7 25 L64.9 20.6 L63.9 16.3 L61.6 12.5 L58.4 9.6 L51.4 7.1 L45.6 7.7 L40.4 10.4 L36.7 15 L35.1 20.6 L35.3 25 L37.5 30.3 L40.5 33.6 L45.2 36.4 L46 38 L45.9 44.9 L42.1 50.6 L41 55.9 L44 92.1 L43.6 98.7 L37 125.6 Z' };
const FLOOR = { box: '4 6 242 106', d: 'M25.3 39.9 L32.5 38.5 L46.7 47.3 L54 55.7 L54.9 96.4 L53.2 98.4 L45.3 99.6 L43.5 100.6 L42.6 104 L45.3 106.4 L60.5 106.5 L62.5 105.7 L64 104.1 L65 98.4 L66 74.4 L68.1 59.8 L70.4 57.9 L95.8 61.8 L133.4 70.7 L138.9 70.9 L184.3 80.3 L226.2 90.3 L227.8 92.7 L226.1 102.8 L227.2 104.9 L229.3 105.9 L231.6 105.7 L233.5 103.9 L238.9 89 L238.4 85.6 L234.2 80.9 L145.2 48.5 L139.8 45.6 L100.5 38.2 L62.7 28.3 L57.3 28.3 L50.8 30.3 L38.8 26.7 L35.7 18.3 L30.5 13.6 L24.1 12 L17.5 13.6 L13.2 17.1 L10.6 21.9 L10.1 27.3 L11.6 32.5 L15.1 36.8 L19.9 39.4 Z' };

// Push-up from the front: head, shoulders and arms down to the hands, and the legs behind, between the arms.
const FRONT = { box: '0 0 200 160', d: 'M100 10 A17 17 0 1 1 99.9 10 Z M66 48 Q100 40 134 48 Q146 52 150 66 L160 100 L158 146 Q150 154 142 146 L142 104 L130 78 L124 96 H76 L70 78 L58 104 L58 146 Q50 154 42 146 L40 100 L50 66 Q54 52 66 48 Z M80 100 H98 L97 128 H84 Z M102 100 H120 L116 128 H103 Z' };

export function BodyOutline({ floor, front, good }: { floor: boolean; front?: boolean; good: boolean }) {
  const { box, d } = front ? FRONT : floor ? FLOOR : STANDING;
  const line = good ? color.mint : '#fff';
  return (
    <View testID="body-outline" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      // Between the top bar and the card (30% of the screen at most, plus its margin).
      style={[StyleSheet.absoluteFill, { top: 112, bottom: '34%', left: space.lg, right: space.lg }]}>
      <Svg width="100%" height="100%" viewBox={box} preserveAspectRatio="xMidYMid meet">
        {/* A dark line under the light one: readable over any video. */}
        <Path d={d} stroke="#000" strokeOpacity={0.5} strokeWidth={4} strokeLinejoin="round" fill={line} fillOpacity={0.08} />
        <Path d={d} stroke={line} strokeWidth={2} strokeDasharray={good ? undefined : '6 4'} strokeLinejoin="round" fill="none" />
      </Svg>
    </View>
  );
}
