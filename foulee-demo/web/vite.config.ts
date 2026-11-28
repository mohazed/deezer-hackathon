import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// HTTPS=1 serves over HTTPS with a self-signed certificate: phones only expose the
// accelerometer (DeviceMotion) to secure pages. Used by `npm run dev:phone`.
const https = process.env.HTTPS === '1'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), ...(https ? [basicSsl({ name: 'foulee-dev' })] : [])],
})
