/** Tons de escrita do assistente de comunicados (compartilhado entre tela e servidor; sem texto de prompt). */
export const CONTENT_TONES = ["acolhedor", "formal", "jovem"] as const;
export type ContentTone = (typeof CONTENT_TONES)[number];
