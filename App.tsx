import React, { useEffect, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import HomeScreen from './screens/HomeScreen';
import SessionsScreen from './screens/SessionsScreen';
import SessionDetailScreen from './screens/SessionDetailScreen';
import SettingsScreen from './screens/SettingsScreen';
import * as storageService from './services/storageService';
import { flushOfflineQueue } from './services/modalService';

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

function SessionsStack() {
  return (
    <Stack.Navigator>
      <Stack.Screen
        name="SessionsList"
        component={SessionsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="SessionDetail"
        component={SessionDetailScreen}
        options={({ route }: any) => ({
          title: route.params?.date ?? 'Session',
          headerBackTitle: 'Back',
        })}
      />
    </Stack.Navigator>
  );
}

export default function App() {
  const [dbReady, setDbReady] = useState(false);

  useEffect(() => {
    storageService.init()
      .then(() => setDbReady(true))
      .catch((err) => {
        console.error('DB init failed:', err);
        setDbReady(true);
      });
    flushOfflineQueue().catch(console.error);
  }, []);

  if (!dbReady) return null;

  return (
    <SafeAreaProvider>
    <NavigationContainer>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarIcon: ({ focused }) => {
            const sfSymbols: Record<string, { active: string; inactive: string }> = {
              Home:     { active: 'mic.fill',          inactive: 'mic' },
              Sessions: { active: 'list.bullet.rectangle.fill', inactive: 'list.bullet.rectangle' },
              Settings: { active: 'gearshape.fill',   inactive: 'gearshape' },
            };
            const sym = sfSymbols[route.name] ?? { active: 'circle.fill', inactive: 'circle' };
            return { type: 'sfSymbol' as const, name: focused ? sym.active : sym.inactive };
          },
          tabBarActiveTintColor: '#2563eb',
          tabBarInactiveTintColor: '#9ca3af',
          tabBarStyle: { paddingBottom: 4 },
        })}
      >
        <Tab.Screen name="Home" component={HomeScreen} />
        <Tab.Screen name="Sessions" component={SessionsStack} />
        <Tab.Screen name="Settings" component={SettingsScreen} />
      </Tab.Navigator>
    </NavigationContainer>
    </SafeAreaProvider>
  );
}
