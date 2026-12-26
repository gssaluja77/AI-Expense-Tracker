import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

/** Only the public pages belong in search results. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/dashboard", "/api/"] },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
