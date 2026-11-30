import { createApp } from 'vue';
import App from './App.vue';
import ZanLayer from '../src/index';

const app = createApp(App);
app.use(ZanLayer);
app.mount('#app');
