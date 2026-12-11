/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ['@workspace/ui'],
  output: 'standalone',
  // Old misspelled auth routes, kept working for bookmarks and saved links.
  async redirects() {
    return [
      { source: '/auth/sing-in', destination: '/auth/sign-in', permanent: true },
      { source: '/auth/sing-up', destination: '/auth/sign-up', permanent: true },
      { source: '/auth/sing-up-success', destination: '/auth/sign-up-success', permanent: true },
    ];
  },
};

export default nextConfig;
