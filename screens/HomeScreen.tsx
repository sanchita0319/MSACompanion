import React, { useState, useEffect, useCallback } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity,
  FlatList, Alert, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Utterance } from '../types';
import * as audioService from '../services/audioService';
import * as storageService from '../services/storageService';
import * as ttsService from '../services/ttsService';
import * as modalService from '../services/modalService';

export default function HomeScreen() {
  const [isRecording, setIsRecording] = useState(false);
  const [recentUtterances, setRecentUtterances] = useState<Utterance[]>([]);
  const [totalToday, setTotalToday] = useState(0);
  const [loading, setLoading] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [modelStatus, setModelStatus] = useState<{
    pair_count: number;
    model_ready: boolean;
    next_training_at: number;
    pairs_to_go: number;
  } | null>(null);

  const refreshUtterances = useCallback(async () => {
    const utterances = await storageService.getTodaysUtterances();
    setRecentUtterances(utterances.slice(0, 10));
    setTotalToday(utterances.length);
  }, []);

  const refreshModelStatus = useCallback(() => {
    modalService.getStatus().then(setModelStatus).catch(() => {});
  }, []);

  useEffect(() => {
    audioService.setNewUtterancesCallback(refreshUtterances);
    refreshUtterances();
    const interval = setInterval(refreshUtterances, 30_000);
    return () => clearInterval(interval);
  }, [refreshUtterances]);

  useFocusEffect(useCallback(() => {
    refreshModelStatus();
    const interval = setInterval(refreshModelStatus, 60_000);
    return () => clearInterval(interval);
  }, [refreshModelStatus]));

  const handleToggleRecording = async () => {
    setLoading(true);
    try {
      if (isRecording) {
        await audioService.stopSession();
        setIsRecording(false);
      } else {
        await audioService.startSession();
        setIsRecording(true);
      }
    } catch (error: any) {
      Alert.alert('Error', error.message ?? 'Could not start/stop recording.');
    } finally {
      setLoading(false);
    }
  };

  const handleSpeak = async (utterance: Utterance) => {
    const text = utterance.correctedTranscript ?? utterance.rawTranscript;
    setSpeakingId(utterance.id);
    try {
      await ttsService.speakText(text);
    } catch {
      Alert.alert('Error', 'TTS failed — add your OpenAI API key in the Settings tab');
    } finally {
      setSpeakingId(null);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>MSA Companion</Text>

      <View style={[styles.statusCircle, isRecording ? styles.activeCircle : styles.idleCircle]}>
        <Text style={styles.statusIcon}>{isRecording ? '🎙' : '⏸'}</Text>
      </View>

      <Text style={styles.statusLabel}>
        {isRecording ? 'Recording all day…' : 'Not recording'}
      </Text>

      <Text style={styles.counter}>
        {totalToday} utterances captured today
      </Text>

      {modelStatus && (
        <View style={[styles.modelBanner, modelStatus.model_ready ? styles.modelBannerReady : styles.modelBannerTraining]}>
          <Text style={[styles.modelBannerText, modelStatus.model_ready ? styles.modelBannerTextReady : styles.modelBannerTextTraining]}>
            {modelStatus.model_ready
              ? `Custom model active (${modelStatus.pair_count} pairs)`
              : `Training: ${modelStatus.pair_count} / ${modelStatus.next_training_at} pairs`}
          </Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.button, isRecording ? styles.stopButton : styles.startButton]}
        onPress={handleToggleRecording}
        disabled={loading}
      >
        {loading
          ? <ActivityIndicator color="#fff" />
          : <Text style={styles.buttonText}>
              {isRecording ? 'Stop Recording' : 'Start Recording'}
            </Text>
        }
      </TouchableOpacity>

      <Text style={styles.sectionTitle}>Recent utterances</Text>

      <FlatList
        data={recentUtterances}
        keyExtractor={item => item.id}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            {isRecording
              ? 'Listening… transcripts appear here after each 3-minute chunk'
              : 'Tap Start Recording to begin capturing conversations'}
          </Text>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <View style={[styles.badge, item.isMom ? styles.momBadge : styles.caregiverBadge]}>
                <Text style={styles.badgeText}>{item.speaker}</Text>
              </View>
              <TouchableOpacity
                style={styles.speakBtn}
                onPress={() => handleSpeak(item)}
                disabled={speakingId === item.id}
              >
                <Text style={styles.speakBtnText}>
                  {speakingId === item.id ? '…' : '🔊 Read clearly'}
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.transcript}>
              {item.correctedTranscript ?? item.rawTranscript}
            </Text>
          </View>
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
    textAlign: 'center', marginBottom: 24,
  },
  statusCircle: {
    width: 100, height: 100, borderRadius: 50,
    alignSelf: 'center', alignItems: 'center', justifyContent: 'center',
    marginBottom: 12,
  },
  activeCircle: { backgroundColor: '#fee2e2' },
  idleCircle: { backgroundColor: '#e5e7eb' },
  statusIcon: { fontSize: 42 },
  statusLabel: {
    fontSize: 18, fontWeight: '600', color: '#111827',
    textAlign: 'center', marginBottom: 4,
  },
  counter: {
    fontSize: 14, color: '#6b7280',
    textAlign: 'center', marginBottom: 24,
  },
  modelBanner: {
    borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12,
    marginBottom: 16, alignItems: 'center',
  },
  modelBannerReady: { backgroundColor: '#dcfce7' },
  modelBannerTraining: { backgroundColor: '#fef3c7' },
  modelBannerText: { fontSize: 13, fontWeight: '600' },
  modelBannerTextReady: { color: '#15803d' },
  modelBannerTextTraining: { color: '#92400e' },
  button: {
    paddingVertical: 16, borderRadius: 12,
    alignItems: 'center', marginBottom: 32,
  },
  startButton: { backgroundColor: '#2563eb' },
  stopButton: { backgroundColor: '#dc2626' },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  sectionTitle: {
    fontSize: 15, fontWeight: '600', color: '#374151', marginBottom: 12,
  },
  emptyText: {
    color: '#9ca3af', textAlign: 'center',
    marginTop: 20, lineHeight: 22,
  },
  card: {
    backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  cardHeader: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', marginBottom: 8,
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  momBadge: { backgroundColor: '#dbeafe' },
  caregiverBadge: { backgroundColor: '#dcfce7' },
  badgeText: { fontSize: 12, fontWeight: '600', color: '#1e40af' },
  speakBtn: {
    backgroundColor: '#f3f4f6', paddingHorizontal: 10,
    paddingVertical: 4, borderRadius: 8,
  },
  speakBtnText: { fontSize: 12, color: '#374151' },
  transcript: { fontSize: 15, color: '#111827', lineHeight: 22 },
});
