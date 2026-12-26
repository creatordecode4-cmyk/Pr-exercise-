// Where the phone goes, seen from above: your side faces the phone, 2-2.5 m away. From above on purpose: a side view
// (phone left, body right on one floor line) looks like the phone belongs in front of your head, and front-on counts 0.
import Svg, { Circle, Ellipse, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { View } from 'react-native';
import { color, font } from '../theme';

/** standing: squats, pull-ups, lunges... (phone on a low stand); otherwise on the floor (push-ups, plank). */
export function SideOnDrawing({ standing }: { standing: boolean }) {
  const ink = color.text;
  return (
    <View accessible accessibilityRole="image" style={{ alignItems: 'center' }}
      accessibilityLabel={`Drawing seen from above: ${standing ? 'you stand' : 'the phone is on the floor, you lie'} with your side to the phone, 2 to 2.5 metres away`}>
      <Svg width={280} height={132} viewBox="0 0 280 132">
        {/* what the camera sees */}
        <Path d="M140 112 L40 8 H240 Z" fill={color.accent} opacity={0.12} />
        {standing ? (
          // shoulders in line with the phone, looking to the left
          <G>
            <Ellipse cx={140} cy={28} rx={9} ry={22} fill={ink} />
            <Circle cx={136} cy={28} r={10} fill={ink} stroke={color.accent} strokeWidth={2} />
            <Path d="M118 28 H92 M99 21 L92 28 L99 35" stroke={ink} strokeWidth={2.5} fill="none" strokeLinecap="round" />
          </G>
        ) : (
          // head left, feet right, across the picture
          <G>
            <Circle cx={72} cy={28} r={10} fill={ink} />
            <Rect x={85} y={18} width={52} height={20} rx={9} fill={ink} />
            <Path d="M94 20 L88 8 M94 36 L88 48" stroke={ink} strokeWidth={6} strokeLinecap="round" />
            <Path d="M134 24 H204 M134 32 H204" stroke={ink} strokeWidth={6} strokeLinecap="round" />
          </G>
        )}
        <Line x1={140} y1={56} x2={140} y2={104} stroke={color.muted} strokeWidth={2} strokeDasharray="5 5" />
        <SvgText x={150} y={84} fill={ink} fontSize={14} fontFamily={font.bodyBold}>2–2.5 m</SvgText>
        <Rect x={122} y={110} width={36} height={12} rx={3} fill={color.accent} />
        <SvgText x={166} y={121} fill={ink} fontSize={13} fontFamily={font.bodyBold}>{standing ? 'Phone' : 'Phone on the floor'}</SvgText>
      </Svg>
    </View>
  );
}

/** Push-ups vs a BOT, seen from above: the phone in front of your head, raised, about 2 m away. */
export function FrontDrawing() {
  const ink = color.text;
  return (
    <View accessible accessibilityRole="image" style={{ alignItems: 'center' }}
      accessibilityLabel="Drawing seen from above: the phone is in front of your head, about 2 metres away, raised on a chair or a box">
      <Svg width={280} height={96} viewBox="0 0 280 96">
        <Path d="M44 48 L272 6 V90 Z" fill={color.accent} opacity={0.12} />
        <Rect x={14} y={24} width={30} height={48} rx={4} stroke={color.muted} strokeWidth={2} fill="none" />
        <Rect x={32} y={34} width={10} height={28} rx={3} fill={color.accent} />
        <Line x1={50} y1={48} x2={116} y2={48} stroke={color.muted} strokeWidth={2} strokeDasharray="5 5" />
        <SvgText x={66} y={40} fill={ink} fontSize={14} fontFamily={font.bodyBold}>2 m</SvgText>
        {/* head towards the phone, feet to the right */}
        <Circle cx={132} cy={48} r={10} fill={ink} />
        <Rect x={145} y={36} width={50} height={24} rx={10} fill={ink} />
        <Path d="M152 38 L144 22 M152 58 L144 74" stroke={ink} strokeWidth={6} strokeLinecap="round" />
        <Path d="M192 43 H258 M192 53 H258" stroke={ink} strokeWidth={6} strokeLinecap="round" />
        <SvgText x={4} y={90} fill={ink} fontSize={13} fontFamily={font.bodyBold}>Phone, raised</SvgText>
      </Svg>
    </View>
  );
}
