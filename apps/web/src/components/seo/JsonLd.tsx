type JsonLdProps = {
  /** schema.org object (or @graph) serialized as-is into the script tag. */
  data: Record<string, unknown>;
};

/**
 * Tiny server component that renders one schema.org JSON-LD block.
 * No "use client", no hooks, no data fetching — safe to drop into any
 * server layout or page.
 */
export function JsonLd({ data }: JsonLdProps) {
  // Escape "<" so a hostile string value can never terminate the script tag.
  const json = JSON.stringify(data).replace(/</g, "\\u003c");
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: json }}
    />
  );
}
