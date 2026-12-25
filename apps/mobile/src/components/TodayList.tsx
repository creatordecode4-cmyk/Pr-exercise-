// Today's exercises and targets from the level plan. One list for Train, Home and the onboarding summary.
import { Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { exerciseMet, targetText, type LevelDay, type PlanResults } from '@pr/core';
import { color, font, space, type } from '../theme';

/** `results`: today's ticked sets; an exercise gets a tick when they reach its target. */
export function TodayList({ day, results }: { day: LevelDay; results?: PlanResults }) {
  return (
    <View>
      {day.exercises.map((ex) => {
        const done = exerciseMet(ex, results?.[ex.key]);
        return (
          <View key={ex.key} accessible accessibilityLabel={`${ex.name}, target ${targetText(ex)}${done ? ', target reached' : ''}`}
            style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 36 }}>
            <Ionicons name={done ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={done ? color.mint : color.muted} />
            <Text style={[type.body, { flex: 1 }]}>{ex.name}</Text>
            <Text style={[type.body, { fontFamily: font.bodyBold, flexShrink: 0 }]}>{targetText(ex)}</Text>
          </View>
        );
      })}
    </View>
  );
}
