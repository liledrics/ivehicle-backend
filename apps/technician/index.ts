import { registerRootComponent } from 'expo';

import App from './App';
// Định nghĩa tác vụ vị trí nền trước khi app chạy (hệ điều hành có thể mở app ở nền chỉ để giao vị trí).
import './src/tracking';

// registerRootComponent calls AppRegistry.registerComponent('main', () => App);
// It also ensures that whether you load the app in Expo Go or in a native build,
// the environment is set up appropriately
registerRootComponent(App);
