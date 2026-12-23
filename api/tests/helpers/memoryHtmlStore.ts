import type { HtmlStore } from "@/lib/htmlStore";

/** Almacén en memoria para los tests (en producción, S3). */
export class MemoryHtmlStore implements HtmlStore {
  readonly objects = new Map<string, string>();
  async get(key: string) {
    const html = this.objects.get(key);
    if (html === undefined) throw new Error("NoSuchKey");
    return html;
  }
  async put(key: string, html: string) {
    this.objects.set(key, html);
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
}
