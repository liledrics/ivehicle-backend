import { Component, type ReactNode } from 'react';
import { Text, View } from 'react-native';
import { c, t } from './theme';
import { Button } from './ui';

// Lỗi vẽ giao diện không làm app trắng màn hình: báo bằng tiếng Việt và cho thử lại. Không ghi nội dung lỗi lên màn hình.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { console.error('UI error', error.name); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={{ flex: 1, backgroundColor: c.bg as string, padding: 24, justifyContent: 'center', gap: 12 }}>
        <Text accessibilityRole="header" style={[t.title, { color: c.label }]}>Có lỗi xảy ra</Text>
        <Text style={[t.body, { color: c.secondary }]}>App gặp sự cố ngoài ý muốn. Ca của bạn vẫn an toàn trên máy chủ. Hãy thử mở lại.</Text>
        <Button label="Thử lại" onPress={() => this.setState({ failed: false })} />
      </View>
    );
  }
}
