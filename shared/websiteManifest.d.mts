export type WebsiteManifest = {
  version: 1;
  name: string;
  origin: string;
  blog?: {
    languages: string[];
    covers: { id: string; label: string }[];
    directAnchors?: string[];
    posts: { slug: string; language: string; title: string; intro: string; date: string; cover: string; markdown: string }[];
  };
  pages: {
    id: string;
    path: string;
    title: string;
    language: string;
    fields: { key: string; label: string; value: string; max: number }[];
    blocks: { key: string; type: 'h1' | 'h2' | 'h3' | 'p'; text: string; max: number }[];
  }[];
};
export function parseWebsiteManifest(raw: unknown): WebsiteManifest;
