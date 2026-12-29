export const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

export const formatWords = (n: number) => `${n.toLocaleString("fr-FR")} ${n > 1 ? "mots" : "mot"}`;
