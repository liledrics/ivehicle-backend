import { createElement } from 'react';
import { Pressable, Text, View } from 'react-native';
import { regionFor } from './geo';
import { c, t } from './theme';
import type { Coords } from './types';
import type { Pin } from './MapPanel';

export type { Pin };

/** Bản web: react-native-maps không chạy trên web, nên nhúng bản đồ OpenStreetMap (một ghim) và liệt kê các ghim bên dưới. */
export function MapPanel({ pins, here, height = 240, label }: { pins: Pin[]; here: Coords | null; height?: number; label: string }) {
  const points = [...(here ? [here] : []), ...pins.map((p) => p.coordinate)];
  const r = regionFor(points);
  const bbox = [r.longitude - r.longitudeDelta / 2, r.latitude - r.latitudeDelta / 2, r.longitude + r.longitudeDelta / 2, r.latitude + r.latitudeDelta / 2].map((n) => n.toFixed(5)).join(',');
  const mark = pins[0]?.coordinate ?? here;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik${mark ? `&marker=${mark.latitude},${mark.longitude}` : ''}`;
  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ height, borderRadius: 12, overflow: 'hidden' }}>
        {createElement('iframe', { src, title: label, style: { border: 0, width: '100%', height: '100%' } })}
      </View>
      {pins.map((p) => (
        <Pressable key={p.id} onPress={p.onPress} disabled={!p.onPress} accessibilityRole={p.onPress ? 'button' : undefined}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color }} />
          <Text style={[t.footnote, { color: c.label, flex: 1 }]} numberOfLines={1}>{p.title}{p.description ? ` · ${p.description}` : ''}</Text>
        </Pressable>
      ))}
    </View>
  );
}
