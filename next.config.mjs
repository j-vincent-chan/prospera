/** @type {import('next').NextConfig} */
const nextConfig = {
  // NEXT_DIST_DIR=.next-build npx next build → verify a production build while `next dev` keeps its own .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  experimental: {
    serverActions: {
      // Library uploads (PDF / Word) go through server actions; the bucket caps files at 25 MB.
      bodySizeLimit: "30mb",
    },
    // Document text extraction: load from node_modules at runtime instead of bundling (unpdf uses import.meta).
    serverComponentsExternalPackages: ["unpdf", "mammoth"],
  },
  async headers() {
    return [
      {
        // An investigator's own page (Orbit, /i/<token>). The address is the credential, so it is not sent on to
        // other sites as a referrer, not indexed, and not kept by a shared cache.
        source: "/i/:token*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      {
        source: "/funding-opportunities",
        destination: "/opportunities",
        permanent: false,
      },
      {
        source: "/funding-opportunities/:id",
        destination: "/opportunities/:id",
        permanent: false,
      },
      {
        source: "/watched-pis",
        destination: "/investigators",
        permanent: false,
      },
      {
        source: "/watched-pis/:path*",
        destination: "/investigators",
        permanent: false,
      },
    ];
  },
};

export default nextConfig;
