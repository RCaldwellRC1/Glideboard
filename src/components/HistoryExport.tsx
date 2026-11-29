import { useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { FileUp } from 'lucide-react-native';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import type { Workout } from '@/lib/workout/types';
import { useWorkoutStore } from '@/lib/workout/store';

export default function HistoryExport({ workouts }: { workouts: readonly Workout[] }) {
  const customExercises = useWorkoutStore(s => s.customExercises);
  const hasExportData = workouts.length > 0 || Object.values(customExercises).some(names => names.length > 0);
  const sharing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function exportHistory() {
    if (sharing.current || !hasExportData) return;
    sharing.current = true;
    setBusy(true);
    setMessage('');
    try {
      const directory = FileSystem.cacheDirectory;
      if (!directory || !(await Sharing.isAvailableAsync())) {
        setMessage('File sharing isn’t available on this device.');
        return;
      }
      const contents = JSON.stringify({ format: 'glideboard-workout-history', version: 2, workouts, customExercises });
      const uri = `${directory}Glideboard-Workout-History-${Date.now()}.json`;
      await FileSystem.writeAsStringAsync(uri, contents, { encoding: FileSystem.EncodingType.UTF8 });
      await Sharing.shareAsync(uri, { mimeType: 'application/json', dialogTitle: 'Save or share workout history' });
      setMessage('If you saved the file, open History → Import Workout History in the Glideboard web app.');
    } catch {
      setMessage('Couldn’t share workout history. Your workouts are still saved. Try again.');
    } finally {
      sharing.current = false;
      setBusy(false);
    }
  }

  if (Platform.OS !== 'android' || !hasExportData) return null;
  return (
    <View className="mx-4 mt-4 rounded-2xl border border-gray-800 bg-gray-900 px-4 py-3">
      <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy}
        onPress={exportHistory} className="min-h-[44px] flex-row items-center gap-3">
        <FileUp size={20} color="#fb923c" />
        <View className="flex-1">
          <Text className="text-base font-semibold text-white">{busy ? 'Preparing export…' : 'Export Workout History'}</Text>
          <Text className="text-sm text-gray-400">Save a private copy of your workouts and custom exercises for the Glideboard web app.</Text>
        </View>
      </Pressable>
      {!!message && <Text accessibilityLiveRegion="polite" className="mt-2 text-sm text-orange-200">{message}</Text>}
    </View>
  );
}
