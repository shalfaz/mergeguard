/** @type {import('next').NextConfig} */
const nextConfig = {
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  reactStrictMode: true,
};

export default nextConfig;
