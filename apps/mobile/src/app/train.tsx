import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { formatSeconds, mock, type ExerciseGroup } from '@pr/core';
import { Screen } from '../components/Screen';
import { Heading } from '../components/Heading';
import { GlassCard } from '../components/GlassCard';
import { Chip } from '../components/Chip';
import { color, space, type } from '../theme';

const FILTERS: ('All' | ExerciseGroup)[] = ['All', 'Push', 'Pull', 'Legs', 'Core'];

export default function Train() {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const list = mock.exercises.filter((e) => filter === 'All' || e.group === filter);

  return (
    <Screen>
      <View style={{ gap: space.xs }}>
        <Heading text="Train" highlight="Train" />
        <Text style={type.small}>Home workouts, every rep watched by the AI referee.</Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {FILTERS.map((f) => (
          <Chip key={f} label={f} selected={f === filter} onPress={() => setFilter(f)} />
        ))}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
        {list.map((e) => (
          <Pressable key={e.id} accessibilityRole="button" accessibilityLabel={`${e.name}: start with the AI referee`}
            onPress={() => router.push(`/referee/${e.id}`)} style={({ pressed }) => ({ flexBasis: '47%', flexGrow: 1, opacity: pressed ? 0.85 : 1 })}>
          <GlassCard style={{ minHeight: 150, justifyContent: 'space-between', flex: 1 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={[type.label, { color: color.accent }]}>{e.group}</Text>
              <Ionicons name="shield-checkmark-outline" size={14} color={color.mint} accessibilityLabel="AI referee supported" />
            </View>
            <View>
              <Text style={type.h3}>{e.name}</Text>
              <Text style={type.small}>{e.level} · {e.muscle}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
              <Text style={type.small}>Your best</Text>
              <Text style={[type.number, { fontSize: 24, color: color.accent }]}>
                {e.unit === 'time' ? formatSeconds(e.best) : e.best}
              </Text>
            </View>
          </GlassCard>
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
