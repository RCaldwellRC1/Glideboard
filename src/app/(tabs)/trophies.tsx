import React, { useMemo, useEffect, useState, useRef, useCallback } from 'react';
import { View, Text, ScrollView, Pressable, StyleSheet } from 'react-native';
// Remove SVG to prevent 'Svg doesn't exist' native crashes on this hardware
// import Svg, { Rect } from 'react-native-svg';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withRepeat,
  withSequence,
  withTiming,
  cancelAnimation,
  FadeIn,
  ZoomIn,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Trophy, Target, Flame, TrendingUp, ChevronDown, ChevronRight, Ribbon, Medal, Crown, Clock, Sparkles, Star, X, LayoutPanelLeft } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Image } from 'expo-image';
import * as Haptics from 'expo-haptics';
import {
  useWorkoutStore,
  formatTrophyDate,
  calculateCurrentStreak,
  getExercisePRDate,
  getFirstWorkoutDate,
  getRepMilestoneProgress,
  getSessionsInWindowDate,
  getStreakEarnedDate,
  getWeeklyStreakEarnedDate,
  CATEGORY_COLORS,
} from '@/lib/workout';
import { useSettingsStore, useTextScaleSubscription, useTheme } from '@/lib/settings';
import { useCoachStore, medalTierForIndex, MEDAL_LABELS, MEDAL_COLORS, COACH_PROGRAMS, getProgramProgress, type CoachProgram } from '@/lib/coach';
import { remoteLog } from '@/lib/remoteLog';
import { PRChartModal } from '@/components/PRChartModal';

interface TrophyCardProps {
  icon: 'trophy' | 'target' | 'flame' | 'trending';
  title: React.ReactNode;
  description: string;
  earned: boolean;
  isLarge: boolean;
  // When earned, the date it was achieved (e.g. "Mar 12, 2026"). Shown in
  // orange under the description so users can see when they hit each milestone.
  dateLabel?: string | null;
  accentColor?: string;
  celebrationLevel?: number;
  onPress?: () => void;
  isSelectable?: boolean;
}

function TrophyCard({ icon, title, description, earned, isLarge, dateLabel, accentColor, onPress, isSelectable }: TrophyCardProps) {
  const theme = useTheme();
  const earnedColor = accentColor ?? '#f97316';
  const IconComponent = {
    trophy: Trophy,
    target: Target,
    flame: Flame,
    trending: TrendingUp,
  }[icon];

  const content = (
    <View
      style={{ backgroundColor: earned ? theme.card : `${theme.card}88`, borderColor: earned ? earnedColor : theme.border, minHeight: isLarge ? 140 : 130 }}
      className={`flex-1 m-1.5 rounded-2xl p-3 items-center ${earned ? 'border-2' : 'border'}`}
    >
      <View
        className={`rounded-xl items-center justify-center mb-2 ${isLarge ? 'w-12 h-12' : 'w-10 h-10'}`}
        style={{ backgroundColor: earned ? `${earnedColor}22` : theme.background }}
      >
        <IconComponent size={isLarge ? 24 : 20} color={earned ? earnedColor : theme.subText} />
      </View>
      <Text
        style={{ color: earned ? theme.text : theme.subText }}
        className={`font-semibold text-center ${isLarge ? 'text-base' : 'text-sm'}`}
        numberOfLines={2}
      >
        {title}
      </Text>
      <Text
        style={{ color: earned ? theme.subText : `${theme.subText}88` }}
        className={`text-center mt-1 ${isLarge ? 'text-sm' : 'text-xs'}`}
        numberOfLines={2}
      >
        {description}
      </Text>
      {dateLabel ? (
        <Text
          style={{ color: earned ? earnedColor : theme.subText }}
          className="font-medium text-center mt-1 text-[10px]"
          numberOfLines={3}
        >
          {dateLabel}
        </Text>
      ) : null}

      {isSelectable && (
        <View className="mt-1.5 flex-row items-center">
          <Sparkles size={10} color={earned ? earnedColor : "#4b5563"} />
          <Text style={{ color: earned ? earnedColor : '#4b5563' }} className="text-[10px] font-bold ml-1 uppercase">
            {earned ? 'Share' : 'Goal'}
          </Text>
        </View>
      )}
    </View>
  );

  if (onPress) {
    return (
      <Pressable onPress={onPress} className="flex-1 active:opacity-80">
        {content}
      </Pressable>
    );
  }

  return content;
}

const REP_MILESTONE_TIERS = [
  { reps: 50000, title: 'MILESTONE', caption: 'HALFWAY TO THE SUMMIT', colors: ['#38200f', '#17100c'] as const },
  { reps: 60000, title: 'VETERAN', caption: 'A RARE LEVEL OF CONSISTENCY', colors: ['#3b1d0b', '#17100c'] as const },
  { reps: 70000, title: 'ELITE', caption: 'BUILT REP BY REP', colors: ['#40200a', '#17100c'] as const },
  { reps: 80000, title: 'MASTER', caption: 'THE SUMMIT IS IN SIGHT', colors: ['#482407', '#17100c'] as const },
  { reps: 90000, title: 'LEGEND', caption: 'ONE FINAL PUSH TO 100,000', colors: ['#542907', '#17100c'] as const },
];
const REP_COMPLETION_NAMES = ['First Completion', 'Second Time', 'Third Time', 'Fourth Time', 'Fifth Time', 'Sixth Time', 'Seventh Time', 'Eighth Time', 'Ninth Time', 'Tenth Time'];

function repMilestoneDateLabel(dates: Date[], earned: boolean): string | null {
  if (dates.length === 0) return null;
  if (!earned) return `First earned: ${formatTrophyDate(dates[0])}`;

  const visibleDates = dates.length <= 2
    ? dates.map((date, index) => `Lap ${index + 1}: ${formatTrophyDate(date)}`)
    : [
        `Lap 1: ${formatTrophyDate(dates[0])}`,
        `Lap 2: ${formatTrophyDate(dates[1])}`,
        `Lap ${dates.length}: ${formatTrophyDate(dates[dates.length - 1])}`,
      ];
  return visibleDates.join('  ·  ');
}

function RepMilestoneCard({
  reps,
  dates,
  earned,
  currentLap,
  isLarge,
  onPress,
}: {
  reps: number;
  dates: Date[];
  earned: boolean;
  currentLap: number;
  isLarge: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const tier = REP_MILESTONE_TIERS.find(item => item.reps === reps);
  const isSilver = currentLap > 1;
  const accent = earned ? (isSilver ? '#8792A0' : '#f97316') : theme.subText;
  const baseColors = earned
    ? (isSilver ? ['#313943', '#11151a'] as const : tier?.colors ?? ['#38200f', '#17100c'] as const)
    : [theme.card, theme.card] as const;
  const historyLabel = repMilestoneDateLabel(dates, earned);

  return (
    <Pressable onPress={onPress} className="active:opacity-85" style={{ marginVertical: 5 }}>
      <LinearGradient
        colors={baseColors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          minHeight: isLarge ? 142 : 126,
          borderRadius: 18,
          borderWidth: earned ? 2 : 1,
          borderColor: earned ? accent : theme.border,
          padding: isLarge ? 18 : 16,
          justifyContent: 'center',
          overflow: 'hidden',
          shadowColor: accent,
          shadowOpacity: earned && reps >= 80000 ? 0.25 : 0,
          shadowRadius: 18,
          elevation: earned && reps >= 80000 ? 5 : 0,
        }}
      >
        {earned && reps >= 70000 && (
          <View pointerEvents="none" style={{ position: 'absolute', right: 18, top: 16, opacity: 0.22 }}>
            <Sparkles size={isLarge ? 34 : 28} color={accent} />
          </View>
        )}
        <View className="flex-row items-center">
          <View
            style={{ width: isLarge ? 60 : 54, height: isLarge ? 60 : 54, borderRadius: 30, backgroundColor: earned ? `${accent}22` : theme.background, borderColor: earned ? `${accent}99` : theme.border }}
            className="items-center justify-center border"
          >
            <Trophy size={isLarge ? 30 : 26} color={accent} fill={earned ? `${accent}44` : 'transparent'} />
          </View>
          <View className="flex-1 ml-4">
            <View className="flex-row items-center justify-between">
              <Text style={{ color: earned ? accent : theme.subText }} className="font-black text-xs tracking-widest">
                {tier?.title}
              </Text>
              <Text style={{ color: earned ? accent : theme.subText }} className="font-bold text-[10px]">
                {earned ? `LAP ${currentLap}` : `LOCKED · LAP ${currentLap}`}
              </Text>
            </View>
            <Text style={{ color: earned ? theme.text : theme.subText }} className={`font-black mt-1 ${isLarge ? 'text-3xl' : 'text-2xl'}`}>
              {reps.toLocaleString()} REPS
            </Text>
            <Text style={{ color: earned ? theme.subText : `${theme.subText}aa` }} className="font-semibold text-xs mt-0.5">
              {tier?.caption}
            </Text>
            {historyLabel && (
              <Text style={{ color: earned ? accent : theme.subText }} className="font-medium text-[10px] mt-2" numberOfLines={3}>
                {historyLabel}
              </Text>
            )}
          </View>
        </View>
      </LinearGradient>
    </Pressable>
  );
}

function RepSummitCard({
  dates,
  completedLaps,
  currentLap,
  isLarge,
  onPress,
}: {
  dates: Date[];
  completedLaps: number;
  currentLap: number;
  isLarge: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const isSilver = completedLaps >= 2;
  const accent = isSilver ? '#8792A0' : '#f97316';
  const shine = isSilver ? '#e6e9ed' : '#ffd6a5';
  const completionCount = Math.min(completedLaps, 10);
  const history = dates.slice(0, 10);

  return (
    <Pressable onPress={onPress} className="active:opacity-90" style={{ marginVertical: 7 }}>
      <LinearGradient
        colors={completedLaps > 0 ? (isSilver ? ['#3b424b', '#171b20', '#101216'] : ['#673307', '#291708', '#100d0b']) : [theme.card, theme.card]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{
          minHeight: isLarge ? 360 : 330,
          borderRadius: 22,
          borderWidth: completedLaps > 0 ? 3 : 1,
          borderColor: completedLaps > 0 ? accent : theme.border,
          padding: isLarge ? 22 : 18,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          shadowColor: accent,
          shadowOpacity: completedLaps > 0 ? 0.38 : 0,
          shadowRadius: 26,
          elevation: completedLaps > 0 ? 8 : 0,
        }}
      >
        {completedLaps > 0 && (
          <>
            <View pointerEvents="none" style={{ position: 'absolute', top: 18, left: 18, opacity: 0.65 }}><Sparkles size={20} color={shine} /></View>
            <View pointerEvents="none" style={{ position: 'absolute', top: 30, right: 22, opacity: 0.55 }}><Star size={18} color={shine} fill={shine} /></View>
            <View pointerEvents="none" style={{ position: 'absolute', bottom: 24, right: 28, opacity: 0.35 }}><Sparkles size={24} color={shine} /></View>
          </>
        )}
        <View
          style={{ width: isLarge ? 86 : 78, height: isLarge ? 86 : 78, borderRadius: 44, borderWidth: 2, borderColor: completedLaps > 0 ? accent : theme.border, backgroundColor: completedLaps > 0 ? `${accent}22` : theme.background }}
          className="items-center justify-center"
        >
          <Trophy size={isLarge ? 46 : 40} color={completedLaps > 0 ? shine : theme.subText} fill={completedLaps > 0 ? `${accent}66` : 'transparent'} />
        </View>
        <Text style={{ color: completedLaps > 0 ? shine : theme.subText }} className={`font-black text-center mt-3 ${isLarge ? 'text-4xl' : 'text-3xl'}`}>
          100,000 REPS
        </Text>
        <Text style={{ color: completedLaps > 0 ? accent : theme.subText }} className="font-black text-sm uppercase mt-1">
          {completedLaps > 0 ? REP_COMPLETION_NAMES[completionCount - 1] : `THE SUMMIT · LAP ${currentLap}`}
        </Text>
        {history.length > 0 && (
          <View className="w-full flex-row flex-wrap justify-center mt-4">
            {history.map((date, index) => (
              <Text key={`${index}-${date.getTime()}`} style={{ color: accent, width: '50%' }} className="text-center font-semibold text-[10px] py-1">
                {REP_COMPLETION_NAMES[index]} · {formatTrophyDate(date)}
              </Text>
            ))}
          </View>
        )}
        {completedLaps === 0 && (
          <Text style={{ color: theme.subText }} className="text-center text-xs mt-2">
            Every rep brings you closer to the summit.
          </Text>
        )}
      </LinearGradient>
    </Pressable>
  );
}

interface PRCardProps {
  exercise: string;
  level: number;
  isNew: boolean;
  isLarge: boolean;
  isCustom: boolean;
  dateLabel?: string | null;
}

// An Exercise PR card that plays a ~5 second celebratory "splash" the first
// time a newly earned PR is shown to the user.
function PRCard({ exercise, level, isNew, isLarge, isCustom, dateLabel }: PRCardProps) {
  const glow = useSharedValue(0);
  const scale = useSharedValue(1);
  const badge = useSharedValue(0);

  useEffect(() => {
    if (!isNew) return;

    // Quick pop, then a pulsing orange glow for 5 seconds.
    scale.value = withSequence(
      withTiming(1.06, { duration: 250 }),
      withTiming(1, { duration: 250 })
    );
    glow.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 550 }),
        withTiming(0.25, { duration: 550 })
      ),
      -1,
      true
    );
    badge.value = withTiming(1, { duration: 250 });

    const timer = setTimeout(() => {
      cancelAnimation(glow);
      glow.value = withTiming(0, { duration: 400 });
      badge.value = withTiming(0, { duration: 400 });
    }, 5000);

    return () => {
      clearTimeout(timer);
      cancelAnimation(glow);
    };
  }, [isNew]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.value }));
  const badgeStyle = useAnimatedStyle(() => ({ opacity: badge.value }));

  return (
    <Animated.View style={containerStyle}>
      <TrophyCard
        icon="trending"
        title={
          <>
            {/* Custom (user-created) exercises show their name in green, matching
                the Tracker's exercise dropdown. "PR" stays the native color. */}
            <Text className={isCustom ? 'text-green-500' : undefined}>{exercise}</Text>
            {' PR'}
          </>
        }
        description={`Reached level ${level}`}
        earned={true}
        isLarge={isLarge}
        dateLabel={dateLabel}
      />
      {isNew && (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: 6,
                left: 6,
                right: 6,
                bottom: 6,
                borderRadius: 16,
                borderWidth: 2,
                borderColor: '#f97316',
                backgroundColor: 'rgba(249,115,22,0.18)',
              },
              glowStyle,
            ]}
          />
          <Animated.View
            pointerEvents="none"
            style={[{ position: 'absolute', top: 0, right: 0 }, badgeStyle]}
          >
            <View className="bg-orange-500 rounded-full px-2 py-0.5">
              <Text allowFontScaling={false} numberOfLines={1} className="text-white font-bold text-xs">✨ NEW PR</Text>
            </View>
          </Animated.View>
        </>
      )}
    </Animated.View>
  );
}

interface CollapsibleSectionProps {
  title: string;
  isLarge: boolean;
  expanded: boolean;
  onToggle: () => void;
  onMeasure: (y: number) => void;
  children: React.ReactNode;
}

// A trophies category whose body can be collapsed/expanded by tapping the
// header. Open/closed state is owned by the screen so only one section is open
// at a time (accordion), and the screen can keep the tapped header on screen
// when the content above/below changes height. The chevron rotates to indicate
// state.
function CollapsibleSection({ title, isLarge, expanded, onToggle, onMeasure, children }: CollapsibleSectionProps) {
  const theme = useTheme();
  const rotation = useSharedValue(expanded ? 1 : 0);

  useEffect(() => {
    rotation.value = withTiming(expanded ? 1 : 0, { duration: 200 });
  }, [expanded]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value * 180}deg` }],
  }));

  return (
    <View className="mt-6" onLayout={e => onMeasure(e.nativeEvent.layout.y)}>
      <Pressable
        onPress={onToggle}
        className="flex-row items-center justify-between mx-4 mb-2 active:opacity-70"
      >
        <Text style={{ color: theme.text }} className={`font-bold ${isLarge ? 'text-xl' : 'text-lg'}`}>{title}</Text>
        <Animated.View style={chevronStyle}>
          <ChevronDown size={isLarge ? 26 : 22} color={theme.subText} />
        </Animated.View>
      </Pressable>
      {expanded && <View>{children}</View>}
    </View>
  );
}

// A single Coach's Routine completion trophy — its icon and color reflect the
// tier earned (Ribbon → Bronze → Silver → Gold → Mr. Olympia), and it shows the
// date the routine was completed.
function CoachTrophyCard({
  index, completedAt, isLarge, onPress,
}: { index: number; completedAt: string; isLarge: boolean; onPress: () => void }) {
  const theme = useTheme();
  const tier = medalTierForIndex(index);
  const color = MEDAL_COLORS[tier];
  const isFinale = tier === 'olympia';
  const IconComponent = tier === 'ribbon' ? Ribbon : tier === 'olympia' ? Crown : tier === 'gold' ? Trophy : Medal;

  const dateLabel = new Date(completedAt).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
  });

  return (
    <Pressable
      onPress={onPress}
      className={`flex-1 m-1.5 rounded-2xl p-3 items-center border-2 active:opacity-70`}
      style={{ minHeight: isLarge ? 140 : 130, borderColor: isFinale ? '#fde047' : color, backgroundColor: theme.card }}
    >
      <View
        className={`rounded-xl items-center justify-center mb-2 ${isLarge ? 'w-12 h-12' : 'w-10 h-10'}`}
        style={{ backgroundColor: isFinale ? 'rgba(253,224,71,0.18)' : 'rgba(255,255,255,0.06)' }}
      >
        <IconComponent size={isLarge ? 26 : 22} color={color} />
      </View>
      <Text style={{ color: theme.text }} className={`font-semibold text-center ${isLarge ? 'text-base' : 'text-sm'}`} numberOfLines={2}>
        {isFinale ? 'Mr. Olympia' : `${MEDAL_LABELS[tier]}`}
      </Text>
      <Text style={{ color: theme.subText }} className={`text-center mt-1 ${isLarge ? 'text-sm' : 'text-xs'}`} numberOfLines={1}>
        Session #{index}
      </Text>
      <Text style={{ color: theme.subText }} className={`text-center mt-0.5 ${isLarge ? 'text-xs' : 'text-xs'} opacity-60`} numberOfLines={1}>
        {dateLabel}
      </Text>
      <Text className={`text-center mt-1 ${isLarge ? 'text-xs' : 'text-xs'}`} style={{ color }} numberOfLines={1}>
        View summary →
      </Text>
    </Pressable>
  );
}

// The premium "you finished the whole program" trophy. Bigger and flashier
// than the per-session medals: full width, a gold gradient, a glowing crown
// that gently pulses, and a "Next Level Unlocked" flourish. Only rendered once
// the program is actually complete, so users never see it before they earn it.
function ProgramChampionCard({
  program, completedAt, isLarge, onPress, completionCount,
}: { program: CoachProgram; completedAt: string | null; isLarge: boolean; onPress: () => void; completionCount: number }) {
  const glow = useSharedValue(0);
  const crownScale = useSharedValue(1);

  useEffect(() => {
    glow.value = withRepeat(withTiming(1, { duration: 1400 }), -1, true);
    crownScale.value = withRepeat(
      withSequence(
        withTiming(1.08, { duration: 900 }),
        withTiming(1, { duration: 900 }),
      ),
      -1,
      true,
    );
    return () => {
      cancelAnimation(glow);
      cancelAnimation(crownScale);
    };
  }, []);

  const glowStyle = useAnimatedStyle(() => ({
    opacity: 0.35 + glow.value * 0.45,
    transform: [{ scale: 1 + glow.value * 0.35 }],
  }));
  const crownStyle = useAnimatedStyle(() => ({ transform: [{ scale: crownScale.value }] }));

  const dateLabel = completedAt
    ? new Date(completedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    : null;

  return (
    <Pressable onPress={onPress} className="mx-3 mb-4 active:opacity-90">
      <View
        className="rounded-3xl overflow-hidden"
        style={{ borderWidth: 2, borderColor: '#fde047', shadowColor: '#fbbf24', shadowOpacity: 0.6, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 10 }}
      >
        <LinearGradient
          colors={['#1a1405', '#7a5c12', '#d4af37']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: isLarge ? 18 : 22 }}
        >
          <View className="flex-row items-center">
            {/* Glowing crown */}
            <View className={`items-center justify-center mr-4 ${isLarge ? 'w-16 h-16' : 'w-20 h-20'}`}>
              <Animated.View
                pointerEvents="none"
                style={[
                  { position: 'absolute', width: '100%', height: '100%', borderRadius: 999, backgroundColor: '#fde047' },
                  glowStyle,
                ]}
              />
              <View
                className={`rounded-full items-center justify-center ${isLarge ? 'w-14 h-14' : 'w-16 h-16'}`}
                style={{ backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1.5, borderColor: 'rgba(253,224,71,0.7)' }}
              >
                <Animated.View style={crownStyle}>
                  <Crown size={isLarge ? 30 : 36} color="#fff8dc" fill="#fde047" />
                </Animated.View>
              </View>
            </View>

            <View className="flex-1">
              <View className="flex-row items-center">
                <Sparkles size={isLarge ? 13 : 15} color="#fff8dc" />
                <Text className={`text-yellow-100 font-bold ml-1 tracking-widest ${isLarge ? 'text-xs' : 'text-sm'}`}>
                  PROGRAM CHAMPION
                </Text>
              </View>
              <Text className={`text-white font-extrabold mt-1 ${isLarge ? 'text-lg' : 'text-2xl'}`} numberOfLines={2}>
                {program.title}
              </Text>
              <Text className={`text-yellow-100/90 mt-0.5 ${isLarge ? 'text-xs' : 'text-sm'}`} numberOfLines={1}>
                Completed {completionCount} {completionCount === 1 ? 'Time' : 'Times'}
              </Text>
              {dateLabel && (
                <Text className={`text-white font-semibold mt-1 ${isLarge ? 'text-xs' : 'text-sm'}`} numberOfLines={1}>
                  Completed {dateLabel}
                </Text>
              )}
            </View>
          </View>

          {/* Footer: unlock flourish */}
          <View className="flex-row items-center mt-4">
            <View
              className="flex-row items-center rounded-full px-3 py-1.5"
              style={{ backgroundColor: 'rgba(0,0,0,0.35)', borderWidth: 1, borderColor: 'rgba(253,224,71,0.6)' }}
            >
              <Star size={isLarge ? 12 : 14} color="#fde047" fill="#fde047" />
              <Text className={`text-yellow-100 font-bold ml-1.5 ${isLarge ? 'text-xs' : 'text-sm'}`}>
                Next Level Unlocked
              </Text>
            </View>
          </View>
        </LinearGradient>
      </View>
    </Pressable>
  );
}

function fmtHold(total: number): string {
  if (total >= 60) {
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }
  return `${total}s`;
}

// Full-screen pop-out for trophies to make them shareable on social media.
// Full-screen pop-out for trophies to make them shareable on social media.
function FullScreenTrophyModal({
  trophy,
  onClose
}: {
  trophy: TrophyCardProps | null;
  onClose: () => void;
}) {
  const rotation = useSharedValue(0);
  useEffect(() => {
    if (trophy?.earned) {
      rotation.value = withRepeat(withTiming(360, { duration: 45000 }), -1, false);
    } else {
      cancelAnimation(rotation);
      rotation.value = 0;
    }
  }, [rotation, trophy?.earned, trophy?.accentColor]);

  const rotateStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotation.value}deg` }],
  }));

  if (!trophy) return null;

  const IconComponent = {
    trophy: Trophy,
    target: Target,
    flame: Flame,
    trending: TrendingUp,
  }[trophy.icon] || Trophy;

  const celebrationLevel = trophy.celebrationLevel ?? 0;
  const isMajorMilestone = celebrationLevel >= 5;
  const isSummit = celebrationLevel >= 10;
  const isSilver = trophy.accentColor === '#8792A0';
  const goldDark = isSilver ? '#59616d' : '#856A1B';
  const goldBase = trophy.accentColor ?? '#D4AF37';
  const goldBright = isSilver ? '#dbe0e6' : '#FDB931';
  const goldHighlight = isSilver ? '#f7f8fa' : '#FFF9E3';
  const medallionSize = isSummit ? 168 : isMajorMilestone ? 148 : 128;
  const haloSize = isSummit ? 238 : isMajorMilestone ? 210 : 200;

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 100 }]} className="items-center justify-center p-4">
      <Animated.View entering={FadeIn.duration(300)} style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]}>
        <Pressable onPress={onClose} style={StyleSheet.absoluteFill} />
      </Animated.View>

      {/* Outer Border Gradient Wrapper */}
      <Animated.View
        entering={ZoomIn.duration(400).springify().damping(20)}
        className="w-full max-w-sm aspect-[4/4.5] rounded-[40px] overflow-hidden shadow-2xl p-[2.5px]"
        style={{
          backgroundColor: trophy.earned ? goldBase : '#4b5563',
          shadowColor: trophy.earned ? goldBase : '#000',
          shadowOpacity: trophy.earned ? (isSummit ? 1 : 0.9) : 0,
          shadowRadius: isSummit ? 52 : isMajorMilestone ? 46 : 40,
          elevation: isSummit ? 32 : 25,
        }}
      >
        {trophy.earned && (
           <LinearGradient
            colors={[goldDark, goldHighlight, goldBase, goldHighlight, goldDark]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}

        {/* Main Card Content */}
        <View className="flex-1 rounded-[37px] overflow-hidden bg-black">
          {trophy.earned ? (
            <LinearGradient
              colors={isSilver ? ['#141920', '#000', '#141920'] : ['#1a1405', '#000', '#1a1405']}
              style={StyleSheet.absoluteFill}
            />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }]} />
          )}

          {/* Top Header Section */}
          <View className="p-4 pb-0 mt-0.5">
            <View className="flex-row items-center justify-center relative h-10">
              {/* Logo in top-left */}
              <View className="absolute left-1">
                <Image
                  source={require('../../../icon.png')}
                  style={{ width: 30, height: 30, borderRadius: 8 }}
                  contentFit="contain"
                />
              </View>

              {/* Achievement Pill in top-center */}
              <View style={{ borderRadius: 999, padding: 1, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' }}>
                <LinearGradient
                   colors={trophy.earned ? [goldDark, goldHighlight, goldDark] : ['#333', '#444']}
                   start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
                   style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 }}
                >
                  <Text style={{ color: '#000', fontWeight: '900', fontSize: 7.5, letterSpacing: 1, textAlign: 'center' }}>
                    {trophy.earned ? (isSummit ? '100,000 REP SUMMIT' : isMajorMilestone ? 'MAJOR REP MILESTONE' : 'OFFICIAL ACHIEVEMENT') : 'GOAL LOCKED'}
                  </Text>
                </LinearGradient>
              </View>
            </View>
          </View>

          <View className="flex-1 items-center justify-center px-6">
            {/* Trophy inside a Premium Halo - scaled down for fit */}
            <View className="items-center justify-center mb-2">
              {trophy.earned && (
                <>
                   {/* Layered soft halos for depth */}
                   <View style={{ position: 'absolute', width: haloSize, height: haloSize, borderRadius: haloSize / 2, backgroundColor: goldBase, opacity: isSummit ? 0.08 : 0.04 }} />
                   <View style={{ position: 'absolute', width: haloSize - 30, height: haloSize - 30, borderRadius: (haloSize - 30) / 2, backgroundColor: goldBright, opacity: isSummit ? 0.09 : 0.05 }} />

                   <Animated.View style={[{ position: 'absolute' }, rotateStyle]}>
                      <View
                        style={{
                          width: haloSize - 50,
                          height: haloSize - 50,
                          borderRadius: (haloSize - 50) / 2,
                          borderWidth: 1.2,
                          borderColor: goldBase,
                          opacity: 0.2,
                          borderStyle: 'dashed'
                        }}
                      />
                   </Animated.View>
                </>
              )}

              <View
                style={{
                  width: medallionSize,
                  height: medallionSize,
                  borderRadius: medallionSize / 2,
                  borderColor: trophy.earned ? goldBase : '#222',
                  backgroundColor: 'rgba(10, 10, 10, 0.8)',
                  borderWidth: 2,
                  shadowColor: trophy.earned ? goldBright : '#000',
                  shadowOpacity: 0.3,
                  shadowRadius: 10,
                }}
                className="items-center justify-center border-2"
              >
                <IconComponent
                  size={isSummit ? 82 : isMajorMilestone ? 68 : 55}
                  color={trophy.earned ? goldHighlight : '#4b5563'}
                  fill={trophy.earned ? goldBase : 'transparent'}
                  strokeWidth={1.5}
                />
              </View>
            </View>

            <Text adjustsFontSizeToFit numberOfLines={1} className={`${trophy.earned ? 'text-white' : 'text-gray-500'} font-black ${isSummit ? 'text-3xl' : isMajorMilestone ? 'text-2xl' : 'text-xl'} text-center mb-0.5 uppercase tracking-tight`}>
              {trophy.title}
            </Text>

            <Text adjustsFontSizeToFit numberOfLines={2} className={`${trophy.earned ? 'text-gray-400' : 'text-gray-700'} text-base text-center font-bold px-6 mb-3 italic`}>
              {trophy.description}
            </Text>

            {/* Earned Pill with Metallic Border - compact */}
            {trophy.earned && trophy.dateLabel && (
               <View style={{ borderRadius: 999, padding: 1, backgroundColor: 'rgba(255,255,255,0.12)' }}>
                  <LinearGradient
                    colors={['#1a1405', '#000']}
                    style={{ paddingHorizontal: 20, paddingVertical: 5, borderRadius: 999 }}
                  >
                    <Text className="text-white font-black text-xs uppercase">
                       EARNED {trophy.dateLabel}
                    </Text>
                  </LinearGradient>
               </View>
            )}
          </View>

          {/* Footer Branding - scaled down */}
          <View className="items-center pb-6 px-10">
             <Text numberOfLines={1} adjustsFontSizeToFit style={{ color: goldBase, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 2, elevation: 5 }} className="font-black text-xl tracking-[0.2em] uppercase italic">
                GLIDEBOARD
             </Text>
             {/* Dynamic Horizontal Line */}
             <LinearGradient
                colors={['transparent', goldBase, goldHighlight, goldBase, 'transparent']}
                start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }}
                style={{ height: 1.5, width: '100%', marginTop: 6, opacity: 0.5 }}
             />
          </View>

          {/* Decorative Sparkles using Lucide icons */}
          {trophy.earned && (
            <>
              <View className="absolute bottom-20 left-6">
                <Sparkles size={16} color={goldBright} opacity={0.5} />
              </View>
              <View className="absolute top-40 right-6">
                <Sparkles size={18} color={goldHighlight} opacity={0.5} />
              </View>
              {isMajorMilestone && <>
                <View className="absolute top-24 left-8"><Star size={14} color={goldBright} fill={goldBright} opacity={0.7} /></View>
                <View className="absolute bottom-32 right-8"><Star size={16} color={goldHighlight} fill={goldHighlight} opacity={0.65} /></View>
              </>}
            </>
          )}
        </View>
      </Animated.View>

      <Pressable
        onPress={onClose}
        className="mt-6 bg-gray-900 w-14 h-14 rounded-full items-center justify-center active:bg-gray-800 border-2 border-gray-700 shadow-lg"
      >
        <X size={28} color="#fff" />
      </Pressable>

      <Text className="text-gray-500 mt-4 text-xs font-bold uppercase tracking-[0.3em]">Tap anywhere to dismiss</Text>
    </View>
  );
}

// A Timed-hold PR card — the exercise name and accents use the Timed category's
// purple, and it shows the best hold time achieved.
function TimedTrophyCard({
  exercise, seconds, dateLabel, isLarge,
}: { exercise: string; seconds: number; dateLabel?: string | null; isLarge: boolean }) {
  const theme = useTheme();
  const color = CATEGORY_COLORS.timed;
  return (
    <View
      className="flex-1 m-1.5 rounded-2xl p-3 items-center"
      style={{ minHeight: isLarge ? 140 : 130, borderWidth: 2, borderColor: color, backgroundColor: theme.card }}
    >
      <View
        className={`rounded-xl items-center justify-center mb-2 ${isLarge ? 'w-12 h-12' : 'w-10 h-10'}`}
        style={{ backgroundColor: 'rgba(168,85,247,0.18)' }}
      >
        <Clock size={isLarge ? 24 : 20} color={color} />
      </View>
      <Text style={{ color: theme.text }} className={`font-semibold text-center ${isLarge ? 'text-base' : 'text-sm'}`} numberOfLines={2}>
        {exercise}
      </Text>
      <Text style={{ color: theme.subText }} className={`text-center mt-1 ${isLarge ? 'text-sm' : 'text-xs'}`} numberOfLines={1}>
        Best time {fmtHold(seconds)}
      </Text>
      {dateLabel ? (
        <Text className={`font-medium text-center mt-1 text-xs`} style={{ color: `${color}cc` }} numberOfLines={1}>
          {dateLabel}
        </Text>
      ) : null}
    </View>
  );
}

// Achievements screen: trophies, rep milestones, and tappable Exercise PR
// cards that pop out a progress chart.
export default function TrophiesScreen() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const router = useRouter();
  const workoutHistory = useWorkoutStore(s => s.workoutHistory);
  const exerciseHistory = useWorkoutStore(s => s.exerciseHistory);
  const seenPRs = useWorkoutStore(s => s.seenPRs);
  const markPRsSeen = useWorkoutStore(s => s.markPRsSeen);
  const customExercises = useWorkoutStore(s => s.customExercises);
  const largeDisplayMode = useSettingsStore(s => s.largeDisplayMode);
  useTextScaleSubscription(); // re-render when global text size changes
  const loadSettings = useSettingsStore(s => s.loadFromStorage);

  const coachCompletions = useCoachStore(s => s.completions);
  const loadCoach = useCoachStore(s => s.loadFromStorage);

  // Programs the user has fully finished — each earns the premium champion
  // trophy. Only complete ones are surfaced (never shown before earned).
  const completedPrograms = useMemo(
    () =>
      COACH_PROGRAMS
        .map(program => ({ program, progress: getProgramProgress(program, coachCompletions) }))
        .filter(x => x.progress.complete),
    [coachCompletions],
  );

  // The exercise whose progress chart is popped open (null when closed).
  const [chartExercise, setChartExercise] = useState<string | null>(null);

  // The trophy card expanded to full screen for sharing (null when closed).
  const [expandedTrophy, setExpandedTrophy] = useState<TrophyCardProps | null>(null);

  const handleTrophyPress = useCallback((props: TrophyCardProps) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setExpandedTrophy(props);
    remoteLog('trophy_expanded', { title: String(props.title) });
  }, []);

  // Only one trophies section is open at a time. Opening a new one closes the
  // previous, and we scroll the tapped header back to the top of the screen so
  // changing section heights can never leave the user staring at blank space
  // below the content.
  const [openSection, setOpenSection] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const sectionTops = useRef<Record<string, number>>({});

  const toggleSection = (key: string) => {
    setOpenSection(prev => (prev === key ? null : key));
    // Wait for the collapse/expand to lay out before scrolling.
    setTimeout(() => {
      const y = sectionTops.current[key];
      if (y == null) return;
      scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
    }, 80);
  };

  const sectionProps = (key: string) => ({
    expanded: openSection === key,
    onToggle: () => toggleSection(key),
    onMeasure: (y: number) => {
      sectionTops.current[key] = y;
    },
  });

  useEffect(() => {
    loadSettings();
    loadCoach();
  }, []);

  useEffect(() => {
    if (workoutHistory.length === 0 && exerciseHistory.length === 0) return;
    remoteLog('trophies_viewed', {
      totalWorkouts: workoutHistory.length,
      totalReps: workoutHistory.reduce((s, w) => s + w.sets.reduce((ss, set) => ss + set.reps, 0), 0),
      exercisesAttempted: exerciseHistory.length,
      exercisePRs: exerciseHistory.map(h => ({ exercise: h.exercise, incline: h.inclineLevel, bestReps: h.bestReps })),
    });
  }, [workoutHistory.length]);

  // Calculate stats
  const stats = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const totalReps = workoutHistory.reduce(
      (sum, w) => sum + w.sets.reduce((s, set) => s + set.reps, 0),
      0
    );

    // Calculate current streak.
    const streak = calculateCurrentStreak(workoutHistory);

    // Workouts in the last 7 days (rolling window).
    const sevenDaysAgo = new Date(today);
    sevenDaysAgo.setDate(today.getDate() - 6);
    sevenDaysAgo.setHours(0, 0, 0, 0);
    const workoutsThisWeek = workoutHistory.filter(w => {
      const d = new Date(w.date);
      return d >= sevenDaysAgo;
    }).length;

    // Keep the calendar-week start for the weekly-streak calculation below.
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - today.getDay());
    startOfWeek.setHours(0, 0, 0, 0);

    const msPerWeek = 7 * 24 * 60 * 60 * 1000;
    const currentWeekStart = startOfWeek.getTime();
    const weekStartOf = (date: string | number | Date) => {
      const d = new Date(date);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - d.getDay());
      d.setHours(0, 0, 0, 0);
      return d.getTime();
    };
    // Index 0 = current week, 1 = last week, 2 = two weeks ago, ...
    const weekCounts = new Map<number, number>();
    workoutHistory.forEach(w => {
      const idx = Math.round((currentWeekStart - weekStartOf(w.date)) / msPerWeek);
      if (idx >= 0) weekCounts.set(idx, (weekCounts.get(idx) ?? 0) + 1);
    });
    let weeklyStreak = 0;
    let wi = 1; // start from the most recent completed week
    while ((weekCounts.get(wi) ?? 0) >= 3) {
      weeklyStreak++;
      wi++;
    }

    return { totalReps, streak, workoutsThisWeek, weeklyStreak };
  }, [workoutHistory]);

  // Trophy shelf achievements. The `dateLabel` is the date the trophy was
  // earned, derived from workout history (only shown when earned).
  const trophyShelf = useMemo(() => {
    const dateFor = (d: Date | null) => (d ? formatTrophyDate(d) : null);
    return [
      {
        icon: 'trophy' as const,
        title: 'First Workout',
        description: 'Complete your first workout',
        earned: workoutHistory.length >= 1,
        dateLabel: dateFor(getFirstWorkoutDate(workoutHistory)),
      },
      {
        icon: 'target' as const,
        title: '3 Workouts in a Week',
        description: 'Train 3 times in one week',
        earned: stats.workoutsThisWeek >= 3,
        dateLabel: dateFor(getSessionsInWindowDate(workoutHistory, 3, 7)),
      },
      {
        icon: 'flame' as const,
        title: '7 Day Streak',
        description: 'Workout for 7 consecutive days',
        earned: stats.streak >= 7,
        dateLabel: dateFor(getStreakEarnedDate(workoutHistory, 7)),
      },
      {
        icon: 'trending' as const,
        title: 'One Month Weekly Streak',
        description: 'Hit a 4 week weekly streak',
        earned: stats.weeklyStreak >= 4,
        dateLabel: dateFor(getWeeklyStreakEarnedDate(workoutHistory, 4)),
      },
      {
        icon: 'trending' as const,
        title: 'Two Months Weekly Streak',
        description: 'Hit an 8 week weekly streak',
        earned: stats.weeklyStreak >= 8,
        dateLabel: dateFor(getWeeklyStreakEarnedDate(workoutHistory, 8)),
      },
      {
        icon: 'trending' as const,
        title: 'Three Months Weekly Streak',
        description: 'Hit a 12 week weekly streak',
        earned: stats.weeklyStreak >= 12,
        dateLabel: dateFor(getWeeklyStreakEarnedDate(workoutHistory, 12)),
      },
      {
        icon: 'trending' as const,
        title: 'Four Months Weekly Streak',
        description: 'Hit a 16 week weekly streak',
        earned: stats.weeklyStreak >= 16,
        dateLabel: dateFor(getWeeklyStreakEarnedDate(workoutHistory, 16)),
      },
      {
        icon: 'trending' as const,
        title: 'Five Months Weekly Streak',
        description: 'Hit a 20 week weekly streak',
        earned: stats.weeklyStreak >= 20,
        dateLabel: dateFor(getWeeklyStreakEarnedDate(workoutHistory, 20)),
      },
    ];
  }, [workoutHistory, stats.workoutsThisWeek, stats.streak, stats.weeklyStreak]);

  // Rep milestone laps derive from workout history without changing lifetime
  // reps. Each 100,000-rep crossing starts a fresh set of milestone cards.
  const repProgress = useMemo(() => getRepMilestoneProgress(workoutHistory), [workoutHistory]);
  const repMilestones = useMemo(
    () => repProgress.milestones.map(milestone => ({
      ...milestone,
      earned: milestone.reps === 100000
        ? repProgress.completedLaps > 0
        : repProgress.currentLapReps >= milestone.reps,
      dateLabel: repMilestoneDateLabel(
        milestone.dates,
        milestone.reps === 100000 || repProgress.currentLapReps >= milestone.reps,
      ),
    })),
    [repProgress],
  );

  // Set of user-created exercise names (across all groups), so we can render
  // their PR titles in green — matching the Tracker's exercise dropdown.
  const customExerciseNames = useMemo(
    () => new Set(Object.values(customExercises).flat()),
    [customExercises]
  );

  // Exercise PRs - group by exercise name, track highest level reached
  const exercisePRs = useMemo(() => {
    const prMap = new Map<string, number>();
    exerciseHistory.forEach(h => {
      const current = prMap.get(h.exercise) ?? 0;
      if (h.inclineLevel > current) {
        prMap.set(h.exercise, h.inclineLevel);
      }
    });
    return Array.from(prMap.entries()).map(([exercise, level]) => {
      const date = getExercisePRDate(workoutHistory, exercise, level);
      return {
        exercise,
        level,
        dateLabel: date ? formatTrophyDate(date) : null,
      };
    });
  }, [exerciseHistory, workoutHistory]);

  // Timed-hold PRs — best held seconds per Timed exercise, derived from the
  // timed sets in workout history. Shown in the Timed category's purple.
  const timedPRs = useMemo(() => {
    const best = new Map<string, { seconds: number; date: Date }>();
    workoutHistory.forEach(w => {
      w.sets.forEach(s => {
        if (s.kind !== 'timed') return;
        const secs = s.durationSeconds ?? 0;
        const prev = best.get(s.exercise);
        if (!prev || secs > prev.seconds) {
          best.set(s.exercise, { seconds: secs, date: new Date(w.date) });
        }
      });
    });
    return Array.from(best.entries())
      .map(([exercise, v]) => ({ exercise, seconds: v.seconds, date: v.date }))
      .sort((a, b) => b.seconds - a.seconds);
  }, [workoutHistory]);

  // Determine which PRs are brand new (never shown before) so we can splash
  // them for ~5 seconds. Each new PR is marked seen immediately so the reward
  // only ever plays the first time the user views it.
  const [splashKeys, setSplashKeys] = useState<string[]>([]);
  const splashedRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(true);

  useEffect(() => {
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (exercisePRs.length === 0) return;

    const newKeys = exercisePRs
      .map(pr => `${pr.exercise}::${pr.level}`)
      .filter(key => !seenPRs.includes(key) && !splashedRef.current.has(key));

    if (newKeys.length === 0) return;

    newKeys.forEach(k => splashedRef.current.add(k));
    setSplashKeys(prev => [...prev, ...newKeys]);
    markPRsSeen(newKeys);

    // Intentionally not cleared on effect re-run: marking PRs seen updates
    // `seenPRs` and re-triggers this effect, which would otherwise cancel the
    // splash timer early.
    setTimeout(() => {
      if (mountedRef.current) {
        setSplashKeys(prev => prev.filter(k => !newKeys.includes(k)));
      }
    }, 5200);
  }, [exercisePRs, seenPRs]);

  // Count earned trophies
  const earnedCount =
    trophyShelf.filter(t => t.earned).length +
    repMilestones.filter(m => m.earned).length +
    exercisePRs.length +
    timedPRs.length +
    coachCompletions.length;

  return (
    <>
    <ScrollView
      ref={scrollRef}
      style={{ backgroundColor: theme.background }}
      className="flex-1"
      contentContainerStyle={{ paddingTop: insets.top, paddingBottom: insets.bottom + 100 }}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View className="items-center mt-4">
        <Text className={largeDisplayMode ? 'text-4xl' : 'text-5xl'}>🏆</Text>
        <Text style={{ color: theme.text }} className={`font-bold mt-2 ${largeDisplayMode ? 'text-2xl' : 'text-3xl'}`}>Achievements</Text>
        <Text style={{ color: theme.subText }} className={`mt-1 ${largeDisplayMode ? 'text-base' : 'text-sm'}`}>{earnedCount} trophies earned</Text>
      </View>

      {/* Your Stats Card */}
      <View style={{ backgroundColor: theme.card }} className="mx-4 mt-6 rounded-2xl p-4">
        <Text style={{ color: theme.subText }} className={`mb-3 ${largeDisplayMode ? 'text-xl' : 'text-lg'}`}>Your Stats</Text>
        <View className="flex-row justify-between items-center py-2">
          <Text numberOfLines={1} style={{ color: theme.text }} className={`flex-shrink mr-2 ${largeDisplayMode ? 'text-lg' : 'text-base'}`}>Total Reps</Text>
          <Text numberOfLines={1} className={`text-orange-500 font-bold flex-shrink-0 ${largeDisplayMode ? 'text-xl' : 'text-lg'}`}>{stats.totalReps}</Text>
        </View>
        <View className="flex-row justify-between items-center py-2">
          <Text numberOfLines={1} style={{ color: theme.text }} className={`flex-shrink mr-2 ${largeDisplayMode ? 'text-lg' : 'text-base'}`}>Current Streak</Text>
          <Text numberOfLines={1} className={`text-orange-500 font-bold flex-shrink-0 ${largeDisplayMode ? 'text-xl' : 'text-lg'}`}>{stats.streak} days</Text>
        </View>
        <View className="flex-row justify-between items-center py-2">
          <Text numberOfLines={1} style={{ color: theme.text }} className={`flex-shrink mr-2 ${largeDisplayMode ? 'text-lg' : 'text-base'}`}>Weekly Streak</Text>
          <Text numberOfLines={1} className={`text-orange-500 font-bold flex-shrink-0 ${largeDisplayMode ? 'text-xl' : 'text-lg'}`}>
            {stats.weeklyStreak} {stats.weeklyStreak === 1 ? 'week' : 'weeks'}
          </Text>
        </View>
        <View className="flex-row justify-between items-center py-2">
          <Text numberOfLines={1} style={{ color: theme.text }} className={`flex-shrink mr-2 ${largeDisplayMode ? 'text-lg' : 'text-base'}`}>Workouts This Week</Text>
          <Text numberOfLines={1} className={`text-orange-500 font-bold flex-shrink-0 ${largeDisplayMode ? 'text-xl' : 'text-lg'}`}>{stats.workoutsThisWeek}</Text>
        </View>
      </View>

      {/* Coach's Report Action Button */}
      <Pressable
        onPress={() => router.push('/coach-report')}
        style={{
          backgroundColor: theme.card,
          borderColor: '#f9731640',
          shadowColor: '#000',
          shadowOffset: { width: 0, height: 4 },
          shadowOpacity: theme.background === '#ffffff' ? 0.08 : 0,
          shadowRadius: 12,
          elevation: theme.background === '#ffffff' ? 3 : 0
        }}
        className="mx-4 mt-4 rounded-2xl p-4 border flex-row items-center justify-between active:opacity-80"
      >
        <View className="flex-row items-center flex-1">
          <View className="w-11 h-11 rounded-full bg-orange-500/15 items-center justify-center">
            <LayoutPanelLeft size={24} color="#f97316" />
          </View>
          <View className="ml-3 flex-1">
            <Text style={{ color: theme.text }} className={`font-bold ${largeDisplayMode ? 'text-lg' : 'text-xl'}`}>Coach's Report</Text>
            <Text style={{ color: theme.subText }} className={`text-xs mt-0.5 opacity-70`}>8-week rolling performance & balance score. Automatically updates every Sunday at 4:00 am.</Text>
          </View>
        </View>
        <ChevronRight size={22} color={theme.subText} />
      </Pressable>

      {/* Trophy Shelf */}
      <CollapsibleSection title="Trophy Shelf" isLarge={largeDisplayMode} {...sectionProps('shelf')}>
        <View className="flex-row flex-wrap px-2">
          {trophyShelf.map((trophy, index) => (
            <View key={index} className="w-1/2">
              <TrophyCard
                {...trophy}
                isLarge={largeDisplayMode}
                isSelectable={true}
                onPress={() => handleTrophyPress({ ...trophy, isLarge: largeDisplayMode })}
              />
            </View>
          ))}
        </View>
      </CollapsibleSection>

      {/* Rep Milestones */}
      <CollapsibleSection title="Rep Milestones" isLarge={largeDisplayMode} {...sectionProps('reps')}>
        <View className="flex-row flex-wrap px-2">
          {repMilestones.filter(milestone => milestone.reps < 50000).map(milestone => {
            const accentColor = repProgress.currentLap > 1 ? '#8792A0' : '#f97316';
            const trophyProps: TrophyCardProps = {
              icon: 'trophy',
              title: `${milestone.reps.toLocaleString()} Reps`,
              description: `Reach ${milestone.reps.toLocaleString()} reps this lap`,
              earned: milestone.earned,
              isLarge: largeDisplayMode,
              dateLabel: milestone.dateLabel,
              accentColor: milestone.earned ? accentColor : undefined,
            };
            return (
              <View key={milestone.reps} className="w-1/2">
                <TrophyCard
                  {...trophyProps}
                  isSelectable={true}
                  onPress={() => handleTrophyPress(trophyProps)}
                />
              </View>
            );
          })}
        </View>
        {repMilestones.filter(milestone => milestone.reps >= 50000 && milestone.reps < 100000).map(milestone => {
          const accentColor = repProgress.currentLap > 1 ? '#8792A0' : '#f97316';
          const tier = REP_MILESTONE_TIERS.find(item => item.reps === milestone.reps);
          const trophyProps: TrophyCardProps = {
            icon: 'trophy',
            title: `${milestone.reps.toLocaleString()} Reps`,
            description: tier?.caption ?? 'A major rep milestone',
            earned: milestone.earned,
            isLarge: largeDisplayMode,
            dateLabel: milestone.dateLabel,
            accentColor: milestone.earned ? accentColor : undefined,
            celebrationLevel: Math.floor(milestone.reps / 10000),
          };
          return (
            <RepMilestoneCard
              key={milestone.reps}
              reps={milestone.reps}
              dates={milestone.dates}
              earned={milestone.earned}
              currentLap={repProgress.currentLap}
              isLarge={largeDisplayMode}
              onPress={() => handleTrophyPress(trophyProps)}
            />
          );
        })}
        {(() => {
          const summit = repMilestones.find(milestone => milestone.reps === 100000);
          if (!summit) return null;
          const completionCount = Math.min(repProgress.completedLaps, 10);
          const accentColor = repProgress.completedLaps >= 2 ? '#8792A0' : '#f97316';
          const trophyProps: TrophyCardProps = {
            icon: 'trophy',
            title: '100,000 Reps',
            description: completionCount > 0 ? REP_COMPLETION_NAMES[completionCount - 1] : 'The Summit Awaits',
            earned: summit.earned,
            isLarge: true,
            dateLabel: summit.dates.slice(0, 10).map((date, index) => `${REP_COMPLETION_NAMES[index]}: ${formatTrophyDate(date)}`).join(' · '),
            accentColor: summit.earned ? accentColor : undefined,
            celebrationLevel: 10,
          };
          return (
            <RepSummitCard
              dates={summit.dates}
              completedLaps={repProgress.completedLaps}
              currentLap={repProgress.currentLap}
              isLarge={largeDisplayMode}
              onPress={() => handleTrophyPress(trophyProps)}
            />
          );
        })()}
      </CollapsibleSection>

      {/* Exercise PRs */}
      {exercisePRs.length > 0 && (
        <CollapsibleSection title="Exercise PRs" isLarge={largeDisplayMode} {...sectionProps('prs')}>
          <View className="flex-row flex-wrap px-2">
            {exercisePRs.map((pr, index) => (
              <View key={index} className="w-1/2">
                <Pressable
                  onPress={() => {
                    setChartExercise(pr.exercise);
                    remoteLog('pr_chart_opened', { exercise: pr.exercise, level: pr.level });
                  }}
                  className="active:opacity-80"
                >
                  <PRCard
                    exercise={pr.exercise}
                    level={pr.level}
                    isNew={splashKeys.includes(`${pr.exercise}::${pr.level}`)}
                    isLarge={largeDisplayMode}
                    isCustom={customExerciseNames.has(pr.exercise)}
                    dateLabel={pr.dateLabel}
                  />
                </Pressable>
              </View>
            ))}
          </View>
        </CollapsibleSection>
      )}

      {/* Timed Holds — best hold per Timed exercise (purple) */}
      {timedPRs.length > 0 && (
        <CollapsibleSection title="Timed" isLarge={largeDisplayMode} {...sectionProps('timed')}>
          <View className="flex-row flex-wrap px-2">
            {timedPRs.map((pr) => (
              <View key={pr.exercise} className="w-1/2">
                <TimedTrophyCard
                  exercise={pr.exercise}
                  seconds={pr.seconds}
                  dateLabel={formatTrophyDate(pr.date)}
                  isLarge={largeDisplayMode}
                />
              </View>
            ))}
          </View>
        </CollapsibleSection>
      )}

      {/* Coach's Routines — one trophy per completed routine session */}
      <CollapsibleSection title="Coach's Routines" isLarge={largeDisplayMode} {...sectionProps('coach')}>
        {/* Premium program-completion trophies (only shown once earned) */}
        {completedPrograms.map(({ program, progress }) => (
          <ProgramChampionCard
            key={program.id}
            program={program}
            completedAt={progress.completedAt}
            isLarge={largeDisplayMode}
            onPress={() => router.push(`/coach-program?id=${program.id}`)}
            completionCount={progress.completionCount}
          />
        ))}

        {coachCompletions.length === 0 ? (
          <View className="mx-4 bg-gray-900 rounded-2xl p-4 items-center">
            <Text className={`text-gray-500 text-center ${largeDisplayMode ? 'text-base' : 'text-sm'}`}>
              Complete a Coach's Routine to earn your first trophy.
            </Text>
          </View>
        ) : (
          <View className="flex-row flex-wrap px-2">
            {[...coachCompletions].reverse().map((c) => (
              <View key={`${c.routineId}-${c.index}`} className="w-1/2">
                <CoachTrophyCard
                  index={c.index}
                  completedAt={c.completedAt}
                  isLarge={largeDisplayMode}
                  onPress={() =>
                    router.push({
                      pathname: '/workout-summary',
                      params: {
                        routineId: c.routineId,
                        index: String(c.index),
                        completedAt: c.completedAt,
                        ...(c.workoutId ? { workoutId: c.workoutId } : {}),
                      },
                    })
                  }
                />
              </View>
            ))}
          </View>
        )}
      </CollapsibleSection>
    </ScrollView>

    <PRChartModal exercise={chartExercise} onClose={() => setChartExercise(null)} />
    <FullScreenTrophyModal trophy={expandedTrophy} onClose={() => setExpandedTrophy(null)} />
    </>
  );
}
