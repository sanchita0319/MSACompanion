import React, { useEffect } from 'react';
import { Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createStackNavigator } from '@react-navigation/stack';
import HomeScreen from './screens/HomeScreen';
import SessionsScreen from './screens/SessionsScreen';
import SessionDetailScreen from './screens/SessionDetailScreen';
import SettingsScreen from './screens/SettingsScreen';
import * as storageService from './services/storageService';
import { flushOfflineQueue } from './services/modalService';

const Tab = createBottomTabNavigator();
const Stack = createStackNavigator();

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
  useEffect(() => {
    storageService.init().catch(console.error);
    flushOfflineQueue().catch(console.error);
  }, []);

  return (
    <SafeAreaProvider>
    <NavigationContainer>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarIcon: ({ focused }) => {
            const icons: Record<string, string> = { Home: '🎙', Sessions: '📋', Settings: '⚙️' };
            return <Text style={{ fontSize: focused ? 26 : 22 }}>{icons[route.name] ?? '•'}</Text>;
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
