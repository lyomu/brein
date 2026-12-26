// pdfmake 0.3 ships no types. Only the browser build's few calls used by lib/wiki/document-pdf.ts are described.
declare module 'pdfmake/build/pdfmake' {
  type CreatedPdf = { download(name?: string): Promise<void>; getBlob(): Promise<Blob> };
  const pdfMake: {
    addVirtualFileSystem(vfs: Record<string, string>): void;
    createPdf(definition: object): CreatedPdf;
  };
  export default pdfMake;
}

declare module 'pdfmake/build/vfs_fonts' {
  const vfs: Record<string, string>;
  export default vfs;
}
