import type { NextConfig } from "next";

// Allow `next/image` to optimize remote previews coming from Backblaze B2.
// Presigned download URLs use the bucket-specific S3 hostname pattern:
//   <bucket>.s3.<region>.backblazeb2.com    (path-style and virtual-host)
//   s3.<region>.backblazeb2.com             (path-style)
// One wildcard covers every region + bucket, so this config drops in
// without per-deployment tweaks.
const nextConfig: NextConfig = {
  transpilePackages: ["@vllm-object-storage-model-serving/shared"],
  // `next dev` blocks dev resources (/_next/*, HMR) requested from any host
  // other than the one it bound, so a page opened on 127.0.0.1 never hydrated
  // and sat on its server-rendered skeletons. Allow both loopback names; the
  // API's CORS allowlist covers the same pair (API_CORS_ORIGINS).
  allowedDevOrigins: ["localhost", "127.0.0.1"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "**.backblazeb2.com",
      },
    ],
  },
};

export default nextConfig;
