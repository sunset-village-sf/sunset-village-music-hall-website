import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  devIndicators: false,
  // Fonts and art for the Instagram/Facebook images (lib/server/social), read from disk at run time.
  outputFileTracingIncludes: { '/api/**': ['./lib/server/social/fonts/**', './lib/server/social/art/**', './public/brand/downloads/**'] },
  images: {
    // Flyers uploaded in the admin live in Vercel Blob.
    remotePatterns: [{ protocol: 'https', hostname: '*.public.blob.vercel-storage.com' }],
  },
  // The admin's Bookings tab became Hall requests; old alert emails link here.
  async redirects() {
    return [{ source: '/admin/bookings', destination: '/admin/requests', permanent: true }]
  },
}

export default nextConfig
