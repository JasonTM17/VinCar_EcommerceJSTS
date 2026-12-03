/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  images: {
    // Standalone output serves /public assets directly without the image
    // optimizer, so components use plain <img> with explicit width/height
    // (or aspect-ratio) instead of next/image.
    unoptimized: true,
  },
  // Don't advertise the framework in the x-powered-by response header.
  poweredByHeader: false,
};
export default nextConfig;
