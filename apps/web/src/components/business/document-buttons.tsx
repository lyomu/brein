'use client';

import { useState } from 'react';
import { Button, Icon, toast } from '@company-brain/design-system';

import { errorMessage } from '@/lib/api';
import type { BusinessDocument } from '@/lib/documents/business-pdf';

/**
 * Download PDF and Print for a quote, order, invoice or contract. Both make the same PDF (pdfmake is loaded
 * only now); Print prints that file, so the page comes out without the browser's date, address or page count.
 */
export function DocumentButtons({ build }: { build: () => BusinessDocument }) {
  const [busy, setBusy] = useState<'pdf' | 'print' | null>(null);
  async function run(what: 'pdf' | 'print') {
    setBusy(what);
    try {
      const pdf = await import('@/lib/documents/business-pdf');
      await (what === 'pdf' ? pdf.downloadBusinessPdf(build()) : pdf.printBusinessPdf(build()));
    } catch (e) {
      toast(`Couldn't make the PDF: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run('pdf')}><Icon name="download" size={16} /> {busy === 'pdf' ? 'Making PDF…' : 'Download PDF'}</Button>
      <Button size="sm" variant="outline" disabled={busy !== null} onClick={() => void run('print')}><Icon name="print" size={16} /> Print</Button>
    </>
  );
}
