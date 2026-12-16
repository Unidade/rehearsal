import type { FastifyHelmetOptions } from '@fastify/helmet'

function resolveLiveKitValidationProtocol(signallingProtocol: string) {
  if (signallingProtocol === 'ws:') return 'http:'
  if (signallingProtocol === 'wss:') return 'https:'
  return undefined
}

/**
 * The browser opens LiveKit signalling as a WebSocket on `LIVEKIT_URL` and,
 * after a failed join, validates over HTTP on the same host, so the policy
 * allows both schemes of that one origin. WebRTC media is not governed by CSP.
 */
export function resolveLiveKitBrowserConnectSources(liveKitUrl: string | undefined): string[] {
  if (!liveKitUrl) return []
  const signalling = new URL(liveKitUrl)
  const httpProtocol = resolveLiveKitValidationProtocol(signalling.protocol)
  if (!httpProtocol) return [signalling.origin]
  const validation = new URL(signalling.origin)
  validation.protocol = httpProtocol
  return [`${signalling.protocol}//${signalling.host}`, validation.origin]
}

/**
 * Only this origin may ask for the microphone; nothing else the SPA does needs
 * a powerful feature.
 */
export const REHEARSAL_PERMISSIONS_POLICY =
  'microphone=(self), camera=(), display-capture=(), geolocation=(), payment=(), usb=()'

/**
 * Response headers for everything Fastify answers: the SPA document, its
 * chunks, media and the API. The policy follows what the built SPA loads:
 * same-origin modules and styles (component libraries inject style elements),
 * `blob:` and `data:` textures and the Draco/meshopt decoders' WebAssembly
 * inside three.js, `blob:` audio for voice previews, and LiveKit signalling.
 * There is no CORS: the SPA and the API share one origin.
 */
export function buildHttpSecurityHeaderOptions(liveKitUrl: string | undefined): FastifyHelmetOptions {
  return {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'", 'blob:', 'data:', ...resolveLiveKitBrowserConnectSources(liveKitUrl)],
        fontSrc: ["'self'", 'data:'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'", "'wasm-unsafe-eval'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        workerSrc: ["'self'", 'blob:'],
      },
    },
    // Browsers ignore it over plain HTTP, so local development is unaffected.
    // Subdomains belong to whoever operates the parent name, so they are not
    // included.
    strictTransportSecurity: { maxAge: 31_536_000, includeSubDomains: false },
    xFrameOptions: { action: 'deny' },
  }
}
