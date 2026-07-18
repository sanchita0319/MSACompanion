import { useState, useCallback } from 'react';
import {
  View, Text, StyleSheet, TextInput, TouchableOpacity,
  ScrollView, Alert, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as settingsService from '../services/settingsService';
import { flushOfflineQueue } from '../services/modalService';

type FieldKey = keyof settingsService.AppSettings;

const FIELDS: { key: FieldKey; label: string; placeholder: string; sensitive: boolean }[] = [
  { key: 'assemblyaiKey',      label: 'AssemblyAI Key',      placeholder: 'Enter AssemblyAI API key…',      sensitive: true  },
  { key: 'openaiKey',          label: 'OpenAI Key',           placeholder: 'Enter OpenAI API key…',          sensitive: true  },
  { key: 'modalApiUrl',        label: 'Modal API URL',        placeholder: 'https://…modal.run',             sensitive: false },
  { key: 'modalTranscribeUrl', label: 'Modal Transcribe URL', placeholder: 'https://…modal.run/transcribe',  sensitive: false },
  { key: 'modalKey',           label: 'Modal Auth Key',       placeholder: 'Enter Modal secret key…',        sensitive: true  },
];

export default function SettingsScreen() {
  const [values, setValues] = useState<settingsService.AppSettings>({
    assemblyaiKey: '', openaiKey: '', modalApiUrl: '', modalTranscribeUrl: '', modalKey: '',
  });
  const [hidden, setHidden] = useState<Record<FieldKey, boolean>>({
    assemblyaiKey: true, openaiKey: true, modalApiUrl: false, modalTranscribeUrl: false, modalKey: true,
  });
  const [saving, setSaving] = useState(false);
  const [flushing, setFlushing] = useState(false);

  useFocusEffect(useCallback(() => {
    settingsService.getAllSettings().then(setValues);
  }, []));

  const handleSave = async () => {
    setSaving(true);
    try {
      await settingsService.saveSettings(values);
      Alert.alert('Saved', 'Settings saved successfully.');
    } catch {
      Alert.alert('Error', 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleFlushQueue = async () => {
    setFlushing(true);
    try {
      await flushOfflineQueue();
      Alert.alert('Done', 'Offline queue flushed — any queued training pairs have been retried.');
    } catch {
      Alert.alert('Error', 'Could not flush queue.');
    } finally {
      setFlushing(false);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.title}>Settings</Text>
      <Text style={styles.subtitle}>
        API keys are stored on this device only and sent exclusively to their respective services.
      </Text>

      {FIELDS.map(field => (
        <View key={field.key} style={styles.fieldGroup}>
          <Text style={styles.label}>{field.label}</Text>
          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={values[field.key]}
              onChangeText={text => setValues(prev => ({ ...prev, [field.key]: text }))}
              placeholder={field.placeholder}
              placeholderTextColor="#9ca3af"
              secureTextEntry={field.sensitive && hidden[field.key]}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {field.sensitive && (
              <TouchableOpacity
                style={styles.eyeBtn}
                onPress={() => setHidden(prev => ({ ...prev, [field.key]: !prev[field.key] }))}
              >
                <Text style={styles.eyeText}>{hidden[field.key] ? '👁' : '🙈'}</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      ))}

      <TouchableOpacity style={styles.saveBtn} onPress={handleSave} disabled={saving}>
        {saving
          ? <ActivityIndicator color="#fff" />
          : <Text style={styles.saveBtnText}>Save settings</Text>
        }
      </TouchableOpacity>

      <View style={styles.divider} />

      <Text style={styles.sectionTitle}>Offline queue</Text>
      <Text style={styles.sectionDesc}>
        Training pairs that failed to upload while offline are queued here and retried automatically on next launch.
        Tap below to retry immediately.
      </Text>
      <TouchableOpacity style={styles.flushBtn} onPress={handleFlushQueue} disabled={flushing}>
        {flushing
          ? <ActivityIndicator color="#2563eb" />
          : <Text style={styles.flushBtnText}>Retry queued uploads now</Text>
        }
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8f9fb' },
  content: { padding: 20, paddingTop: 16, paddingBottom: 60 },
  title: { fontSize: 22, fontWeight: '700', color: '#111827', marginBottom: 8 },
  subtitle: { fontSize: 13, color: '#6b7280', marginBottom: 24, lineHeight: 20 },
  fieldGroup: { marginBottom: 20 },
  label: { fontSize: 13, fontWeight: '600', color: '#374151', marginBottom: 6 },
  inputRow: { flexDirection: 'row', alignItems: 'center' },
  input: {
    flex: 1, backgroundColor: '#fff', borderWidth: 1, borderColor: '#e5e7eb',
    borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, color: '#111827',
  },
  eyeBtn: { paddingHorizontal: 10, paddingVertical: 10 },
  eyeText: { fontSize: 18 },
  saveBtn: {
    backgroundColor: '#2563eb', paddingVertical: 14,
    borderRadius: 10, alignItems: 'center', marginTop: 8,
  },
  saveBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  divider: { height: 1, backgroundColor: '#e5e7eb', marginVertical: 28 },
  sectionTitle: { fontSize: 16, fontWeight: '600', color: '#111827', marginBottom: 6 },
  sectionDesc: { fontSize: 13, color: '#6b7280', marginBottom: 16, lineHeight: 20 },
  flushBtn: {
    borderWidth: 1.5, borderColor: '#2563eb', paddingVertical: 12,
    borderRadius: 10, alignItems: 'center',
  },
  flushBtnText: { color: '#2563eb', fontSize: 15, fontWeight: '600' },
});
