import type { MetadataRoute } from 'next';

/**
 * Lets people add Company Brain to a phone's home screen: it then opens full screen, without the browser bar,
 * like an app. Online only: there is no service worker, so nothing private is cached on the device.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'Company Brain',
    short_name: 'Brain',
    description: 'The AI-native operating system for modern organisations.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: '#faf9f7',
    theme_color: '#faf9f7',
    icons: [
      { src: '/icons/192', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icons/512', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icons/maskable', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
