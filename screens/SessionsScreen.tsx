import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
} from 'react-native';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { Session } from '../types';
import * as storageService from '../services/storageService';

function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric',
  });
}

function formatDuration(startTime: number, endTime: number | null): string {
  if (!endTime) return 'In progress';
  const ms = endTime - startTime;
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return 'Just started';
}

export default function SessionsScreen() {
  const [sessions, setSessions] = useState<Session[]>([]);
  const navigation = useNavigation<any>();

  const refresh = useCallback(async () => {
    const data = await storageService.getSessions();
    setSessions(data);
  }, []);

  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Sessions</Text>

      <FlatList
        data={sessions}
        keyExtractor={item => item.id}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            No sessions yet. Start recording from the Home tab.
          </Text>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() =>
              navigation.navigate('SessionDetail', {
                sessionId: item.id,
                date: item.date,
              })
            }
          >
            <Text style={styles.dateText}>{formatDate(item.date)}</Text>
            <Text style={styles.durationText}>
              {formatDuration(item.startTime, item.endTime)}
            </Text>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1, backgroundColor: '#f8f9fb',
    paddingHorizontal: 20, paddingTop: 60,
  },
  title: {
    fontSize: 22, fontWeight: '700', color: '#111827',
    marginBottom: 20,
  },
  emptyText: {
    color: '#9ca3af', textAlign: 'center', marginTop: 40, lineHeight: 22,
  },
  card: {
    backgroundColor: '#fff', borderRadius: 12, padding: 16, marginBottom: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  dateText: { fontSize: 15, fontWeight: '600', color: '#111827', flex: 1 },
  durationText: { fontSize: 13, color: '#6b7280', marginLeft: 8 },
});
