import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const host = env.VITE_DEV_HOST || '127.0.0.1';
  const parsedPort = Number(env.VITE_DEV_PORT);
  const port = Number.isInteger(parsedPort) && parsedPort > 0 ? parsedPort : 5173;

  return {
    plugins: [react()],
    server: {
      host,
      port,
    },
  };
});
