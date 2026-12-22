'use client';

import { useRef, useState } from 'react';
import type { Report } from '@/lib/csv/query';

const errors: Record<number,string> = {
  400: 'Check the account or account types, strategy version and dates. Choose up to four Backtesting workspaces.',
  401: 'Sign in again to export this report.',
  403: 'This selection is unavailable. Refresh and check your account.',
  413: 'Report too large. Choose a shorter period or a narrower scope.',
  429: 'An export is already in progress. Try again after it completes.',
};

export function CsvDownload({ report, params, description, formId }: {
  report: Report; params?: string; description: string; formId?: string;
}) {
  const lock = useRef(false);
  const [pending,setPending] = useState(false);
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  async function download() {
    if (lock.current) return;
    const body = new URLSearchParams(params);
    if (formId) {
      const form = document.getElementById(formId);
      if (!(form instanceof HTMLFormElement) || !form.reportValidity()) return;
      for (const [key,value] of new FormData(form)) if (typeof value === 'string' && value) body.append(key,value);
    }
    body.set('report',report);
    body.set('separator',delimiter.current?.value ?? ',');
    lock.current = true;
    setPending(true);
    setError('');
    setMessage('Preparing CSV…');
    try {
      const response = await fetch('/api/csv', {
        method:'POST', redirect:'error', cache:'no-store', headers:{ 'x-tradelab-csv':'download' }, body,
      });
      const name = response.headers.get('content-disposition')?.match(/filename="(tradelab-[a-z]+-[0-9TZ-]+\.csv)"/)?.[1];
      if (!response.ok || !name || !response.headers.get('content-type')?.startsWith('text/csv')) {
        setError(errors[response.status] ?? 'CSV unavailable. Retry with a smaller scope.');
        setMessage('');
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(await response.blob());
      link.download = name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setMessage('CSV sent to your browser.');
    } catch {
      setError('Could not download CSV. Check your connection and try again.');
      setMessage('');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  const delimiter = useRef<HTMLSelectElement>(null);
  return <div role="group" aria-label="CSV download" className="my-3 min-w-0 space-y-2 text-sm" aria-busy={pending}>
    <div className="flex flex-wrap items-center gap-3">
      <button className="secondary" type="button" disabled={pending} onClick={download}>Download CSV</button>
      <select className="!w-auto" aria-label="CSV separator" ref={delimiter} disabled={pending}>
        <option value=",">Comma</option><option value=";">Semicolon</option>
      </select>
      <p className="muted min-w-0 flex-auto wrap-anywhere">{description}</p>
    </div>
    {message && <p role="status" className="muted">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
