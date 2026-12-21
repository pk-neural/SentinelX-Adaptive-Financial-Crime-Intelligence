/** @type {import('next').NextConfig} */
const isDevProxy = process.env.NEXT_PUBLIC_DEV_API === '1';

const nextConfig = isDevProxy
  ? {
      reactStrictMode: true,
      allowedDevOrigins: ['preview-check.vercel.run', 'preview.vercel.run', '*.vercel.run', 'preview.p6.mlaiworld.com', '*.p6.mlaiworld.com', 'p6.mlaiworld.com', '127.0.0.1', 'localhost'],
      async rewrites() {
        return [
          {
            source: '/api/:path*',
            destination: 'http://127.0.0.1:8000/api/:path*',
          },
        ];
      },
    }
  : {
      output: 'export',
      trailingSlash: true,
      images: { unoptimized: true },
      reactStrictMode: true,
    };

export default nextConfig;
