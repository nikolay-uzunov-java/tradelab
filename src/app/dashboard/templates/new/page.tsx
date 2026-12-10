import { notFound } from 'next/navigation';
import { TemplateEditor } from '../editor';

export default async function NewTemplate({ searchParams }: {
  searchParams: Promise<{ copy?: string | string[]; trade?: string | string[] }>;
}) {
  const { copy, trade } = await searchParams;
  if (Array.isArray(copy) || Array.isArray(trade) || (copy !== undefined && trade !== undefined)) notFound();
  return <TemplateEditor copy={copy} trade={trade} />;
}