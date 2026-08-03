import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {},
  serverExternalPackages: ['pdf-parse', 'ssh2', 'ssh2-sftp-client'],
  webpack: (config) => {
    config.externals.push({
      'ssh2': 'commonjs ssh2',
      'ssh2-sftp-client': 'commonjs ssh2-sftp-client',
      'pdf-parse': 'commonjs pdf-parse',
    })
    return config
  },
};

export default nextConfig;
