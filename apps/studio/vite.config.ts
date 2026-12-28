import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Found late, because the 3D view loads on demand. Without this the first use would reload the page.
  optimizeDeps: {
    include: [
      'three', 'three/addons/controls/OrbitControls.js', 'three/addons/environments/RoomEnvironment.js',
      'three/addons/lines/LineMaterial.js', 'three/addons/lines/LineSegments2.js', 'three/addons/lines/LineSegmentsGeometry.js',
    ],
  },
  server: { port: 5180, strictPort: true },
});
