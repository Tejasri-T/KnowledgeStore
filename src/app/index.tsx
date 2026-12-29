import { StyleSheet, Text, useColorScheme, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export default function HomePlaceholderScreen() {
  const isDark = useColorScheme() === 'dark';

  return (
    <SafeAreaView
      style={[
        styles.safeArea,
        { backgroundColor: isDark ? '#0F172A' : '#F8FAFC' },
      ]}>
      <View style={styles.content}>
        <Text
          style={[
            styles.title,
            { color: isDark ? '#F1F5F9' : '#0F172A' },
          ]}>
          KnowledgeStore
        </Text>
        <Text
          style={[
            styles.subtitle,
            { color: isDark ? '#94A3B8' : '#475569' },
          ]}>
          Stage 1 Complete — Architecture Skeleton Ready
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
  },
});
