import { useRef, type ReactNode } from 'react';
import { Animated, Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

type Props = Omit<PressableProps, 'style' | 'children'> & {
  children: ReactNode;
  /** The touch box in its row (flex, margins). */
  style?: StyleProp<ViewStyle>;
  /** The part that shrinks. */
  inner?: StyleProp<ViewStyle>;
};

/** A Pressable that shrinks a little under the finger. The touch box itself keeps its size, so an edge tap still counts. */
export function PressScale({ children, style, inner, onPressIn, onPressOut, ...rest }: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (toValue: number) => Animated.spring(scale, { toValue, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  return (
    <Pressable {...rest} style={style}
      onPressIn={(e) => { to(0.96); onPressIn?.(e); }}
      onPressOut={(e) => { to(1); onPressOut?.(e); }}>
      <Animated.View style={[inner, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}
