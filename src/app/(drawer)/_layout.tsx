import { Drawer } from 'expo-router/drawer';
import { useWindowDimensions } from 'react-native';

import { DrawerContent } from '@/components/drawer-content';
import { useTheme } from '@/hooks/use-theme';

export default function DrawerLayout() {
  const { borderWidth, colors } = useTheme();
  const { width } = useWindowDimensions();

  const drawerWidth = Math.min(304, Math.max(260, Math.round(width * 0.8)));

  return (
    <Drawer
      backBehavior="initialRoute"
      drawerContent={(props) => <DrawerContent {...props} />}
      screenOptions={{
        headerShown: false,
        drawerType: 'front',
        swipeEnabled: true,
        swipeEdgeWidth: 48,
        overlayColor: colors.overlay,
        drawerStyle: {
          width: drawerWidth,
          backgroundColor: colors.surface,
          borderRightWidth: borderWidth.crisp,
          borderRightColor: colors.borderStrong,
        },
        sceneStyle: {
          backgroundColor: colors.background,
        },
      }}
    >
      <Drawer.Screen
        name="index"
        options={{
          title: 'All Items',
          drawerLabel: 'All Items',
        }}
      />
      <Drawer.Screen
        name="collections"
        options={{
          title: 'Collections',
          drawerLabel: 'Collections',
        }}
      />
      <Drawer.Screen
        name="settings"
        options={{
          title: 'Settings',
          drawerLabel: 'Settings',
        }}
      />
    </Drawer>
  );
}
