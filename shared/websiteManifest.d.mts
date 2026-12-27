export type WebsiteManifest = {
  version: 1;
  name: string;
  origin: string;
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
