import { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity,
  TextInput, Modal, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { useRoute, useFocusEffect } from '@react-navigation/native';
import { Utterance } from '../types';
import * as storageService from '../services/storageService';
import * as ttsService from '../services/ttsService';
import * as modalService from '../services/modalService';
import * as settingsService from '../services/settingsService';

function formatTime(ms: number): string {
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

export default function SessionDetailScreen() {
  const route = useRoute<any>();
  const { sessionId } = route.params as { sessionId: string };

  const [utterances, setUtterances] = useState<Utterance[]>([]);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [editingUtterance, setEditingUtterance] = useState<Utterance | null>(null);
  const [editText, setEditText] = useState('');
  const [reTranscribingId, setReTranscribingId] = useState<string | null>(null);
  const [transcribeConfigured, setTranscribeConfigured] = useState(false);

  const refresh = useCallback(async () => {
    const data = await storageService.getUtterancesBySession(sessionId);
    setUtterances(data);
  }, [sessionId]);

  useFocusEffect(useCallback(() => {
    refresh();
    Promise.all([settingsService.getModalTranscribeUrl(), settingsService.getModalKey()])
      .then(([url, key]) => setTranscribeConfigured(Boolean(url && key)));
  }, [refresh]));

  const handleSpeak = async (u: Utterance) => {
    const text = u.correctedTranscript ?? u.rawTranscript;
    setSpeakingId(u.id);
    try {
      await ttsService.speakText(text);
    } catch {
      Alert.alert('Error', 'TTS failed — add your OpenAI API key in the Settings tab');
    } finally {
      setSpeakingId(null);
    }
  };

  const handlePlayOriginal = async (u: Utterance) => {
    try {
      await ttsService.playAudioFile(u.chunkFilePath);
    } catch {
      Alert.alert('Error', 'Could not play audio file.');
    }
  };

  const handleToggleMom = async (u: Utterance) => {
    const newIsMom = !u.isMom;
    const newSpeaker = newIsMom ? 'Mom' : 'Caregiver';
    await storageService.updateSpeaker(u.id, newSpeaker, newIsMom);
    // Re-read so isMom flags are current before pairing
    const fresh = await storageService.getUtterancesBySession(sessionId);
    setUtterances(fresh);
    // Every caregiver response following a Mom utterance becomes a verbal training pair
    modalService.buildAndUploadVerbalPairs(fresh).catch(console.error);
  };

  const handleReTranscribe = async (u: Utterance) => {
    setReTranscribingId(u.id);
    try {
      const result = await modalService.transcribeUtterance(u);
      if (!result) {
        Alert.alert('Not available', 'Custom model is not configured or not ready yet.');
        return;
      }
      await storageService.updateCorrection(u.id, result);
      modalService.uploadPair(u, result, true).catch(console.error);
      refresh();
    } catch {
      Alert.alert('Error', 'Re-transcription failed.');
    } finally {
      setReTranscribingId(null);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingUtterance || editText.trim() === '') return;
    const text = editText.trim();
    await storageService.updateCorrection(editingUtterance.id, text);
    // Typed corrections are high-confidence training pairs
    modalService.uploadPair(editingUtterance, text, true).catch(console.error);
    setEditingUtterance(null);
    refresh();
  };

  return (
    <View style={styles.container}>
      <FlatList
        data={utterances}
        keyExtractor={item => item.id}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <Text style={styles.emptyText}>
            No utterances yet — transcription may still be processing (up to 5 minutes per chunk).
          </Text>
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.row}>
              <TouchableOpacity
                style={[styles.badge, item.isMom ? styles.momBadge : styles.caregiverBadge]}
                onPress={() => handleToggleMom(item)}
              >
                <Text style={styles.badgeText}>{item.speaker}</Text>
              </TouchableOpacity>
              <Text style={styles.timestamp}>
                {formatTime(item.startMs)} – {formatTime(item.endMs)}
              </Text>
              <Text style={styles.tapHint}>tap badge to toggle</Text>
            </View>

            <Text style={styles.transcript}>
              {item.correctedTranscript ?? item.rawTranscript}
            </Text>

            {item.correctedTranscript !== null && (
              <Text style={styles.correctedLabel}>✓ Corrected</Text>
            )}

            <View style={styles.actions}>
              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => handlePlayOriginal(item)}
              >
                <Text style={styles.actionText}>▶ Original</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => handleSpeak(item)}
                disabled={speakingId === item.id}
              >
                <Text style={styles.actionText}>
                  {speakingId === item.id ? '…' : '🔊 Clear voice'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtn}
                onPress={() => {
                  setEditText(item.correctedTranscript ?? item.rawTranscript);
                  setEditingUtterance(item);
                }}
              >
                <Text style={styles.actionText}>✏ Correct</Text>
              </TouchableOpacity>

              {transcribeConfigured && (
                <TouchableOpacity
                  style={[styles.actionBtn, reTranscribingId === item.id && styles.actionBtnDisabled]}
                  onPress={() => handleReTranscribe(item)}
                  disabled={reTranscribingId === item.id}
                >
                  <Text style={styles.actionText}>
                    {reTranscribingId === item.id ? '…' : '🤖 Re-transcribe'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      />

      {/* Edit/correction modal */}
      <Modal
        visible={editingUtterance !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setEditingUtterance(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.modalOverlay}
        >
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Correct transcript</Text>
            <Text style={styles.modalSubtitle}>
              This correction becomes training data for the custom model.
            </Text>
            <TextInput
              style={styles.textInput}
              value={editText}
              onChangeText={setEditText}
              multiline
              autoFocus
              placeholder="Type what was actually said…"
            />
            <View style={styles.modalActions}>
              <TouchableOpacity onPress={() => setEditingUtterance(null)}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.saveBtn} onPress={handleSaveEdit}>
                <Text style={styles.saveText}>Save correction</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f9fb', padding: 16, paddingTop: 8 },
  emptyText: {
    color: '#9ca3af', textAlign: 'center',
    marginTop: 40, lineHeight: 22,
  },
  card: {
    backgroundColor: '#fff', borderRadius: 12, padding: 14, marginBottom: 10,
    shadowColor: '#000', shadowOpacity: 0.05, shadowRadius: 4, elevation: 2,
  },
  row: {
    flexDirection: 'row', alignItems: 'center',
    marginBottom: 8, gap: 8, flexWrap: 'wrap',
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  momBadge: { backgroundColor: '#dbeafe' },
  caregiverBadge: { backgroundColor: '#dcfce7' },
  badgeText: { fontSize: 12, fontWeight: '600', color: '#1e40af' },
  timestamp: { fontSize: 11, color: '#9ca3af' },
  tapHint: { fontSize: 10, color: '#d1d5db', marginLeft: 'auto' },
  transcript: { fontSize: 15, color: '#111827', lineHeight: 22, marginBottom: 8 },
  correctedLabel: { fontSize: 11, color: '#16a34a', marginBottom: 8 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  actionBtn: {
    backgroundColor: '#f3f4f6', paddingHorizontal: 12,
    paddingVertical: 6, borderRadius: 8,
  },
  actionBtnDisabled: { opacity: 0.5 },
  actionText: { fontSize: 13, color: '#374151' },
  modalOverlay: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end',
  },
  modal: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 24, paddingBottom: 40,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  modalSubtitle: { fontSize: 13, color: '#6b7280', marginBottom: 16 },
  textInput: {
    borderWidth: 1, borderColor: '#e5e7eb', borderRadius: 8, padding: 12,
    fontSize: 15, minHeight: 100, textAlignVertical: 'top', marginBottom: 16,
  },
  modalActions: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  cancelText: { color: '#6b7280', fontSize: 16 },
  saveBtn: {
    backgroundColor: '#2563eb', paddingHorizontal: 24,
    paddingVertical: 10, borderRadius: 8,
  },
  saveText: { color: '#fff', fontWeight: '700' },
});
