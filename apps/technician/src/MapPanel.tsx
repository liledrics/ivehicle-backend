import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { regionFor } from './geo';
import { c, t } from './theme';
import type { Coords } from './types';

export type Pin = { id: string; coordinate: Coords; title: string; description?: string; color: string; onPress?: () => void };

/** Bản đồ nhỏ (Apple Maps trên iOS, không cần khoá API): chấm vị trí của thợ, các ghim, và nút đưa bản đồ về vị trí của thợ. */
export function MapPanel({ pins, here, height = 240, label }: { pins: Pin[]; here: Coords | null; height?: number; label: string }) {
  const map = useRef<MapView>(null);
  const points = [...(here ? [here] : []), ...pins.map((p) => p.coordinate)];
  return (
    <View style={{ height, borderRadius: 12, overflow: 'hidden', marginTop: 12 }}>
      <MapView ref={map} key={here ? 'here' : 'pins'} style={{ flex: 1 }} initialRegion={regionFor(points)} showsUserLocation accessibilityLabel={label}>
        {pins.map((p) => <Marker key={p.id} coordinate={p.coordinate} pinColor={p.color} title={p.title} description={p.description} onCalloutPress={p.onPress} />)}
      </MapView>
      {here ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Về vị trí của tôi" onPress={() => map.current?.animateToRegion({ ...here, latitudeDelta: 0.01, longitudeDelta: 0.01 }, 400)}
          style={({ pressed }) => ({ position: 'absolute', right: 10, bottom: 10, backgroundColor: c.surface as string, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, opacity: pressed ? 0.7 : 1 })}>
          <Text style={[t.footnote, { color: c.tint, fontWeight: '600' }]}>Vị trí của tôi</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
